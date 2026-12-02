import {clientDecision,decisionPageSize,type DecisionPage,type CoachCalendarSummary} from './coach-training-decisions.ts';
import {trainingSessionFromRow} from './training-store.ts';
import {TrainingError,withOccurrenceIds,type PlanItem} from './training.ts';
import {CONSENT_REVISION} from './intake.ts';
import {programAuthorGuard,type ProgramAuthorConfig} from './program-author.ts';
import {recoveryEffort,recoveryReadiness,recoveryRange,type CoachRecoverySummary,type ReadinessDay} from './smart-recovery.ts';
import {israelDay} from './workout-context.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import {israelMidnight} from './staff-activity.ts';
type Guard={sql:string;args:(string|number)[]};
type RosterRow={clientId:string;programId:string|null;itemsJson:string|null;total:number;calendarAllowed:number;planned:number;recorded:number;lastUnrecordedDay:string|null;readinessJson:string|null};
type SessionRow=Parameters<typeof trainingSessionFromRow>[0]&{owner_id:string};

/** Scoped server-side projection. The supplied roster SQL is built only by the
 * clinic/workspace store after checking the authenticated viewer's role. No
 * arbitrary client IDs, histories, medical notes or writes in the response. */
export async function readCoachTrainingDecisions(db:D1Database,roster:Guard,scope:{kind:'clinic';config:ProgramAuthorConfig;viewerEmail:string}|{kind:'workspace';id:string;ownerId:string},page:number,now=new Date().toISOString()):Promise<DecisionPage>{
 if(!Number.isInteger(page)||page<0||page>999999)throw new TrainingError('עמוד לא תקין.');
 const author=scope.kind==='clinic'?programAuthorGuard(scope.config):null;
 const programJoin=scope.kind==='clinic'?`LEFT JOIN care_programs p ON p.id=a.program_id AND p.client_id=r.clientId AND p.applied_at IS NOT NULL AND EXISTS(
 SELECT 1 FROM care_connections c LEFT JOIN care_staff s ON s.email=c.staff_email WHERE c.client_id=p.client_id AND c.staff_email=p.author_email AND c.active=1 AND c.scope='care' AND ${author!.sql}
 )`:`LEFT JOIN workspace_programs p ON p.id=a.program_id AND p.client_id=r.clientId AND p.workspace_id=? AND EXISTS(SELECT 1 FROM audit_events e WHERE e.id='workspace-program-assigned:'||p.id AND e.actor_id=? AND e.subject_id=p.client_id AND e.action='workspace_program_assigned')`;
 const today=israelDay(now),from=shiftCalendarDay(today,-14),to=shiftCalendarDay(today,-1);
 // Each Israel-local date has its own UTC boundary (including DST transition days).
 const bounds=Array.from({length:14},(_,i)=>{const day=shiftCalendarDay(from,i);return {day,start:israelMidnight(day),end:israelMidnight(shiftCalendarDay(day,1))};});
 const recoveryStart=recoveryRange(today).start;
 // Daily self-reports already live in the clinic's shared wellness record.
 // Do not expose even numeric daily reports to external workspaces or another
 // clinic program author. Only the fatigue trend is projected onto this board.
 const readinessProjection=scope.kind==='clinic'?`CASE WHEN r.calendarAllowed=1 THEN (SELECT json_group_array(json_object('day',w.day,'data',json_object('fatigue',json_extract(w.content_json,'$.fatigue')))) FROM (SELECT day,content_json FROM wellness_records WHERE client_id=r.clientId AND kind='readiness' AND day BETWEEN ? AND ? ORDER BY day) w) ELSE NULL END`:'NULL';
 const calendarAuthor=scope.kind==='clinic'?'p.author_email=?':'p.id IS NOT NULL';
 // Keep this projection strictly narrower than performance review: shared team
 // performance may be visible to multiple clinicians/coaches, but the calendar
 // belongs only to the author of the current applied prescription.
 const rosterQuery=async()=> (await db.prepare(`WITH roster AS (${roster.sql}), eligible AS (
 SELECT DISTINCT clientId FROM roster r WHERE NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=r.clientId)
 AND NOT EXISTS(SELECT 1 FROM json_each(?) required WHERE COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=r.clientId AND consent_id=required.value ORDER BY created_at DESC,rowid DESC LIMIT 1),0)=0)
 ), selected AS (
 SELECT r.clientId,p.id AS programId,p.items_json AS itemsJson,COUNT(*) OVER() AS total,
 CASE WHEN p.id IS NOT NULL AND ${calendarAuthor} AND EXISTS(SELECT 1 FROM json_each(p.items_json) i WHERE COALESCE(json_extract(i.value,'$.exerciseId'),'') NOT LIKE 'cardio:%' AND json_type(i.value,'$.cardio') IS NULL) THEN 1 ELSE 0 END calendarAllowed
 FROM eligible r LEFT JOIN training_access a ON a.user_id=r.clientId AND a.mode='coached'
 ${programJoin} ORDER BY r.clientId LIMIT ? OFFSET ?
 ), dates AS (SELECT json_extract(value,'$.day') day,json_extract(value,'$.start') start,json_extract(value,'$.end') end FROM json_each(?)),
 due AS (
 SELECT r.clientId,e.day,CASE WHEN EXISTS(
 SELECT 1 FROM training_sessions s WHERE s.owner_id=r.clientId AND s.program_id=r.programId AND s.plan_mode='coached' AND s.status='completed'
 AND COALESCE(s.finished_at,s.started_at)>=d.start AND COALESCE(s.finished_at,s.started_at)<d.end
 AND COALESCE(json_extract(s.retrospective_json,'$.source'),'program')<>'free'
 AND COALESCE(json_extract(s.retrospective_json,'$.date'),e.day)=e.day
 AND EXISTS(SELECT 1 FROM json_each(s.items_json) i WHERE COALESCE(json_extract(i.value,'$.exerciseId'),'') NOT LIKE 'cardio:%' AND json_type(i.value,'$.cardio') IS NULL AND COALESCE(json_extract(i.value,'$.dayId'),'1')=e.day_id)
 AND NOT EXISTS(SELECT 1 FROM json_each(s.items_json) i WHERE COALESCE(json_extract(i.value,'$.dayId'),'1')<>e.day_id)
 ) THEN 1 ELSE 0 END recorded
 FROM selected r JOIN training_calendar_entries e ON e.owner_id=r.clientId AND e.program_id=r.programId AND e.plan_mode='coached' AND e.kind='workout'
 JOIN dates d ON d.day=e.day
 WHERE r.calendarAllowed=1 AND EXISTS(SELECT 1 FROM json_each(r.itemsJson) i WHERE COALESCE(json_extract(i.value,'$.dayId'),'1')=e.day_id AND COALESCE(json_extract(i.value,'$.exerciseId'),'') NOT LIKE 'cardio:%' AND json_type(i.value,'$.cardio') IS NULL)
 ), calendar AS (SELECT clientId,COUNT(*) planned,SUM(recorded) recorded,MAX(CASE WHEN recorded=0 THEN day END) lastUnrecordedDay FROM due GROUP BY clientId)
 SELECT r.*,COALESCE(c.planned,0) planned,COALESCE(c.recorded,0) recorded,c.lastUnrecordedDay,${readinessProjection} readinessJson FROM selected r LEFT JOIN calendar c ON c.clientId=r.clientId ORDER BY r.clientId`).bind(...roster.args,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION,...(scope.kind==='clinic'?[scope.viewerEmail,...author!.args]:[scope.id,scope.ownerId]),decisionPageSize,page*decisionPageSize,JSON.stringify(bounds),...(scope.kind==='clinic'?[recoveryStart,today]:[])).all<RosterRow>()).results;
 const rows=await rosterQuery(),total=rows[0]?.total??0;
 const cutoff=new Date(Date.parse(now)-61*86400000).toISOString().slice(0,10);
 const clients:DecisionPage['clients']=[];
 for(let n=0;n<rows.length;n+=5){
  const group=rows.slice(n,n+5),keys=group.filter(r=>r.programId).map(r=>({clientId:r.clientId,programId:r.programId}));
  const sessions=keys.length?(await db.prepare(`WITH selected AS (SELECT s.*,ROW_NUMBER() OVER(PARTITION BY s.owner_id ORDER BY COALESCE(json_extract(s.retrospective_json,'$.date'),s.finished_at) DESC,s.id DESC) AS rn
 FROM training_sessions s JOIN json_each(?) k ON s.owner_id=json_extract(k.value,'$.clientId') AND s.program_id=json_extract(k.value,'$.programId')
 WHERE s.status='completed' AND s.plan_mode='coached' AND (COALESCE(json_extract(s.retrospective_json,'$.date'),s.finished_at) IS NULL OR COALESCE(json_extract(s.retrospective_json,'$.date'),s.finished_at)>=?))
 SELECT owner_id,id,plan_mode,program_id,status,items_json,started_at,finished_at,pain_before,pain_after,planned_sets,completed_sets,version,retrospective_json,followup_json,NULL AS finish_feedback_json,NULL AS readiness_json FROM selected WHERE rn<=51 ORDER BY owner_id,rn`).bind(JSON.stringify(keys),cutoff).all<SessionRow>()).results:[];
  for(const r of group){
   const history=sessions.filter(s=>s.owner_id===r.clientId);
   const plan=r.itemsJson?withOccurrenceIds(JSON.parse(r.itemsJson) as PlanItem[]):[];
   const calendar:CoachCalendarSummary|null=r.calendarAllowed?{from,to,planned:r.planned,recorded:r.recorded,unrecorded:r.planned-r.recorded,lastUnrecordedDay:r.lastUnrecordedDay}:null;
   const saved=history.slice(0,50).map(trainingSessionFromRow),limited=history.length>50,decision=clientDecision(r.clientId,r.programId,plan,saved,now,limited);
   const daily=r.readinessJson===null?null:recoveryReadiness(JSON.parse(r.readinessJson) as ReadinessDay[],today);
   const recovery:CoachRecoverySummary|null=r.programId?{effort:recoveryEffort(saved,today,now).recent,fatigue:daily?.summary.fatigue??null,reportDays:daily?.reportDays??null,deloadReview:limited?null:decision.exercises.filter(e=>e.kind==='decline'||e.kind==='plateau').length,historyLimited:limited}:null;
   clients.push({...decision,calendar,recovery});
  }
 }
 // Consent, membership, role, author grant, current assignment and exact plan
 // must still match the captured query at return time. Never ship stale data.
 const latest=await rosterQuery();
 if(JSON.stringify(latest)!==JSON.stringify(rows))throw new TrainingError('הרשאות או תוכניות השתנו בזמן הטעינה. רעננו.',403);
 return {clients,page,pageSize:decisionPageSize,total};
}
