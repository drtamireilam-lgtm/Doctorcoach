import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {configuredDietitian} from './nutrition-exchanges-store.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,integerField,validId} from './care.ts';
import {todayIsrael} from './wellness.ts';
import {parsePersonalPlan,canPublishPersonalPlan,type PersonalPlan,type PersonalPlanBundle} from './personal-nutrition-plan.ts';
type Config=CareConfig&{liorEmail?:string};
type Row=Omit<PersonalPlan,'content'>&{contentJson:string;dietitianEmail:string;authorId:string};
const cols='id,revision,edit_version AS editVersion,previous_id AS previousId,state,content_json AS contentJson,created_at AS createdAt,updated_at AS updatedAt,published_at AS publishedAt,withdrawn_at AS withdrawnAt,dietitian_email AS dietitianEmail,author_id AS authorId';
const notDeleted=(id:string)=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
const denied=()=>new TrainingError('אין הרשאה לתוכנית התזונה האישית.',403);
const conflict=()=>new TrainingError('התוכנית או ההרשאה השתנו. רעננו לפני פעולה נוספת.',409);
export function personalNutritionPlanStore(db:D1Database,config:Config={}){
 const diet=configuredDietitian(config);
 const role=(u:StaffIdentity,c:string)=>u.userId===c?'patient' as const:diet&&u.email.toLowerCase()===diet?'dietitian' as const:null;
 const guard=(u:StaffIdentity,c:string)=>diet?combineCareGuards(notDeleted(c),notDeleted(u.userId),healthConsentGuard(c),staffRoleGuard(diet,'dietitian',config),nutritionCredentialGuard(diet),careConnectionGuard({clientId:c,email:diet,role:'dietitian',grant:'nutrition_access'},config),{sql:'EXISTS(SELECT 1 FROM care_profiles WHERE user_id=?)',args:[c]}):{sql:'0=1',args:[] as string[]};
 const liveTip="SELECT id FROM personal_nutrition_plans WHERE client_id=? AND dietitian_email=? AND state IN ('published','withdrawn') ORDER BY revision DESC LIMIT 1";
 async function allowed(g:{sql:string;args:(string|number)[]}){return !!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;}
 async function activeFor(u:StaffIdentity,c:string){
  if(!diet||!role(u,c))return null;const g=guard(u,c);
  const tip=await db.prepare(`SELECT id FROM personal_nutrition_plans p WHERE p.client_id=? AND p.dietitian_email=? AND p.state='published'
   AND p.id=(${liveTip}) AND p.id=(SELECT x.id FROM personal_nutrition_plans x WHERE x.client_id=? AND x.state IN ('published','withdrawn') ORDER BY x.published_at DESC,x.rowid DESC LIMIT 1)
   AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=p.author_id) AND (${g.sql})`).bind(c,diet,c,diet,c,...g.args).first<{id:string}>();
  return tip?.id??null;
 }
 async function list(u:StaffIdentity,c:string,offset=0):Promise<PersonalPlanBundle>{
  integerField(offset,'עמוד',0,1000000);
  const viewer=role(u,c);if(!viewer||!await allowed(notDeleted(u.userId)))throw denied();
  const self=viewer==='patient',g=guard(u,c),today=todayIsrael(),gate=self?notDeleted(c):g;
  const empty:PersonalPlanBundle={viewer,available:false,canManage:false,activeId:null,latestId:null,offset,plans:[],historyLimited:false,today};
  if(!self&&!await allowed(g))return empty;
  const result=await db.prepare(`SELECT ${cols} FROM personal_nutrition_plans WHERE client_id=? AND ${self?"state IN ('published','withdrawn')":"dietitian_email=? AND state<>'discarded'"} AND (${gate.sql}) ORDER BY CASE state WHEN 'draft' THEN 0 ELSE 1 END,published_at DESC,revision DESC,id LIMIT 51 OFFSET ?`).bind(c,...(self?[]:[diet!]),...gate.args,offset).all<Row>();
  const tip=diet?await db.prepare("SELECT id,state,author_id AS authorId FROM personal_nutrition_plans WHERE client_id=? AND dietitian_email=? AND state IN ('published','withdrawn') ORDER BY revision DESC LIMIT 1").bind(c,diet).first<{id:string;state:string;authorId:string}>():null;
  if(!await allowed(notDeleted(u.userId)))throw denied();const current=await allowed(g);
  if(!self&&!current)return empty;
  // Prior approved plans stay visible to their patient but are not active after revocation or replacement.
  const activeId=current?await activeFor(u,c):null;
  if(!self&&!await allowed(g))return empty;if(!await allowed(notDeleted(u.userId)))throw denied();
  return {...empty,available:true,canManage:!self,activeId,latestId:!self?tip?.id??null:null,historyLimited:result.results.length>50,plans:result.results.slice(0,50).map(({contentJson,dietitianEmail:_,authorId:__,...p})=>({...p,content:JSON.parse(contentJson)}))};
 }
 return {list,activeFor,async change(u:StaffIdentity,c:string,payload:unknown):Promise<PersonalPlanBundle>{
  if(role(u,c)!=='dietitian'||!diet)throw denied();const g=guard(u,c);if(!await allowed(g))throw denied();
  const p=inputRecord(payload),id=validId(p.id),at=new Date().toISOString(),today=todayIsrael();let row:unknown;
  if(p.action==='create'){
   const content=JSON.stringify(parsePersonalPlan(p.content,today)),previous=p.previousId===null||p.previousId===undefined?null:validId(p.previousId);
   row=await db.prepare(`INSERT INTO personal_nutrition_plans(id,client_id,dietitian_email,author_id,revision,previous_id,state,content_json,created_at,updated_at)
    SELECT ?,?,?,?,COALESCE((SELECT max(revision) FROM personal_nutrition_plans WHERE client_id=? AND dietitian_email=?),0)+1,?,'draft',?,?,? WHERE (${g.sql}) AND ? IS (${liveTip}) ON CONFLICT DO NOTHING RETURNING id`)
    .bind(id,c,diet,u.userId,c,diet,previous,content,at,at,...g.args,previous,c,diet).first();
  }else{
   const v=integerField(p.editVersion,'גרסה',1,1000000),base="id=? AND client_id=? AND dietitian_email=? AND author_id=? AND edit_version=?";
   if(p.action==='save'){
    const content=JSON.stringify(parsePersonalPlan(p.content,today));row=await db.prepare(`UPDATE personal_nutrition_plans SET content_json=?,updated_at=?,edit_version=edit_version+1 WHERE ${base} AND state='draft' AND (${g.sql}) RETURNING id`).bind(content,at,id,c,diet,u.userId,v,...g.args).first();
   }else if(p.action==='publish'){
    if(p.confirmed!==true||p.adequacyReviewed!==true||p.clinicalReviewed!==true)throw new TrainingError('נדרש אישור מקצועי מפורש של התאמה, תזונה מספקת ובדיקת ההקשר הקליני.');
    const draft=await db.prepare(`SELECT content_json AS contentJson FROM personal_nutrition_plans WHERE ${base} AND state='draft' AND (${g.sql})`).bind(id,c,diet,u.userId,v,...g.args).first<{contentJson:string}>();
    if(!draft)throw conflict();const parsed=parsePersonalPlan(JSON.parse(draft.contentJson),today);if(!canPublishPersonalPlan(parsed,today))throw new TrainingError('לפני שיתוף יש לתעד יעד, ארוחה, בדיקת אלרגיות והמשך מעקב.');
    row=await db.prepare(`UPDATE personal_nutrition_plans SET state='published',published_at=?,updated_at=?,edit_version=edit_version+1 WHERE ${base} AND state='draft' AND content_json=? AND previous_id IS (${liveTip}) AND (${g.sql}) RETURNING id`).bind(at,at,id,c,diet,u.userId,v,draft.contentJson,c,diet,...g.args).first();
   }else if(p.action==='discard'){
    if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
    row=await db.prepare(`UPDATE personal_nutrition_plans SET state='discarded',updated_at=?,edit_version=edit_version+1 WHERE ${base} AND state='draft' AND (${g.sql}) RETURNING id`).bind(at,id,c,diet,u.userId,v,...g.args).first();
   }else if(p.action==='withdraw'){
    if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
    row=await db.prepare(`UPDATE personal_nutrition_plans SET state='withdrawn',withdrawn_at=?,updated_at=?,edit_version=edit_version+1 WHERE ${base} AND state='published' AND id=(${liveTip}) AND (${g.sql}) RETURNING id`).bind(at,at,id,c,diet,u.userId,v,c,diet,...g.args).first();
   }else throw new TrainingError('פעולה לא מוכרת.');
  }
  if(!row)throw conflict();return list(u,c);
 }};
}
