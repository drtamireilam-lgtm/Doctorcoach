import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {careConnectionGuard,combineCareGuards} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,textField,integerField,validId} from './care.ts';
import {referralCategories,type CareReferral,type ReferralBundle,type ReferralDirection,type ReferralState,type ReferralCategory} from './coordinated-care-referrals.ts';
type Config=CareConfig&{liorEmail?:string};
type Row={id:string;client_id:string;sender_id:string;sender_email:string;recipient_email:string;direction:ReferralDirection;category:ReferralCategory;summary:string;question:string;state:ReferralState;version:number;created_at:string;updated_at:string;consent_at:string|null};
const emails=(value?:string)=>[...new Set((value??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
function pair(config:Config){
 const owner=emails(config.ownerProgramEmails),lior=emails(config.liorEmail);
 return owner.length===1&&lior.length===1&&owner[0]!==lior[0]?{physician:owner[0],dietitian:lior[0]}:null;
}
const deny=()=>new TrainingError('אין הרשאה להפניה זו.',403);
const dto=(r:Row,viewer:CareReferral['viewer']):CareReferral=>({id:r.id,direction:r.direction,category:r.category,summary:r.summary,question:r.question,state:r.state,version:r.version,createdAt:r.created_at,updatedAt:r.updated_at,consentAt:r.consent_at,viewer});
export function coordinatedReferralStore(db:D1Database,config:Config={}){
 const team=pair(config);
 function guard(client:string){
  if(!team)return {sql:'0=1',args:[] as (string|number)[]};
  return combineCareGuards(healthConsentGuard(client),careConnectionGuard({clientId:client,email:team.physician,role:'clinician',grant:'medical_access'},config),careConnectionGuard({clientId:client,email:team.dietitian,role:'dietitian',grant:'nutrition_access'},config),nutritionCredentialGuard(team.dietitian));
 }
 function staffDirection(user:StaffIdentity){
  if(!team)return null;const email=user.email.toLowerCase();
  return email===team.physician?{direction:'physician-to-dietitian' as const,other:team.dietitian}:email===team.dietitian?{direction:'dietitian-to-physician' as const,other:team.physician}:null;
 }
 function exactPair(){return team?{sql:"((direction='physician-to-dietitian' AND sender_email=? AND recipient_email=?) OR (direction='dietitian-to-physician' AND sender_email=? AND recipient_email=?))",args:[team.physician,team.dietitian,team.dietitian,team.physician]}:{sql:'0=1',args:[] as string[]};}
 async function list(user:StaffIdentity,clientId:string):Promise<ReferralBundle>{
  const self=user.userId===clientId,email=user.email.toLowerCase(),direction=staffDirection(user);
  if(self){const rows=await db.prepare('SELECT * FROM coordinated_care_referrals WHERE client_id=? ORDER BY updated_at DESC,id LIMIT 100').bind(clientId).all<Row>();return {mode:'patient',canCreate:false,referrals:rows.results.map(r=>dto(r,'patient'))};}
  if(!direction){if(!team&&emails(config.ownerProgramEmails).includes(email))return {mode:'setup-pending',canCreate:false,referrals:[]};throw deny();}
  const g=guard(clientId),p=exactPair();
  const allowed=await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS allowed`).bind(...g.args).first<{allowed:number}>();
  if(!allowed?.allowed)return {mode:'staff',canCreate:false,referrals:[]};
  const rows=await db.prepare(`SELECT * FROM coordinated_care_referrals WHERE client_id=? AND (${p.sql}) AND (${g.sql}) AND ((sender_id=? AND sender_email=?) OR (recipient_email=? AND state IN ('shared','completed')) ) ORDER BY updated_at DESC,id LIMIT 100`).bind(clientId,...p.args,...g.args,user.userId,email,email).all<Row>();
  return {mode:'staff',canCreate:true,referrals:rows.results.map(r=>dto(r,r.sender_id===user.userId&&r.sender_email===email?'sender':'recipient'))};
 }
 return {list,async change(user:StaffIdentity,clientId:string,input:unknown){
  const x=inputRecord(input),id=validId(x.id),action=x.action,self=user.userId===clientId,email=user.email.toLowerCase(),direction=staffDirection(user),at=new Date().toISOString(),g=guard(clientId),p=exactPair();
  if(action==='create'){
   if(self||!direction||x.confirmed!==true)throw deny();
   const category=x.category??'general';if(typeof category!=='string'||!referralCategories.some(c=>c===category))throw new TrainingError('בחרו מסלול הפניה תקין.');
   const summary=textField(x.summary,'סיכום לשיתוף',3000,2),question=textField(x.question,'שאלת ההפניה',1000,2);
   const row=await db.prepare(`INSERT INTO coordinated_care_referrals(id,client_id,sender_id,sender_email,recipient_email,direction,category,summary,question,state,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,'awaiting-consent',?,? WHERE ${g.sql} ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,clientId,user.userId,email,direction.other,direction.direction,category,summary,question,at,at,...g.args).first<{id:string}>();
   if(!row)throw new TrainingError('ההרשאה השתנתה או ההפניה כבר קיימת.',409);
  }else{
   const version=integerField(x.version,'גרסה',1,1000000);
   if(x.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
   let state:ReferralState,where:string,args:(string|number)[]=[];
   if(self&&action==='share'){state='shared';where=`state='awaiting-consent' AND (${p.sql}) AND (${g.sql})`;args=[...p.args,...g.args];}
   else if(self&&action==='decline'){state='declined';where="state='awaiting-consent'";}
   else if(self&&action==='revoke'){state='revoked';where="state IN ('shared','completed')";}
   else if(!self&&direction&&action==='complete'){state='completed';where=`state='shared' AND recipient_email=? AND (${p.sql}) AND (${g.sql})`;args=[email,...p.args,...g.args];}
   else throw deny();
   const row=await db.prepare(`UPDATE coordinated_care_referrals SET state=?,version=version+1,updated_at=?,consent_at=CASE WHEN ?='shared' THEN ? ELSE consent_at END WHERE id=? AND client_id=? AND version=? AND (${where}) RETURNING id`).bind(state,at,state,at,id,clientId,version,...args).first<{id:string}>();
   if(!row)throw new TrainingError('ההפניה או ההרשאה השתנו. רעננו את המסך.',409);
  }
  return list(user,clientId);
 }};
}
