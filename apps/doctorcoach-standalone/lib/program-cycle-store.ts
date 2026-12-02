import {careStore,type CareConfig} from './care-store.ts';
import {inputRecord,textField,validId,integerField} from './care.ts';
import {combineCareGuards} from './care-write-guard.ts';
import {healthConsentGuard} from './consent-server.ts';
import {workspaceClientGuard} from './coach-workspace-guard.ts';
import {activityPrivacy} from './activity-privacy.ts';
import {availableCustomExercises} from './custom-exercises.ts';
import {isStaff,type StaffIdentity} from './staff.ts';
import {TrainingError,type PlanItem} from './training.ts';
import {programItemsForWrite} from './custom-exercise-types.ts';
import {cycleLimits,parseCycle,type ProgramCycle,type CycleBlock} from './program-cycles.ts';
type Context={clientId:string;workspaceId?:string};
type Row={id:string;title:string;start_day:string;blocks_json:string;version:number;updated_at:string};
const decode=(r:Row):ProgramCycle=>({id:r.id,title:r.title,startDay:r.start_day,blocks:JSON.parse(r.blocks_json),version:r.version,updatedAt:r.updated_at});
export function programCycleStore(db:D1Database,config:CareConfig={}){
 async function gate(u:StaffIdentity,context:Context){
  if(isStaff(u,config.operationsEmails)||u.userId===context.clientId)throw new TrainingError('מחזורי אימון זמינים למאמן מורשה בלבד.',403);
  const client=textField(context.clientId,'מתאמן',200,1),workspace=context.workspaceId?validId(context.workspaceId):'';
  const care=careStore(db,config);let actor;
  if(workspace)actor=workspaceClientGuard(u.userId,workspace,client);
  else{const a=await care.authorize(u,client);if(!a.program||a.self||!a.staff)throw new TrainingError('נדרשת הרשאת עריכת תוכנית.',403);actor=care.programGuard(client,a.staff.email);}
  const guard=combineCareGuards(actor,healthConsentGuard(client),{sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (?,?))',args:[u.userId,client]});
  await requireGate(guard);return {guard,client,workspace,scope:[u.userId,client,workspace]};
 }
 async function requireGate(g:{sql:string;args:(string|number)[]}){if(!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed)throw new TrainingError('השיוך או הרשאות השיתוף השתנו. רעננו.',403);}
 const columns='id,title,start_day,blocks_json,version,updated_at',scopeSql='owner_id=? AND client_id=? AND workspace_id=?';
 async function get(u:StaffIdentity,context:Context,id?:string){
  const g=await gate(u,context);
  if(id){const privacy=await activityPrivacy(db,u,g.client);const row=await db.prepare(`SELECT ${columns} FROM coach_program_cycles WHERE id=? AND ${scopeSql}`).bind(validId(id),...g.scope).first<Row>();await requireGate(g.guard);if(!row)throw new TrainingError('המחזור אינו זמין בתיק זה.',404);const cycle=decode(row);cycle.blocks=cycle.blocks.map(b=>b.programId?privacy.sanitize(b):b);await privacy.recheck();await requireGate(g.guard);return {cycle};}
  const rows=await db.prepare(`SELECT id,title,start_day AS startDay,version,updated_at AS updatedAt,json_array_length(blocks_json) blockCount,(SELECT SUM(json_extract(value,'$.weeks')) FROM json_each(blocks_json)) weeks FROM coach_program_cycles WHERE ${scopeSql} ORDER BY updated_at DESC,id LIMIT ?`).bind(...g.scope,cycleLimits.cycles).all<import('./program-cycles.ts').CycleSummary>();await requireGate(g.guard);return {cycles:rows.results};
 }
 async function resolveLinked(block:CycleBlock,g:Awaited<ReturnType<typeof gate>>,u:StaffIdentity){
  if(!block.programId)return block;
  const row=g.workspace?await db.prepare("SELECT p.title,p.items_json FROM workspace_programs p WHERE p.id=? AND p.client_id=? AND p.workspace_id=? AND EXISTS(SELECT 1 FROM audit_events e WHERE e.id='workspace-program-assigned:'||p.id AND e.actor_id=? AND e.subject_id=p.client_id AND e.action='workspace_program_assigned')").bind(block.programId,g.client,g.workspace,u.userId).first<{title:string;items_json:string}>():await db.prepare('SELECT title,items_json FROM care_programs WHERE id=? AND client_id=? AND applied_at IS NOT NULL').bind(block.programId,g.client).first<{title:string;items_json:string}>();
  if(!row)throw new TrainingError('גרסת התוכנית אינה זמינה בתיק זה.',404);
  // Source is immutable published program data, not the request payload.
  return {...block,programTitle:row.title,items:programItemsForWrite(JSON.parse(row.items_json) as PlanItem[])};
 }
 return {get,async write(u:StaffIdentity,context:Context,payload:unknown){
  const g=await gate(u,context),p=inputRecord(payload),id=validId(p.id),version=integerField(p.version,'גרסת מחזור',0,1000000),at=new Date().toISOString();
  if(p.action==='delete'){
   if(p.confirmed!==true||version<1)throw new TrainingError('נדרש אישור מחיקה.');
   const row=await db.prepare(`DELETE FROM coach_program_cycles WHERE id=? AND ${scopeSql} AND version=? AND ${g.guard.sql} RETURNING id`).bind(id,...g.scope,version,...g.guard.args).first();
   if(!row){await requireGate(g.guard);throw new TrainingError('המחזור השתנה. רעננו.',409);}return {ok:true};
  }
  if(p.action!=='save')throw new TrainingError('פעולת מחזור לא מוכרת.');
  const cycle=parseCycle(p,await availableCustomExercises(db,u.userId,g.workspace?undefined:g.client));
  const privacy=await activityPrivacy(db,u,g.client);
  cycle.blocks=await Promise.all(cycle.blocks.map(async b=>b.programId?privacy.sanitize(await resolveLinked(b,g,u)):b));
  await privacy.recheck();
  const json=JSON.stringify(cycle.blocks);if(new TextEncoder().encode(json).length>cycleLimits.bytes)throw new TrainingError('המחזור גדול מדי. פצלו למחזור נוסף.');
  const row=version===0?await db.prepare(`INSERT INTO coach_program_cycles(id,owner_id,client_id,workspace_id,title,start_day,blocks_json,version,created_at,updated_at) SELECT ?,?,?,?,?,?,?,1,?,? WHERE ${g.guard.sql} AND (SELECT COUNT(*) FROM coach_program_cycles WHERE ${scopeSql})<? ON CONFLICT(id) DO NOTHING RETURNING version`).bind(id,...g.scope,cycle.title,cycle.startDay,json,at,at,...g.guard.args,...g.scope,cycleLimits.cycles).first():await db.prepare(`UPDATE coach_program_cycles SET title=?,start_day=?,blocks_json=?,version=version+1,updated_at=? WHERE id=? AND ${scopeSql} AND version=? AND ${g.guard.sql} RETURNING version`).bind(cycle.title,cycle.startDay,json,at,id,...g.scope,version,...g.guard.args).first();
  if(!row){await requireGate(g.guard);throw new TrainingError('המחזור השתנה או שנוצלה מכסת המחזורים. רעננו לפני שמירה נוספת.',409);}
  await requireGate(g.guard);await privacy.recheck();return {cycle:{...cycle,version:version+1,updatedAt:at}};
 }};
}
