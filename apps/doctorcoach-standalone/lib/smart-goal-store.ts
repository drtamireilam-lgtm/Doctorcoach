import {careStore,type CareConfig} from './care-store.ts';
import {healthConsentGuard} from './consent-server.ts';
import {combineCareGuards} from './care-write-guard.ts';
import {programAuthorGuard} from './program-author.ts';
import {workspaceClientGuard,workspaceAssignmentGuard,workspaceProgramId} from './coach-workspace-guard.ts';
import {trainingAccess,assignedPlan} from './training-access.ts';
import {trainingStore,trainingSessionFromRow} from './training-store.ts';
import {isStaff,type StaffIdentity} from './staff.ts';
import {inputRecord,validId,integerField,textField} from './care.ts';
import {TrainingError,defaultPrescription,type PlanItem} from './training.ts';
import {exercises} from './content.ts';
import {israelDateStart} from './retrospective-workout.ts';
import {calendarToday,shiftCalendarDay} from './training-calendar.ts';
import {goalLimit,goalProgress,parseGoal,goalTarget,goalDates,selectorKey,romSelector,cardioChoices,resistanceGoalItem,type GoalBundle,type GoalChoice,type GoalKind,type PersonalGoal} from './smart-goals.ts';
import type {WellnessRecord} from './wellness.ts';
type Context={clientId?:string;workspaceId?:string};
type Guard={sql:string;args:(string|number)[]};
type Row={id:string;owner_id:string;author_id:string;author_email:string;workspace_id:string;program_id:string|null;kind:GoalKind;selector_json:string;target:number;start_day:string;end_day:string;status:PersonalGoal['status'];version:number};
type WellnessRow={id:string;kind:'rehab';slot:string;day:string;content_json:string;version:number;updated_at:string;author_name:string};
const readWellness=(r:WellnessRow):WellnessRecord=>({id:r.id,kind:r.kind,slot:r.slot,day:r.day,data:JSON.parse(r.content_json),version:r.version,updatedAt:r.updated_at,authorName:r.author_name});
const catalog=new Map(exercises.map(e=>[e.id,e]));
const deletion=(id:string):Guard=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
const own=(owner:string)=>combineCareGuards(healthConsentGuard(owner),deletion(owner));
const decode=(r:Row,shareAvailable:boolean):PersonalGoal=>({id:r.id,kind:r.kind,selector:JSON.parse(r.selector_json),target:r.target,startDay:r.start_day,endDay:r.end_day,status:r.status,version:r.version,shared:r.author_id!==r.owner_id,programId:r.program_id,shareAvailable});
export function smartGoalStore(db:D1Database,config:CareConfig={}){
 const allowed=async(g:Guard)=>!!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;
 async function requireGate(g:Guard){if(!await allowed(g))throw new TrainingError('ההרשאות או התוכנית השתנו. רעננו.',403);}
 function sharedGuard(owner:string,author:string,email:string,workspace:string,program:string):Guard{
  if(workspace){if(!workspaceProgramId(program))return {sql:'0=1',args:[]};return combineCareGuards(own(owner),deletion(author),workspaceClientGuard(author,workspace,owner),workspaceAssignmentGuard(owner,program),{sql:'EXISTS(SELECT 1 FROM workspace_programs WHERE id=? AND workspace_id=? AND client_id=?)',args:[program,workspace,owner]});}
  const ag=programAuthorGuard(config);
  return combineCareGuards(own(owner),deletion(author),{sql:`EXISTS(SELECT 1 FROM training_access a JOIN care_programs p ON p.id=a.program_id AND p.client_id=a.user_id JOIN care_connections c ON c.client_id=p.client_id AND c.staff_email=p.author_email LEFT JOIN care_staff s ON s.email=c.staff_email WHERE a.user_id=? AND a.mode='coached' AND p.id=? AND p.author_email=? AND p.applied_at IS NOT NULL AND c.active=1 AND c.scope='care' AND ${ag.sql})`,args:[owner,program,email,...ag.args]});
 }
 async function context(u:StaffIdentity,c:Context){
  const owner=c.clientId?textField(c.clientId,'מתאמן',200,1):u.userId,coach=owner!==u.userId;
  if(!coach&&(c.clientId||c.workspaceId))throw new TrainingError('הקשר יעד לא תקין.');
  if(!coach){const guard=own(owner);await requireGate(guard);return {owner,coach,guard,workspace:'',email:'',programId:null as string|null,plan:[] as PlanItem[]};}
  if(isStaff(u,config.operationsEmails))throw new TrainingError('נדרשת הרשאת מאמן.',403);
  const workspace=c.workspaceId?validId(c.workspaceId):'',care=careStore(db,config);
  let email='';
  if(workspace)await requireGate(combineCareGuards(own(owner),deletion(u.userId),workspaceClientGuard(u.userId,workspace,owner)));
  else{const a=await care.authorize(u,owner);if(!a.program||!a.staff||a.self)throw new TrainingError('נדרשת הרשאת מאמן.',403);email=a.staff.email;await requireGate(combineCareGuards(own(owner),deletion(u.userId),care.programGuard(owner,email)));}
  const access=await trainingAccess(db,owner,config);
  if(!access.programId)throw new TrainingError('נדרשת תוכנית פעילה ששויכה על ידך.',403);
  const guard=sharedGuard(owner,u.userId,email,workspace,access.programId);await requireGate(guard);
  const p=await assignedPlan(db,owner,access.programId,config);
  if(!p)throw new TrainingError('התוכנית השתנתה.',403);
  return {owner,coach,guard,workspace,email,programId:access.programId,plan:JSON.parse(p.items_json) as PlanItem[]};
 }
 const strengthChoices=(items:PlanItem[],includeCatalog:boolean)=>{
  const by=new Map<string,GoalChoice>();
  for(const i of [...(includeCatalog?exercises.filter(e=>e.kind==='רגיל').map(e=>defaultPrescription(e.id)):[]),...items]){
   if(!resistanceGoalItem(i)||(i.side??'both')!=='both')continue;
   const e=catalog.get(i.exerciseId)??i.customExercise;if(!e)continue;
   by.set(i.exerciseId,{key:i.exerciseId,label:e.name,labelEn:e.en,selector:{exerciseId:i.exerciseId}});
  }
  return [...by.values()].sort((a,b)=>a.label.localeCompare(b.label));
 };
 async function rehabChoices(owner:string){
  const rows=(await db.prepare("SELECT * FROM wellness_records WHERE client_id=? AND kind='rehab' AND json_type(content_json,'$.rom') IN ('real','integer') ORDER BY day DESC,updated_at DESC,id LIMIT 500").bind(owner).all<WellnessRow>()).results;
  const choices=new Map<string,GoalChoice>();
  for(const row of rows){const r=readWellness(row),selector=romSelector(r),key=selectorKey(selector);if(!choices.has(key))choices.set(key,{key,label:[selector.region,selector.side,selector.motion,selector.response,selector.episodeId?'#'+selector.episodeId.slice(0,6):''].filter(Boolean).join(' · '),selector});}
  return [...choices.values()];
 }
 async function choices(g:Awaited<ReturnType<typeof context>>){
  const plan=g.coach?g.plan:await trainingStore(db,config).getPlan(g.owner);
  return {strength:strengthChoices(plan,!g.coach),rom:g.coach?[]:await rehabChoices(g.owner)};
 }
 async function get(u:StaffIdentity,c:Context={}):Promise<GoalBundle>{
  const g=await context(u,c),today=calendarToday();
  const scope=g.coach?' AND author_id=? AND workspace_id=? AND program_id=?':'';
  const args=[g.owner,...(g.coach?[u.userId,g.workspace,g.programId!]:[])];
  const rows=(await db.prepare(`SELECT * FROM personal_goals WHERE owner_id=? ${scope} AND status<>'archived' ORDER BY CASE status WHEN 'proposed' THEN 0 ELSE 1 END,updated_at DESC,id LIMIT 20`).bind(...args).all<Row>()).results;
  const archived=(await db.prepare(`SELECT * FROM personal_goals WHERE owner_id=? ${scope} AND status='archived' ORDER BY updated_at DESC,id LIMIT 20`).bind(...args).all<Row>()).results;
  const all=[...rows,...archived],active=rows.filter(r=>r.status==='active'&&r.start_day<=today),goals:GoalBundle['goals']=[];
  const first=active.map(r=>r.start_day).sort()[0],last=active.map(r=>r.end_day<today?r.end_day:today).sort().at(-1);
  const trainingNeeded=active.some(r=>r.kind!=='rom'),romNeeded=!g.coach&&active.some(r=>r.kind==='rom');
  const history=first&&last&&trainingNeeded?(await db.prepare(`SELECT * FROM training_sessions WHERE owner_id=? AND status='completed' AND COALESCE(finished_at,started_at)>=? AND COALESCE(finished_at,started_at)<? ${g.coach?"AND plan_mode='coached' AND program_id=?":''} ORDER BY COALESCE(finished_at,started_at),id LIMIT 501`).bind(g.owner,israelDateStart(first),israelDateStart(shiftCalendarDay(last,1)),...(g.coach?[g.programId!]:[])).all<Parameters<typeof trainingSessionFromRow>[0]>()).results:[];
  const rehab=first&&last&&romNeeded?(await db.prepare("SELECT * FROM wellness_records WHERE client_id=? AND kind='rehab' AND day BETWEEN ? AND ? ORDER BY day,id LIMIT 501").bind(g.owner,first,last).all<WellnessRow>()).results:[];
  const sessions=history.slice(0,500).map(trainingSessionFromRow),measurements=rehab.slice(0,500).map(readWellness);
  // Coach receives only aggregate goals authored by this coach. No dates of unrelated sessions, raw results or notes.
  for(const row of all){
   const shared=row.author_id!==row.owner_id,shareAvailable=shared&&row.status!=='archived'&&(g.coach||await allowed(sharedGuard(row.owner_id,row.author_id,row.author_email,row.workspace_id,row.program_id!)));
   const goal=decode(row,shareAvailable);
   goals.push({...goal,progress:goalProgress(goal,sessions,measurements,today,goal.kind==='rom'?rehab.length>500:history.length>500)});
  }
  const options=await choices(g);
  await requireGate(g.guard);
  // Reload exact goal versions before returning sensitive coach-visible progress.
  if(g.coach){const latest=(await db.prepare(`SELECT id,version FROM personal_goals WHERE owner_id=? ${scope} AND status<>'archived' ORDER BY CASE status WHEN 'proposed' THEN 0 ELSE 1 END,updated_at DESC,id LIMIT 20`).bind(...args).all<{id:string;version:number}>()).results;if(JSON.stringify(latest)!==JSON.stringify(rows.map(({id,version})=>({id,version}))))throw new TrainingError('היעדים השתנו בזמן הטעינה. רעננו.',409);}
  if(g.coach)await requireGate(g.guard);
  return {ownerId:g.owner,today,goals,...options,coach:g.coach,canCreate:rows.length<goalLimit};
 }
 async function write(u:StaffIdentity,c:Context,input:unknown){
  const g=await context(u,c),p=inputRecord(input),today=calendarToday(),at=new Date().toISOString(),id=validId(p.id),version=integerField(p.version,'גרסה',0,1000000);
  if(p.expectedOwnerId!==g.owner)throw new TrainingError('החשבון או התיק השתנו. רעננו.',409);
  if(p.action==='create'){
   if(version!==0)throw new TrainingError('גרסה לא תקינה.');
   const v=parseGoal(p,today);
   if(g.coach&&!['strength','workouts'].includes(v.kind))throw new TrainingError('יעדי מאמן משותפים מוגבלים לכוח ולאימוני כוח מתועדים.');
   const options=await choices(g),list=v.kind==='strength'?options.strength:v.kind==='rom'?options.rom:v.kind==='duration'||v.kind==='distance'?cardioChoices(v.kind):[];
   const selector=v.kind==='workouts'?{}:list.find(o=>o.key===v.choice)?.selector;
   if(!selector)throw new TrainingError('בחרו מדד זמין בתיק.');
   const row=await db.prepare(`INSERT INTO personal_goals(id,owner_id,author_id,author_email,workspace_id,program_id,kind,selector_json,target,start_day,end_day,status,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${g.guard.sql} AND (SELECT COUNT(*) FROM personal_goals WHERE owner_id=? AND status<>'archived')<? ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,g.owner,u.userId,g.email,g.workspace,g.programId,v.kind,JSON.stringify(selector),v.target,v.startDay,v.endDay,g.coach?'proposed':'active',at,at,...g.guard.args,g.owner,goalLimit).first();
   if(!row){await requireGate(g.guard);throw new TrainingError('היעד כבר קיים או שהגעתם למכסת היעדים הפעילים.',409);}return {ok:true};
  }
  const r=await db.prepare('SELECT * FROM personal_goals WHERE id=? AND owner_id=?').bind(id,g.owner).first<Row>();
  if(!r||g.coach&&(r.author_id!==u.userId||r.workspace_id!==g.workspace||r.program_id!==g.programId))throw new TrainingError('היעד אינו זמין.',404);
  if(r.version!==version||r.status==='archived')throw new TrainingError('היעד השתנה. רעננו.',409);
  let guard=g.guard,sql='',args:(string|number)[]=[];
  if(p.action==='accept'&&!g.coach&&r.status==='proposed'){
   guard=combineCareGuards(guard,sharedGuard(r.owner_id,r.author_id,r.author_email,r.workspace_id,r.program_id!));await requireGate(guard);
   if(r.end_day<today)throw new TrainingError('מועד היעד חלף.',409);
   sql="status='active'";
  }else if(p.action==='archive'&&p.confirmed===true){sql="status='archived'";}
  else if(p.action==='edit'&&!g.coach&&r.author_id===g.owner&&r.status==='active'){
   const target=goalTarget(r.kind,p.target),dates=goalDates(r.start_day,p.endDay,today);sql='target=?,end_day=?';args=[target,dates.endDay];
  }else throw new TrainingError('פעולה לא מותרת.');
  const row=await db.prepare(`UPDATE personal_goals SET ${sql},version=version+1,updated_at=? WHERE id=? AND owner_id=? AND version=? AND ${guard.sql} RETURNING id`).bind(...args,at,id,g.owner,version,...guard.args).first();
  if(!row){await requireGate(guard);throw new TrainingError('היעד השתנה. רעננו.',409);}return {ok:true};
 }
 return {get,write};
}
