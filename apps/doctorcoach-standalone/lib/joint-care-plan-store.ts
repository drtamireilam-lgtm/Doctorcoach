import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {careConnectionGuard,combineCareGuards} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,textField,integerField,validId} from './care.ts';
import {calendarDate} from './training-calendar.ts';
import {careRoles,careKinds,careProgress,type JointItem,type JointPlan,type JointRole,type JointKind,type JointConsent,type JointProgress} from './joint-care-plan.ts';
type Config=CareConfig&{liorEmail?:string};
type Row={id:string;kind:JointKind;assignee:JointRole;author_role:Exclude<JointRole,'patient'>;title:string;detail:string;due_day:string|null;consent_state:JointConsent;progress:JointProgress;version:number;created_at:string;updated_at:string;consent_at:string|null;progress_at:string|null};
const emails=(value?:string)=>[...new Set((value??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
const deny=()=>new TrainingError('אין הרשאה לתוכנית זו.',403);
const dto=(r:Row):JointItem=>({id:r.id,kind:r.kind,assignee:r.assignee,author:r.author_role,title:r.title,detail:r.detail,dueDay:r.due_day,consent:r.consent_state,progress:r.progress,version:r.version,createdAt:r.created_at,updatedAt:r.updated_at,consentAt:r.consent_at,progressAt:r.progress_at});
export function jointCarePlanStore(db:D1Database,config:Config={}){
 const owner=emails(config.ownerProgramEmails),lior=emails(config.liorEmail);
 const team=owner.length===1&&lior.length===1&&owner[0]!==lior[0]?{physician:owner[0],dietitian:lior[0]}:null;
 function role(user:StaffIdentity,clientId:string):JointRole|null{
  if(user.userId===clientId)return 'patient';
  const email=user.email.toLowerCase();
  return team&&email===team.physician?'physician':team&&email===team.dietitian?'dietitian':null;
 }
 function guard(clientId:string){
  if(!team)return {sql:'0=1',args:[] as (string|number)[]};
  return combineCareGuards({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[clientId]},healthConsentGuard(clientId),careConnectionGuard({clientId,email:team.physician,role:'clinician',grant:'medical_access'},config),careConnectionGuard({clientId,email:team.dietitian,role:'dietitian',grant:'nutrition_access'},config),nutritionCredentialGuard(team.dietitian));
 }
 function pairGuard(){return team?{sql:'physician_email=? AND dietitian_email=?',args:[team.physician,team.dietitian]}:{sql:'0=1',args:[] as string[]};}
 async function list(user:StaffIdentity,clientId:string):Promise<JointPlan>{
  const viewer=role(user,clientId);
  if(viewer==='patient'){
   const rows=await db.prepare('SELECT * FROM joint_care_items WHERE client_id=? ORDER BY updated_at DESC,id').bind(clientId).all<Row>();
   return {viewer,canCreate:false,items:rows.results.map(dto)};
  }
  if(!viewer){if(!team&&owner.includes(user.email.toLowerCase()))return {viewer:'setup-pending',canCreate:false,items:[]};throw deny();}
  const g=guard(clientId),p=pairGuard();
  const allowed=await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS allowed`).bind(...g.args).first<{allowed:number}>();
  if(!allowed?.allowed)return {viewer,canCreate:false,items:[]};
  const rows=await db.prepare(`SELECT * FROM joint_care_items WHERE client_id=? AND (${p.sql}) AND (${g.sql}) AND (consent_state='shared' OR (author_id=? AND author_role=? AND consent_state IN ('pending','declined'))) ORDER BY updated_at DESC,id`).bind(clientId,...p.args,...g.args,user.userId,viewer).all<Row>();
  return {viewer,canCreate:true,items:rows.results.map(dto)};
 }
 return {list,async change(user:StaffIdentity,clientId:string,input:unknown){
  const x=inputRecord(input),id=validId(x.id),action=x.action,viewer=role(user,clientId),g=guard(clientId),p=pairGuard(),at=new Date().toISOString();
  if(!viewer)throw deny();
  if(x.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
  if(action==='create'){
   if(viewer==='patient'||!team)throw deny();
   if(!careKinds.some(k=>k===x.kind)||!careRoles.some(r=>r===x.assignee))throw new TrainingError('בחרו סוג ואחראי תקינים.');
   const title=textField(x.title,'כותרת',180,2),detail=textField(x.detail,'פירוט',2000,2),due=x.dueDay===null||x.dueDay===''||x.dueDay===undefined?null:calendarDate(x.dueDay);
   const row=await db.prepare(`INSERT INTO joint_care_items(id,client_id,author_id,author_role,physician_email,dietitian_email,kind,assignee,title,detail,due_day,consent_state,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,'pending',?,? WHERE ${g.sql} ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,clientId,user.userId,viewer,team.physician,team.dietitian,String(x.kind),String(x.assignee),title,detail,due,at,at,...g.args).first<{id:string}>();
   if(!row)throw new TrainingError('ההרשאה השתנתה או הפריט כבר קיים.',409);
  }else{
   const version=integerField(x.version,'גרסה',1,1000000);
   let sql:string,values:(string|number)[],where:string,guards:(string|number)[]=[];
   if(viewer==='patient'&&action==='share'){
    sql="consent_state='shared',consent_at=?";values=[at];where=`consent_state='pending' AND (${p.sql}) AND (${g.sql})`;guards=[...p.args,...g.args];
   }else if(viewer==='patient'&&action==='decline'){
    sql="consent_state='declined'";values=[];where="consent_state='pending'";
   }else if(viewer==='patient'&&action==='revoke'){
    sql="consent_state='revoked'";values=[];where="consent_state='shared'";
   }else if(viewer!=='patient'&&action==='cancel'){
    sql="consent_state='cancelled'";values=[];where=`consent_state IN ('pending','shared') AND author_id=? AND author_role=? AND (${p.sql}) AND (${g.sql})`;guards=[user.userId,viewer,...p.args,...g.args];
   }else if(action==='progress'){
    if(!careProgress.some(s=>s===x.progress))throw new TrainingError('בחרו סטטוס תקין.');
    sql='progress=?,progress_at=?';values=[String(x.progress),at];where=`consent_state='shared' AND assignee=? AND progress<>? AND (${p.sql}) AND (${g.sql})`;guards=[viewer,String(x.progress),...p.args,...g.args];
   }else throw deny();
   const row=await db.prepare(`UPDATE joint_care_items SET ${sql},version=version+1,updated_at=? WHERE id=? AND client_id=? AND version=? AND (${where}) RETURNING id`).bind(...values,at,id,clientId,version,...guards).first<{id:string}>();
   if(!row)throw new TrainingError('הפריט או ההרשאה השתנו. רעננו את המסך.',409);
  }
  return list(user,clientId);
 }};
}
