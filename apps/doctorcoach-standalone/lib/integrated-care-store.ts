import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {configuredDietitian} from './nutrition-exchanges-store.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {CONSENT_REVISION} from './intake.ts';
import {TrainingError} from './training.ts';
import {inputRecord,integerField,textField,validId} from './care.ts';
import {todayIsrael} from './wellness.ts';
import {personalNutritionPlanStore} from './personal-nutrition-plan-store.ts';
import {parsePlanFollowup,parseLabRecord,type PlanFollowup,type PlanFollowupBundle,type LabRecord,type LabBundle,type LabQueue} from './integrated-care.ts';
import type {PersonalPlanContent} from './personal-nutrition-plan.ts';
type Config=CareConfig&{liorEmail?:string};
const notDeleted=(id:string)=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
const deny=()=>new TrainingError('אין הרשאה למידע זה.',403),conflict=()=>new TrainingError('הרשומה או ההרשאה השתנו. רעננו לפני פעולה נוספת.',409);
const owner=(config:Config)=>{const e=[...new Set((config.ownerProgramEmails??'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean))];return e.length===1?e[0]:null;};
const feedbackCols='f.id,f.plan_id AS planId,p.revision AS planRevision,f.kind,f.goal,f.experience,f.note,f.state,f.version,f.created_at AS createdAt,f.reviewed_at AS reviewedAt,f.response';
const labCols='id,analyte,day,numeric_value AS numericValue,text_value AS textValue,unit,source_note AS sourceNote,state,version,created_at AS createdAt,review_note AS reviewNote,reviewed_at AS reviewedAt';
export function integratedCareStore(db:D1Database,config:Config={}){
 const diet=configuredDietitian(config),physician=owner(config),planStore=personalNutritionPlanStore(db,config);
 const dietRole=(u:StaffIdentity,c:string)=>u.userId===c?'patient' as const:diet&&u.email.toLowerCase()===diet?'dietitian' as const:null;
 const labRole=(u:StaffIdentity,c:string)=>u.userId===c?'patient' as const:physician&&u.email.toLowerCase()===physician?'physician' as const:null;
 const dietGuard=(u:StaffIdentity,c:string)=>diet?combineCareGuards(notDeleted(u.userId),notDeleted(c),healthConsentGuard(c),staffRoleGuard(diet,'dietitian',config),nutritionCredentialGuard(diet),careConnectionGuard({clientId:c,email:diet,role:'dietitian',grant:'nutrition_access'},config),{sql:'EXISTS(SELECT 1 FROM care_profiles WHERE user_id=?)',args:[c]}):{sql:'0=1',args:[] as string[]};
 const labGuard=(u:StaffIdentity,c:string,write=false)=>u.userId===c?combineCareGuards(notDeleted(c),...(write?[healthConsentGuard(c)]:[])):physician&&u.email.toLowerCase()===physician?combineCareGuards(notDeleted(u.userId),notDeleted(c),healthConsentGuard(c),staffRoleGuard(physician,'clinician',config),careConnectionGuard({clientId:c,email:physician,role:'clinician',grant:'medical_access'},config)):{sql:'0=1',args:[] as string[]};
 async function allowed(g:{sql:string;args:(string|number)[]}){return !!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;}
 async function requireGuard(g:{sql:string;args:(string|number)[]}){if(!await allowed(g))throw deny();}
 async function feedback(u:StaffIdentity,c:string,offset=0):Promise<PlanFollowupBundle>{
  integerField(offset,'עמוד',0,1000000);const viewer=dietRole(u,c);if(!viewer)throw deny();await requireGuard(notDeleted(u.userId));
  const self=viewer==='patient',g=dietGuard(u,c),gate=self?notDeleted(c):g,today=todayIsrael(),empty:PlanFollowupBundle={viewer,available:false,active:null,items:[],limited:false,offset,today};
  if(!self&&!await allowed(g))return empty;
  const result=await db.prepare(`SELECT ${feedbackCols} FROM nutrition_plan_followups f JOIN personal_nutrition_plans p ON p.id=f.plan_id AND p.client_id=f.client_id AND p.dietitian_email=f.dietitian_email WHERE f.client_id=? AND p.state IN ('published','withdrawn') ${self?'':"AND f.dietitian_email=? AND f.state<>'withdrawn'"} AND (${gate.sql}) ORDER BY f.created_at DESC,f.id LIMIT 51 OFFSET ?`).bind(c,...(self?[]:[diet!]),...gate.args,offset).all<PlanFollowup>();
  const activeId=await planStore.activeFor(u,c);let active:PlanFollowupBundle['active']=null;
  if(activeId){const row=await db.prepare("SELECT id,revision,content_json AS content FROM personal_nutrition_plans WHERE id=? AND client_id=? AND dietitian_email=? AND state='published'").bind(activeId,c,diet!).first<{id:string;revision:number;content:string}>();if(row){const content=JSON.parse(row.content) as PersonalPlanContent;active={id:row.id,revision:row.revision,goals:content.goals,followupDay:content.followupDay};}}
  await requireGuard(notDeleted(u.userId));if(!await allowed(g)){if(!self)return empty;active=null;}
  return {...empty,available:true,active,items:result.results.slice(0,50),limited:result.results.length>50};
 }
 async function labs(u:StaffIdentity,c:string,offset=0):Promise<LabBundle>{
  integerField(offset,'עמוד',0,1000000);const viewer=labRole(u,c);if(!viewer)throw deny();const g=labGuard(u,c);await requireGuard(g);
  const rows=await db.prepare(`SELECT ${labCols} FROM medical_lab_records WHERE client_id=? ${viewer==='physician'?"AND state<>'withdrawn'":''} AND (${g.sql}) ORDER BY day DESC,created_at DESC,id LIMIT 201 OFFSET ?`).bind(c,...g.args,offset).all<LabRecord>();await requireGuard(g);
  return {viewer,items:rows.results.slice(0,200),limited:rows.results.length>200,offset,today:todayIsrael()};
 }
 return {feedback,labs,async changeFeedback(u:StaffIdentity,c:string,payload:unknown){
  const viewer=dietRole(u,c);if(!viewer)throw deny();const p=inputRecord(payload),id=validId(p.id),at=new Date().toISOString(),g=dietGuard(u,c);let row:unknown;
  if(p.action==='withdraw'&&viewer==='patient'){
   const v=integerField(p.version,'גרסה',1,1000000);if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
   row=await db.prepare("UPDATE nutrition_plan_followups SET state='withdrawn',withdrawn_at=?,updated_at=?,version=version+1 WHERE id=? AND client_id=? AND version=? AND state<>'withdrawn' AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?) RETURNING id").bind(at,at,id,c,v,c).first();
  }else{
   await requireGuard(g);if(!diet)throw deny();
   if(p.action==='create'&&viewer==='patient'){
    const plan=validId(p.planId),f=parsePlanFollowup(p);if(p.confirmed!==true)throw new TrainingError('נדרש אישור שיתוף מפורש.');
    row=await db.prepare(`INSERT INTO nutrition_plan_followups(id,client_id,dietitian_email,plan_id,kind,goal,experience,note,state,created_at,updated_at)
     SELECT ?,?,?,?,?,?,?,?,'pending',?,? WHERE (${g.sql}) AND EXISTS(SELECT 1 FROM personal_nutrition_plans p WHERE p.id=? AND p.client_id=? AND p.dietitian_email=? AND p.state='published'
     AND p.id=(SELECT x.id FROM personal_nutrition_plans x WHERE x.client_id=p.client_id AND x.state IN ('published','withdrawn') ORDER BY x.published_at DESC,x.rowid DESC LIMIT 1)
     AND p.id=(SELECT x.id FROM personal_nutrition_plans x WHERE x.client_id=p.client_id AND x.dietitian_email=p.dietitian_email AND x.state IN ('published','withdrawn') ORDER BY x.revision DESC LIMIT 1)
     AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=p.author_id) AND (? IS NULL OR EXISTS(SELECT 1 FROM json_each(p.content_json,'$.goals') x WHERE x.value=?))) ON CONFLICT DO NOTHING RETURNING id`)
     .bind(id,c,diet,plan,f.kind,f.goal,f.experience,f.note,at,at,...g.args,plan,c,diet,f.goal,f.goal).first();
   }else if(p.action==='review'&&viewer==='dietitian'){
    const v=integerField(p.version,'גרסה',1,1000000),response=textField(p.response,'מענה מקצועי',2000,2);if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש לשיתוף.');
    row=await db.prepare(`UPDATE nutrition_plan_followups SET state='reviewed',reviewer_id=?,response=?,reviewed_at=?,updated_at=?,version=version+1 WHERE id=? AND client_id=? AND dietitian_email=? AND version=? AND state='pending' AND (${g.sql}) RETURNING id`).bind(u.userId,response,at,at,id,c,diet,v,...g.args).first();
   }else throw deny();
  }if(!row)throw conflict();return feedback(u,c);
 },async changeLab(u:StaffIdentity,c:string,payload:unknown){
  const viewer=labRole(u,c);if(!viewer)throw deny();const p=inputRecord(payload),id=validId(p.id),at=new Date().toISOString(),g=labGuard(u,c,p.action==='create');let row:unknown;await requireGuard(g);
  if(p.action==='create'&&viewer==='patient'){
   if(p.confirmed!==true)throw new TrainingError('נדרש אישור שהפרטים הועתקו ממקור הבדיקה.');const v=parseLabRecord(p,todayIsrael());
   row=await db.prepare(`INSERT INTO medical_lab_records(id,client_id,analyte,day,numeric_value,text_value,unit,source_note,created_at,state) SELECT ?,?,?,?,?,?,?,?,?,'pending' WHERE (${g.sql}) ON CONFLICT DO NOTHING RETURNING id`).bind(id,c,v.analyte,v.day,v.numericValue,v.textValue,v.unit,v.sourceNote,at,...g.args).first();
   // The original insert may have committed before the phone lost its response.
   // Match all immutable fields, including nullable numeric/text alternatives.
   if(!row){
    row=await db.prepare(`SELECT id FROM medical_lab_records
      WHERE id=? AND client_id=? AND state IN ('pending','reviewed')
      AND analyte=? AND day=? AND numeric_value IS ? AND text_value IS ?
      AND unit=? AND source_note=? AND (${g.sql})`)
     .bind(id,c,v.analyte,v.day,v.numericValue,v.textValue,v.unit,v.sourceNote,...g.args).first();
   }
  }else if(p.action==='review'&&viewer==='physician'){
   const v=integerField(p.version,'גרסה',1,1000000),note=textField(p.note,'התייחסות מקצועית',4000,0);if(p.confirmed!==true)throw new TrainingError('נדרש אישור שעיינת בתוצאה ובמקור.');
   row=await db.prepare(`UPDATE medical_lab_records SET state='reviewed',reviewer_id=?,review_note=?,reviewed_at=?,version=version+1 WHERE id=? AND client_id=? AND version=? AND state='pending' AND (${g.sql}) RETURNING id`).bind(u.userId,note,at,id,c,v,...g.args).first();
  }else if(p.action==='withdraw'&&viewer==='patient'){
   const v=integerField(p.version,'גרסה',1,1000000);if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
   row=await db.prepare(`UPDATE medical_lab_records SET state='withdrawn',withdrawn_at=?,version=version+1 WHERE id=? AND client_id=? AND version=? AND state<>'withdrawn' AND (${g.sql}) RETURNING id`).bind(at,id,c,v,...g.args).first();
  }else throw deny();if(!row)throw conflict();return labs(u,c);
 },async labQueue(u:StaffIdentity):Promise<LabQueue>{
  if(!physician||u.email.toLowerCase()!==physician)throw deny();const role=combineCareGuards(notDeleted(u.userId),staffRoleGuard(physician,'clinician',config));await requireGuard(role);
  const rows=await db.prepare(`WITH eligible AS (SELECT DISTINCT p.user_id id,p.name FROM care_profiles p WHERE p.user_id<>? AND (${role.sql})
    AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=p.user_id)
    AND EXISTS(SELECT 1 FROM care_connections c WHERE c.client_id=p.user_id AND c.staff_email=? AND c.active=1 AND c.scope='care' AND c.medical_access<>0)
    AND NOT EXISTS(SELECT 1 FROM json_each(?) required WHERE COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=p.user_id AND consent_id=required.value ORDER BY created_at DESC,rowid DESC LIMIT 1),0)=0))
    SELECT e.id AS clientId,e.name AS clientName,count(l.id) AS pending,max(l.day) AS latestDay FROM eligible e JOIN medical_lab_records l ON l.client_id=e.id AND l.state='pending' GROUP BY e.id,e.name ORDER BY latestDay DESC,e.id LIMIT 101`).bind(u.userId,...role.args,physician,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION).all<LabQueue['items'][number]>();
  await requireGuard(role);return {items:rows.results.slice(0,100),limited:rows.results.length>100,today:todayIsrael()};
 }};
}
