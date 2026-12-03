import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,textField,integerField,validId} from './care.ts';
import {knowledgeTopics,type KnowledgeBundle,type KnowledgeDraft,type KnowledgeMaterial,type KnowledgeRole} from './nutrition-knowledge.ts';
type Config=CareConfig&{liorEmail?:string};
const emails=(v?:string)=>[...new Set((v??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
const deny=()=>new TrainingError('אין הרשאה למרכז הידע המקצועי.',403);
const notDeleted=(id:string)=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
const columns='k.id,k.title,k.topic,k.body,k.sources,k.published_at AS publishedAt,k.author_role AS authorRole,k.reviewer_role AS reviewerRole,k.reviewed_at AS reviewedAt';
export function nutritionKnowledgeStore(db:D1Database,config:Config={}){
 const owner=emails(config.ownerProgramEmails),diet=emails(config.liorEmail);
 const team=owner.length===1&&diet.length===1&&owner[0]!==diet[0]?{physician:owner[0],dietitian:diet[0]}:null;
 const role=(u:StaffIdentity):KnowledgeRole|null=>team&&u.email.toLowerCase()===team.physician?'physician':team&&u.email.toLowerCase()===team.dietitian?'dietitian':null;
 const pair=()=>team?{sql:'k.physician_email=? AND k.dietitian_email=?',args:[team.physician,team.dietitian]}:{sql:'0=1',args:[] as string[]};
 const teamGuard=()=>team?combineCareGuards(staffRoleGuard(team.physician,'clinician',config),staffRoleGuard(team.dietitian,'dietitian',config),nutritionCredentialGuard(team.dietitian)):{sql:'0=1',args:[] as string[]};
 const eligible=(u:StaffIdentity)=>combineCareGuards(teamGuard(),notDeleted(u.userId));
 const patientGuard=(u:StaffIdentity)=>team?combineCareGuards(eligible(u),healthConsentGuard(u.userId),careConnectionGuard({clientId:u.userId,email:team.physician,role:'clinician',grant:'medical_access'},config),careConnectionGuard({clientId:u.userId,email:team.dietitian,role:'dietitian',grant:'nutrition_access'},config)):{sql:'0=1',args:[] as string[]};
 const signerGuard={sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (k.author_id,k.reviewer_id,k.publisher_id,k.withdrawer_id))',args:[] as string[]};
 async function allowed(g:{sql:string;args:(string|number)[]}){return !!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;}
 async function list(u:StaffIdentity):Promise<KnowledgeBundle>{
  const r=role(u),g=r?eligible(u):patientGuard(u),p=pair();
  if(!await allowed(g))return {viewer:'unavailable',materials:[],drafts:[]};
  if(r){
   const rows=await db.prepare(`SELECT ${columns},k.state,k.version,k.previous_id AS previousId,k.updated_at AS updatedAt,k.publisher_role AS publisherRole,k.withdrawer_role AS withdrawerRole,k.withdrawn_at AS withdrawnAt,EXISTS(SELECT 1 FROM nutrition_knowledge n WHERE n.previous_id=k.id) AS revised FROM nutrition_knowledge k WHERE (${p.sql}) AND (${g.sql}) AND (${signerGuard.sql}) ORDER BY k.updated_at DESC,k.id`).bind(...p.args,...g.args).all<KnowledgeDraft>();
   return {viewer:r,materials:[],drafts:rows.results.map(x=>({...x,revised:!!x.revised}))};
  }
  const rows=await db.prepare(`SELECT ${columns} FROM nutrition_knowledge k WHERE k.state='published' AND (${p.sql}) AND (${g.sql}) AND (${signerGuard.sql}) ORDER BY k.published_at DESC,k.id`).bind(...p.args,...g.args).all<KnowledgeMaterial>();
  return {viewer:'patient',materials:rows.results,drafts:[]};
 }
 return {list,async change(u:StaffIdentity,input:unknown){
  const r=role(u),g=eligible(u),p=pair();
  if(!r||!team||!await allowed(g))throw deny();
  const x=inputRecord(input),id=validId(x.id),at=new Date().toISOString();
  if(x.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
  const content=()=>{
   if(!knowledgeTopics.some(t=>t===x.topic))throw new TrainingError('יש לבחור נושא תקין.');
   return [textField(x.title,'כותרת',160,2),String(x.topic),textField(x.body,'תוכן הדרכה כללי',8000,2),textField(x.sources,'מקורות ואסמכתאות',1500,2)];
  };
  let result:{id:string}|null;
  if(x.action==='create'){
   result=await db.prepare(`INSERT INTO nutrition_knowledge(id,physician_email,dietitian_email,author_id,author_role,title,topic,body,sources,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${g.sql} ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,team.physician,team.dietitian,u.userId,r,...content(),at,at,...g.args).first<{id:string}>();
  }else if(x.action==='revise'){
   const previous=validId(x.previousId),version=integerField(x.version,'גרסה',1,1000000);
   result=await db.prepare(`INSERT INTO nutrition_knowledge(id,previous_id,physician_email,dietitian_email,author_id,author_role,title,topic,body,sources,created_at,updated_at)
    SELECT ?,k.id,k.physician_email,k.dietitian_email,?,?,k.title,k.topic,k.body,k.sources,?,? FROM nutrition_knowledge k
    WHERE k.id=? AND k.version=? AND k.state='withdrawn' AND (${p.sql}) AND (${g.sql}) AND (${signerGuard.sql}) ON CONFLICT DO NOTHING RETURNING id`).bind(id,u.userId,r,at,at,previous,version,...p.args,...g.args).first<{id:string}>();
  }else{
   const version=integerField(x.version,'גרסה',1,1000000);
   let set:string,values:(string|number)[],where:string,valuesWhere:(string|number)[];
   if(x.action==='edit'){set="title=?,topic=?,body=?,sources=?,state='draft',reviewer_id=NULL,reviewer_role=NULL,reviewed_at=NULL";values=content();where="k.state IN ('draft','approved') AND k.author_id=? AND k.author_role=?";valuesWhere=[u.userId,r];}
   else if(x.action==='approve'){set="state='approved',reviewer_id=?,reviewer_role=?,reviewed_at=?";values=[u.userId,r,at];where="k.state='draft' AND k.author_id<>? AND k.author_role<>?";valuesWhere=[u.userId,r];}
   else if(x.action==='return'){set="state='draft',reviewer_id=NULL,reviewer_role=NULL,reviewed_at=NULL";values=[];where="k.state='approved' AND k.reviewer_id=? AND k.reviewer_role=?";valuesWhere=[u.userId,r];}
   else if(x.action==='publish'){set="state='published',published_at=?,publisher_id=?,publisher_role=?";values=[at,u.userId,r];where="k.state='approved' AND ((k.author_id=? AND k.author_role=?) OR (k.reviewer_id=? AND k.reviewer_role=?))";valuesWhere=[u.userId,r,u.userId,r];}
   else if(x.action==='withdraw'){set="state='withdrawn',withdrawn_at=?,withdrawer_id=?,withdrawer_role=?";values=[at,u.userId,r];where="k.state='published'";valuesWhere=[];}
   else throw new TrainingError('פעולה לא תקינה.');
   result=await db.prepare(`UPDATE nutrition_knowledge AS k SET ${set},version=version+1,updated_at=? WHERE id=? AND version=? AND (${where}) AND (${p.sql}) AND (${g.sql}) AND (${signerGuard.sql}) RETURNING id`).bind(...values,at,id,version,...valuesWhere,...p.args,...g.args).first<{id:string}>();
  }
  if(!result)throw new TrainingError('התוכן, הגרסה או ההרשאה השתנו. רעננו לפני פעולה נוספת.',409);
  return list(u);
 }};
}
