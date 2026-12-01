import {careStore,type CareConfig} from './care-store.ts';
import {staffRoleGuard,combineCareGuards} from './care-write-guard.ts';
import {privateDocumentStore} from './private-document-store.ts';
import {inputRecord,integerField,textField,validId} from './care.ts';
import {TrainingError} from './training.ts';
import {CONSENT_REVISION} from './intake.ts';
import type {StaffIdentity} from './staff.ts';
import {reviewColumns,latestReviewJoin,reviewDto,type ReviewColumns,type DocumentReviewQueue} from './document-review-types.ts';
type QueueRow=ReviewColumns&{id:string;clientId:string;clientName:string;filename:string;category:string;createdAt:string};
export function documentReviewStore(db:D1Database,config:CareConfig={}){
 const care=careStore(db,config),docs=privateDocumentStore(db,config);
 async function clinician(user:StaffIdentity){const staff=await care.requireStaff(user);if(staff.role!=='clinician')throw new TrainingError('עיון רפואי זמין לרופא מורשה בלבד.',403);await docs.requireGuard(staffRoleGuard(staff.email,'clinician',config));return staff;}
 return {
  async queue(user:StaffIdentity):Promise<DocumentReviewQueue>{
   const staff=await clinician(user),role=staffRoleGuard(staff.email,'clinician',config);
   const people=(await db.prepare(`SELECT DISTINCT c.client_id AS id FROM care_connections c WHERE c.staff_email=? AND c.active=1 AND c.scope='care' AND c.medical_access<>0 AND c.client_id<>? AND (${role.sql})`).bind(staff.email,user.userId,...role.args).all<{id:string}>()).results;
   const allowed:string[]=[];
   for(const p of people){const guard=await docs.permission(user,p.id,'medical');const ok=await db.prepare(`SELECT CASE WHEN ${guard.sql} THEN 1 ELSE 0 END allowed`).bind(...guard.args).first<{allowed:number}>();if(ok?.allowed)allowed.push(p.id);}
   const rows=(await db.prepare(`SELECT d.id,d.client_id AS clientId,COALESCE(p.name,'') AS clientName,d.filename,d.category,d.created_at AS createdAt,${reviewColumns} FROM private_documents d LEFT JOIN care_profiles p ON p.user_id=d.client_id ${latestReviewJoin} WHERE d.client_id IN (SELECT value FROM json_each(?)) AND d.purpose='medical' AND d.status='ready' AND COALESCE(r.state,'pending')<>'reviewed' ORDER BY d.created_at,d.id LIMIT 101`).bind(JSON.stringify(allowed)).all<QueueRow>()).results;
   // Revalidate all captured grants, consent and ready document ownership in one final snapshot.
   const current=await db.prepare(`WITH captured AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.clientId') clientId FROM json_each(?))
     SELECT CASE WHEN (${role.sql}) AND NOT EXISTS (
       SELECT 1 FROM captured x WHERE NOT EXISTS(SELECT 1 FROM private_documents d JOIN care_connections c ON c.client_id=d.client_id WHERE d.id=x.id AND d.client_id=x.clientId AND d.purpose='medical' AND d.status='ready' AND c.staff_email=? AND c.active=1 AND c.scope='care' AND c.medical_access<>0)
       OR EXISTS(SELECT 1 FROM json_each(?) consent WHERE NOT COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=x.clientId AND consent_id=consent.value ORDER BY created_at DESC,rowid DESC LIMIT 1),0))
     ) THEN 1 ELSE 0 END allowed`).bind(JSON.stringify(rows.map(({id,clientId})=>({id,clientId}))),...role.args,staff.email,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION).first<{allowed:number}>();
   if(!current?.allowed)throw new TrainingError('הרשאות העיון או רשימת המסמכים השתנו. רעננו לפני צפייה.',403);
   const items=rows.slice(0,100).map(({id,clientId,clientName,filename,category,createdAt,...r})=>({id,clientId,clientName,filename,category,createdAt,review:reviewDto(r)}));
   return {items,limited:rows.length>100};
  },
  async update(user:StaffIdentity,payload:unknown){
   const staff=await clinician(user),p=inputRecord(payload),id=validId(p.id),version=integerField(p.version,'גרסה',0,1000000),state=p.state;
   if(state!=='in_review'&&state!=='reviewed')throw new TrainingError('בחרו מצב עיון תקין.');
   if(state==='reviewed'&&p.confirmed!==true)throw new TrainingError('יש לאשר שהמסמך עוין בפועל.');
   const note=textField(p.note??'','התייחסות רפואית',4000);
   if(note&&p.share!==true)throw new TrainingError('יש לאשר במפורש שיתוף ההתייחסות עם המטופל.');
   const row=await docs.get(id);if(!row||row.purpose!=='medical'||row.status!=='ready')throw new TrainingError('המסמך אינו זמין.',404);
   if(row.client_id===user.userId)throw new TrainingError('אין אפשרות לסמן עיון רפואי במסמך האישי שלך.',403);
   const guard=combineCareGuards(await docs.permission(user,row.client_id,'medical','',true),staffRoleGuard(staff.email,'clinician',config),{sql:"EXISTS(SELECT 1 FROM private_documents WHERE id=? AND client_id=? AND purpose='medical' AND status='ready' AND object_key=?)",args:[id,row.client_id,row.object_key]});
   await docs.requireGuard(guard);
   const old=await db.prepare('SELECT version,state,shared_note FROM document_review_events WHERE document_id=? ORDER BY version DESC LIMIT 1').bind(id).first<{version:number;state:string;shared_note:string}>();
   if((old?.version??0)!==version)throw new TrainingError('המסמך עודכן. רעננו לפני שמירה.',409);
   if(old?.state===state&&!note)throw new TrainingError('לא נבחר שינוי לעדכון.');
   const receipt=crypto.randomUUID(),at=new Date().toISOString(),sharedNote=note||old?.shared_note||'';
   const mutation=db.prepare(`INSERT INTO document_review_events(id,document_id,version,state,reviewer_id,reviewer_name,shared_note,created_at) SELECT ?,?,?,?,?,?,?,? WHERE (${guard.sql}) AND COALESCE((SELECT MAX(version) FROM document_review_events WHERE document_id=?),0)=? ON CONFLICT DO NOTHING`).bind(receipt,id,version+1,state,user.userId,staff.name,sharedNote,at,...guard.args,id,version);
   const audit=db.prepare("INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM document_review_events WHERE id=?)").bind(receipt,user.userId,row.client_id,'documents.clinical_review.'+state,at,receipt);
   await db.batch([mutation,audit]);
   const saved=await db.prepare('SELECT id FROM document_review_events WHERE id=?').bind(receipt).first();
   if(!saved){await docs.requireGuard(guard);throw new TrainingError('המסמך עודכן. רעננו לפני שמירה.',409);}
   await docs.requireGuard(guard);
   return {ok:true};
  },
 };
}
