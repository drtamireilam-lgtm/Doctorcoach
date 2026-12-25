import {careStore,type CareConfig} from './care-store.ts';
import {combineCareGuards} from './care-write-guard.ts';
import {healthConsentGuard} from './consent-server.ts';
import {trainingAccess} from './training-access.ts';
import {trainingWriteGuard} from './training-write-guard.ts';
import {trainingStore,trainingSessionFromRow} from './training-store.ts';
import {programSplitStore} from './program-split-store.ts';
import {workspaceClientGuard} from './coach-workspace-guard.ts';
import {activityPrivacy} from './activity-privacy.ts';
import {isStaff,type StaffIdentity} from './staff.ts';
import {TrainingError} from './training.ts';
import {inputRecord,validId,integerField} from './care.ts';
import {assignedDays,workoutDayId,workoutDayLabel} from './workout-days.ts';
import {israelDateStart} from './retrospective-workout.ts';
import {israelDay} from './workout-context.ts';
import {cycleTimeline,type ProgramCycle} from './program-cycles.ts';
import {calendarDate,calendarRange,calendarToday,shiftCalendarDay,matchesCalendar,type CalendarEntry,type CalendarData,type CalendarActual,type CalendarPhase} from './training-calendar.ts';
import type {NotificationItem} from './notification-center.ts';
type Guard={sql:string;args:(string|number)[]};
type Row={id:string;day:string;kind:CalendarEntry['kind'];day_id:string|null;plan_mode:CalendarEntry['planMode'];program_id:string|null;reminder:number;version:number};
const decode=(r:Row):CalendarEntry=>({id:r.id,day:r.day,kind:r.kind,dayId:r.day_id,planMode:r.plan_mode,programId:r.program_id,reminder:!!r.reminder,version:r.version});
const deletion=(owner:string):Guard=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[owner]});
export function trainingCalendarStore(db:D1Database,config:CareConfig={}){
 const allowed=async(g:Guard)=>!!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;
 async function requireGate(g:Guard){if(!await allowed(g))throw new TrainingError('הרשאות היומן השתנו. רעננו.',403);}
 const ownerGuard=(owner:string)=>combineCareGuards(healthConsentGuard(owner),deletion(owner));
 async function actual(owner:string,start:string,end:string,scope?:Guard,privacy?:Awaited<ReturnType<typeof activityPrivacy>>):Promise<CalendarActual[]>{
  const rows=await db.prepare(`SELECT * FROM training_sessions s WHERE owner_id=? AND status='completed' AND COALESCE(finished_at,started_at)>=? AND COALESCE(finished_at,started_at)<? ${scope?'AND '+scope.sql:''} ORDER BY COALESCE(finished_at,started_at),id`).bind(owner,israelDateStart(start),israelDateStart(shiftCalendarDay(end,1)),...(scope?.args??[])).all<Parameters<typeof trainingSessionFromRow>[0]>();
  const sessions=rows.results.map(trainingSessionFromRow);
  return (privacy?privacy.sanitize(sessions):sessions).map(s=>({id:s.id,day:s.retrospective?.date??israelDay(s.finishedAt??s.startedAt),dayId:s.retrospective?.source==='free'||!s.items.length||assignedDays(s.items).length!==1?null:workoutDayId(s.items[0]),planMode:s.planMode??'legacy',programId:s.programId??null})).filter(s=>s.day>=start&&s.day<=end);
 }
 async function plan(owner:string){const a=await trainingAccess(db,owner,config),items=await trainingStore(db,config).getPlan(owner),split=a.mode==='self'?await programSplitStore(db,config).get(owner):null;return {a,items,days:assignedDays(items).map(id=>({id,label:split?.days.find(d=>d.id===id)?.label??workoutDayLabel(id)}))};}
 async function get(u:StaffIdentity,from:unknown,to:unknown,client?:string,workspace?:string):Promise<CalendarData>{
  const {start,end}=calendarRange(from,to),owner=client??u.userId,coach=owner!==u.userId;
  const today=calendarToday();let gate=ownerGuard(owner),scope:Guard|undefined,privacy:Awaited<ReturnType<typeof activityPrivacy>>|undefined;
  if(coach){
   if(isStaff(u,config.operationsEmails))throw new TrainingError('נדרשת הרשאת מאמן.',403);
   const care=careStore(db,config);
   if(workspace){validId(workspace);gate=combineCareGuards(gate,deletion(u.userId),workspaceClientGuard(u.userId,workspace,owner));scope={sql:"plan_mode='coached' AND program_id IN (SELECT p.id FROM workspace_programs p WHERE p.client_id=? AND p.workspace_id=? AND EXISTS(SELECT 1 FROM audit_events e WHERE e.id='workspace-program-assigned:'||p.id AND e.actor_id=? AND e.subject_id=p.client_id AND e.action='workspace_program_assigned'))",args:[owner,workspace,u.userId]};}
   else{const a=await care.authorize(u,owner);if(!a.program||a.self||!a.staff)throw new TrainingError('נדרשת הרשאת מאמן.',403);gate=combineCareGuards(gate,deletion(u.userId),care.programGuard(owner,a.staff.email));scope={sql:"plan_mode='coached' AND program_id IN (SELECT id FROM care_programs WHERE client_id=? AND author_email=? AND applied_at IS NOT NULL)",args:[owner,a.staff.email]};}
  }else if(workspace||client)throw new TrainingError('הקשר יומן לא תקין.');
  await requireGate(gate);
  if(coach)privacy=await activityPrivacy(db,u,owner);
  const p=coach?null:await plan(owner);
  const rows=await db.prepare(`SELECT * FROM training_calendar_entries WHERE owner_id=? AND day BETWEEN ? AND ? ${scope?'AND '+scope.sql:''} ORDER BY day`).bind(owner,start,end,...(scope?.args??[])).all<Row>();
  let entries=rows.results.map(decode);
  if(privacy&&!privacy.scopes.cardio){
   // Do not reveal private cardio-only planned slots. Inspect the immutable published prescription.
   const visible:CalendarEntry[]=[];
   for(const entry of entries){if(entry.kind==='rest'){visible.push(entry);continue;}const table=workspace?'workspace_programs':'care_programs';const r=await db.prepare(`SELECT items_json FROM ${table} WHERE id=? AND client_id=?`).bind(entry.programId,owner).first<{items_json:string}>();if(r&&JSON.parse(r.items_json).some((i:import('./training.ts').PlanItem)=>workoutDayId(i)===entry.dayId&&!i.cardio&&!i.exerciseId.startsWith('cardio:')))visible.push(entry);}
   entries=visible;
  }
  const performed=await actual(owner,start,end,scope,privacy);
  const appointments=coach?[]:(await db.prepare("SELECT id,starts_at FROM care_appointments WHERE client_id=? AND state='scheduled' AND starts_at>=? AND starts_at<? ORDER BY starts_at,id").bind(owner,israelDateStart(start),israelDateStart(shiftCalendarDay(end,1))).all<{id:string;starts_at:string}>()).results.map(r=>({id:r.id,day:israelDay(r.starts_at),at:r.starts_at}));
  const phases:CalendarPhase[]=[];
  if(coach){const cycles=await db.prepare('SELECT title,start_day,blocks_json FROM coach_program_cycles WHERE owner_id=? AND client_id=? AND workspace_id=? ORDER BY updated_at DESC LIMIT 20').bind(u.userId,owner,workspace??'').all<{title:string;start_day:string;blocks_json:string}>();for(const c of cycles.results)for(const phase of cycleTimeline({startDay:c.start_day,blocks:JSON.parse(c.blocks_json) as ProgramCycle['blocks']},today)){if(phase.end>=start&&phase.start<=end&&phase.block.programId)phases.push({title:c.title,block:phase.block.title,start:phase.start,end:phase.end,programId:phase.block.programId});}}
  await privacy?.recheck();await requireGate(gate);
  return {ownerId:owner,today,entries:coach?entries.map(e=>({...e,reminder:false})):entries,actual:performed,appointments,days:p?.days??[],canSchedule:!!p?.a.canStart,mode:p?.a.mode??'coached',programId:p?.a.programId??null,phases};
 }
 async function write(owner:string,input:unknown){
  const p=inputRecord(input),today=calendarToday(),gate=ownerGuard(owner);await requireGate(gate);
  const action=p.action;if(action!=='schedule'&&action!=='move'&&action!=='delete')throw new TrainingError('פעולה לא מוכרת.');
  const day=calendarDate(p.day);if(day<today||day>shiftCalendarDay(today,365))throw new TrainingError('אפשר לתכנן מהיום ועד שנה קדימה.');
  const existing=await db.prepare('SELECT * FROM training_calendar_entries WHERE owner_id=? AND day=?').bind(owner,day).first<Row>();
  const version=integerField(p.version,'גרסה',0,1000000);
  // A removed entry can be replaced on the same day with version 1 again.
  // Match the displayed entry here and in the write in case it changes mid-request.
  if(p.entryId!==existing?.id||version!==(existing?.version??0))throw new TrainingError('התכנון השתנה. השינוי לא נשמר. בדקו את היומן לפני ניסיון נוסף.',409);
  if(existing&&(await actual(owner,day,day)).some(a=>matchesCalendar(decode(existing),a)))throw new TrainingError('לא ניתן לשנות תכנון של אימון שתועד.',409);
  const notCompleted:Guard={sql:`NOT EXISTS(SELECT 1 FROM training_sessions s WHERE training_calendar_entries.kind='workout' AND s.owner_id=? AND s.status='completed' AND s.plan_mode=training_calendar_entries.plan_mode AND s.program_id IS training_calendar_entries.program_id AND COALESCE(s.finished_at,s.started_at)>=? AND COALESCE(s.finished_at,s.started_at)<? AND COALESCE(json_extract(s.retrospective_json,'$.source'),'program')<>'free' AND json_array_length(s.items_json)>0 AND NOT EXISTS(SELECT 1 FROM json_each(s.items_json) i WHERE COALESCE(json_extract(i.value,'$.dayId'),'1')<>training_calendar_entries.day_id))`,args:[owner,israelDateStart(day),israelDateStart(shiftCalendarDay(day,1))]};
  const editGate=combineCareGuards(gate,notCompleted);
  if(action==='delete'){if(!existing||p.confirmed!==true)throw new TrainingError('נדרש אישור להסרה.');const r=await db.prepare(`DELETE FROM training_calendar_entries WHERE owner_id=? AND day=? AND id=? AND version=? AND ${editGate.sql} RETURNING id`).bind(owner,day,existing.id,version,...editGate.args).first();if(!r)throw new TrainingError('התכנון השתנה. השינוי לא נשמר. בדקו את היומן לפני ניסיון נוסף.',409);return {ok:true};}
  const {a,days}=await plan(owner);
  if(action==='schedule'&&(p.planMode!==a.mode||p.programId!==a.programId))throw new TrainingError('התוכנית השתנתה. רעננו.',409);
  const programGuard=trainingWriteGuard(owner,{planMode:a.mode,programId:a.programId},config);
  const writeGate=combineCareGuards(gate,programGuard);
  await requireGate(writeGate);
  const kind=action==='move'?existing?.kind:p.kind,dayId=kind==='workout'?(action==='move'?existing?.day_id:p.dayId):null;
  if(kind!=='rest'&&kind!=='workout'||!a.canStart||kind==='workout'&&!days.some(d=>d.id===dayId))throw new TrainingError('בחרו יום אימון מהתוכנית הפעילה.');
  if(action==='move'&&(!existing||existing.plan_mode!==a.mode||existing.program_id!==a.programId))throw new TrainingError('התוכנית השתנתה. תכננו מחדש.',409);
  const target=action==='move'?calendarDate(p.target):day;
  if(target<today||target>shiftCalendarDay(today,365))throw new TrainingError('אפשר לתכנן מהיום ועד שנה קדימה.');
  const reminder=kind==='workout'&&(action==='move'?!!existing?.reminder:p.reminder===true)?1:0,at=new Date().toISOString();
  const slot:Guard=a.mode==='self'&&kind==='workout'?{sql:'EXISTS(SELECT 1 FROM program_items WHERE owner_id=? AND day_id=?)',args:[owner,String(dayId)]}:{sql:'1=1',args:[]};
  const createGate=combineCareGuards(writeGate,slot);
  const changeGate=combineCareGuards(editGate,programGuard,slot);
  const row=existing?await db.prepare(`UPDATE training_calendar_entries SET day=?,kind=?,day_id=?,plan_mode=?,program_id=?,reminder=?,version=version+1,updated_at=? WHERE owner_id=? AND day=? AND id=? AND version=? AND ${changeGate.sql} AND NOT EXISTS(SELECT 1 FROM training_calendar_entries other WHERE other.owner_id=? AND other.day=? AND other.id<>training_calendar_entries.id) RETURNING id`).bind(target,kind,dayId as string|null,a.mode,a.programId,reminder,at,owner,day,existing.id,version,...changeGate.args,owner,target).first():await db.prepare(`INSERT INTO training_calendar_entries(id,owner_id,day,kind,day_id,plan_mode,program_id,reminder,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${createGate.sql} ON CONFLICT(owner_id,day) DO NOTHING RETURNING id`).bind(crypto.randomUUID(),owner,day,kind,dayId as string|null,a.mode,a.programId,reminder,at,at,...createGate.args).first();
  if(!row)throw new TrainingError('התכנון השתנה או שהתאריך תפוס. השינוי לא נשמר. בדקו את היומן לפני ניסיון נוסף.',409);return {ok:true};
 }
 async function reminder(owner:string):Promise<NotificationItem|null>{
  const today=calendarToday(),gate=ownerGuard(owner);if(!await allowed(gate))return null;
  const r=await db.prepare("SELECT * FROM training_calendar_entries WHERE owner_id=? AND day=? AND kind='workout' AND reminder=1").bind(owner,today).first<Row>();if(!r)return null;
  const {a,days}=await plan(owner);if(!a.canStart||r.plan_mode!==a.mode||r.program_id!==a.programId||!days.some(d=>d.id===r.day_id))return null;
  if((await actual(owner,today,today)).some(s=>matchesCalendar(decode(r),s)))return null;
  if(!await allowed(combineCareGuards(gate,trainingWriteGuard(owner,{planMode:a.mode,programId:a.programId},config))))return null;
  return {id:'calendar-workout:'+r.id+':'+r.version,category:'training',section:'plan',kind:'calendar-workout',text:'אימון מתוכנן היום'};
 }
 return {get,write,reminder};
}
