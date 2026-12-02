import {clientDecision,decisionPageSize,type DecisionPage} from './coach-training-decisions.ts';
import {trainingSessionFromRow} from './training-store.ts';
import {TrainingError,withOccurrenceIds,type PlanItem} from './training.ts';
import {CONSENT_REVISION} from './intake.ts';
import {programAuthorGuard,type ProgramAuthorConfig} from './program-author.ts';
type Guard={sql:string;args:(string|number)[]};
type RosterRow={clientId:string;programId:string|null;itemsJson:string|null;total:number};
type SessionRow=Parameters<typeof trainingSessionFromRow>[0]&{owner_id:string};

/** Scoped server-side projection. The supplied roster SQL is built only by the
 * clinic/workspace store after checking the authenticated viewer's role. No
 * arbitrary client IDs, histories, medical notes or writes in the response. */
export async function readCoachTrainingDecisions(db:D1Database,roster:Guard,scope:{kind:'clinic';config:ProgramAuthorConfig}|{kind:'workspace';id:string;ownerId:string},page:number,now=new Date().toISOString()):Promise<DecisionPage>{
 if(!Number.isInteger(page)||page<0||page>999999)throw new TrainingError('עמוד לא תקין.');
 const author=scope.kind==='clinic'?programAuthorGuard(scope.config):null;
 const programJoin=scope.kind==='clinic'?`LEFT JOIN care_programs p ON p.id=a.program_id AND p.client_id=r.clientId AND p.applied_at IS NOT NULL AND EXISTS(
 SELECT 1 FROM care_connections c LEFT JOIN care_staff s ON s.email=c.staff_email WHERE c.client_id=p.client_id AND c.staff_email=p.author_email AND c.active=1 AND c.scope='care' AND ${author!.sql}
 )`:`LEFT JOIN workspace_programs p ON p.id=a.program_id AND p.client_id=r.clientId AND p.workspace_id=? AND EXISTS(SELECT 1 FROM audit_events e WHERE e.id='workspace-program-assigned:'||p.id AND e.actor_id=? AND e.subject_id=p.client_id AND e.action='workspace_program_assigned')`;
 const rosterQuery=async()=> (await db.prepare(`WITH roster AS (${roster.sql}), eligible AS (
 SELECT DISTINCT clientId FROM roster r WHERE NOT EXISTS(SELECT 1 FROM json_each(?) required WHERE COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=r.clientId AND consent_id=required.value ORDER BY created_at DESC,rowid DESC LIMIT 1),0)=0)
 ) SELECT r.clientId,p.id AS programId,p.items_json AS itemsJson,COUNT(*) OVER() AS total
 FROM eligible r LEFT JOIN training_access a ON a.user_id=r.clientId AND a.mode='coached'
 ${programJoin} ORDER BY r.clientId LIMIT ? OFFSET ?`).bind(...roster.args,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION,...(scope.kind==='clinic'?author!.args:[scope.id,scope.ownerId]),decisionPageSize,page*decisionPageSize).all<RosterRow>()).results;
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
   clients.push(clientDecision(r.clientId,r.programId,plan,history.slice(0,50).map(trainingSessionFromRow),now,history.length>50));
  }
 }
 // Consent, membership, role, author grant, current assignment and exact plan
 // must still match the captured query at return time. Never ship stale data.
 const latest=await rosterQuery();
 if(JSON.stringify(latest)!==JSON.stringify(rows))throw new TrainingError('הרשאות או תוכניות השתנו בזמן הטעינה. רעננו.',403);
 return {clients,page,pageSize:decisionPageSize,total};
}
