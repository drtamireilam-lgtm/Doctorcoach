import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {careConnectionGuard,combineCareGuards} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,textField,integerField,validId} from './care.ts';
import {calendarDate} from './training-calendar.ts';
import {conditions,type Condition,type ConditionBundle,type ConditionPathway,type ConditionCheckin} from './condition-pathways.ts';
import type {JointRole,JointConsent} from './joint-care-plan.ts';
type Config=CareConfig&{liorEmail?:string};
type Row={id:string;condition_key:Condition;author_role:Exclude<JointRole,'patient'>;focus:string;due_day:string|null;consent_state:JointConsent;version:number;created_at:string;updated_at:string;checkin_id:string|null;observations:string;questions:string;context:string;checkin_state:ConditionCheckin['state'];checkin_version:number;checkin_created:string;checkin_updated:string};
const emails=(value?:string)=>[...new Set((value??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
const deny=()=>new TrainingError('אין הרשאה למסלול זה.',403);
export function conditionPathwaysStore(db:D1Database,config:Config={}){
 const owner=emails(config.ownerProgramEmails),lior=emails(config.liorEmail);
 const team=owner.length===1&&lior.length===1&&owner[0]!==lior[0]?{physician:owner[0],dietitian:lior[0]}:null;
 const role=(user:StaffIdentity,clientId:string):JointRole|null=>user.userId===clientId?'patient':team&&user.email.toLowerCase()===team.physician?'physician':team&&user.email.toLowerCase()===team.dietitian?'dietitian':null;
 const guard=(clientId:string)=>team?combineCareGuards({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[clientId]},healthConsentGuard(clientId),careConnectionGuard({clientId,email:team.physician,role:'clinician',grant:'medical_access'},config),careConnectionGuard({clientId,email:team.dietitian,role:'dietitian',grant:'nutrition_access'},config),nutritionCredentialGuard(team.dietitian)):{sql:'0=1',args:[] as (string|number)[]};
 const pair=()=>team?{sql:'p.physician_email=? AND p.dietitian_email=?',args:[team.physician,team.dietitian]}:{sql:'0=1',args:[] as string[]};
 async function list(user:StaffIdentity,clientId:string):Promise<ConditionBundle>{
  const viewer=role(user,clientId),g=guard(clientId),p=pair();
  if(!viewer){if(!team&&owner.includes(user.email.toLowerCase()))return {viewer:'setup-pending',canCreate:false,pathways:[]};throw deny();}
  const self=viewer==='patient';
  const allowed=self?false:!!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;
  if(!self&&!allowed)return {viewer,canCreate:false,pathways:[]};
  const result=await db.prepare(`SELECT p.id,p.condition_key,p.author_role,p.focus,p.due_day,p.consent_state,p.version,p.created_at,p.updated_at,c.id AS checkin_id,c.observations,c.questions,c.context,c.state AS checkin_state,c.version AS checkin_version,c.created_at AS checkin_created,c.updated_at AS checkin_updated
   FROM condition_pathways p LEFT JOIN condition_pathway_checkins c ON c.pathway_id=p.id AND c.client_id=p.client_id ${self?'':"AND c.state='shared' AND p.consent_state='shared'"}
   WHERE p.client_id=? ${self?'':`AND (${p.sql}) AND (${g.sql}) AND (p.consent_state='shared' OR (p.author_id=? AND p.author_role=? AND p.consent_state IN ('pending','declined')))`}
   ORDER BY p.updated_at DESC,p.id,c.created_at DESC,c.id`).bind(clientId,...(self?[]:[...p.args,...g.args,user.userId,viewer])).all<Row>();
  const map=new Map<string,ConditionPathway>();
  for(const r of result.results){
   if(!map.has(r.id))map.set(r.id,{id:r.id,condition:r.condition_key,author:r.author_role,focus:r.focus,dueDay:r.due_day,consent:r.consent_state,version:r.version,createdAt:r.created_at,updatedAt:r.updated_at,checkins:[]});
   if(r.checkin_id)map.get(r.id)!.checkins.push({id:r.checkin_id,observations:r.observations,questions:r.questions,context:r.context,state:r.checkin_state,version:r.checkin_version,createdAt:r.checkin_created,updatedAt:r.checkin_updated});
  }
  return {viewer,canCreate:allowed,pathways:[...map.values()]};
 }
 return {list,async change(user:StaffIdentity,clientId:string,input:unknown){
  const x=inputRecord(input),id=validId(x.id),action=x.action,viewer=role(user,clientId),g=guard(clientId),p=pair(),at=new Date().toISOString();
  if(!viewer)throw deny();if(x.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
  let row:{id:string}|null;
  if(action==='create'){
   if(viewer==='patient'||!team)throw deny();
   if(!conditions.some(c=>c===x.condition))throw new TrainingError('בחרו מסלול תקין.');
   const focus=textField(x.focus,'נושא שסוכם למעקב',1500,2),due=x.dueDay===null||x.dueDay===''||x.dueDay===undefined?null:calendarDate(x.dueDay);
   row=await db.prepare(`INSERT INTO condition_pathways(id,client_id,author_id,author_role,physician_email,dietitian_email,condition_key,focus,due_day,consent_state,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,'pending',?,? WHERE ${g.sql} ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,clientId,user.userId,viewer,team.physician,team.dietitian,String(x.condition),focus,due,at,at,...g.args).first<{id:string}>();
  }else if(action==='submit'){
   if(viewer!=='patient')throw deny();const pathId=validId(x.pathwayId),version=integerField(x.version,'גרסה',1,1000000);
   const observations=textField(x.observations,'תצפיות אישיות',1500,2),questions=textField(x.questions??'','שאלות',1500,0),context=textField(x.context??'','מידע משלים',1500,0);
   row=await db.prepare(`INSERT INTO condition_pathway_checkins(id,pathway_id,client_id,observations,questions,context,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM condition_pathways p WHERE p.id=? AND p.client_id=? AND p.version=? AND p.consent_state='shared' AND (${p.sql}) AND (${g.sql})) ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,pathId,clientId,observations,questions,context,at,at,pathId,clientId,version,...p.args,...g.args).first<{id:string}>();
  }else if(action==='withdraw-checkin'){
   if(viewer!=='patient')throw deny();const version=integerField(x.version,'גרסה',1,1000000);
   row=await db.prepare("UPDATE condition_pathway_checkins SET state='withdrawn',version=version+1,updated_at=? WHERE id=? AND client_id=? AND version=? AND state='shared' RETURNING id").bind(at,id,clientId,version).first<{id:string}>();
  }else{
   const version=integerField(x.version,'גרסה',1,1000000);
   let set:string,args:(string|number)[],where:string,guards:(string|number)[]=[];
   if(viewer==='patient'&&action==='share'){set="consent_state='shared',consent_at=?";args=[at];where=`p.consent_state='pending' AND (${p.sql}) AND (${g.sql})`;guards=[...p.args,...g.args];}
   else if(viewer==='patient'&&action==='decline'){set="consent_state='declined'";args=[];where="p.consent_state='pending'";}
   else if(viewer==='patient'&&action==='revoke'){set="consent_state='revoked'";args=[];where="p.consent_state='shared'";}
   else if(viewer!=='patient'&&action==='cancel'){set="consent_state='cancelled'";args=[];where=`p.consent_state IN ('pending','shared') AND p.author_id=? AND p.author_role=? AND (${p.sql}) AND (${g.sql})`;guards=[user.userId,viewer,...p.args,...g.args];}
   else throw deny();
   row=await db.prepare(`UPDATE condition_pathways AS p SET ${set},version=version+1,updated_at=? WHERE id=? AND client_id=? AND version=? AND (${where}) RETURNING id`).bind(...args,at,id,clientId,version,...guards).first<{id:string}>();
  }
  if(!row)throw new TrainingError('המסלול או ההרשאה השתנו. רעננו את המסך.',409);
  return list(user,clientId);
 }};
}
