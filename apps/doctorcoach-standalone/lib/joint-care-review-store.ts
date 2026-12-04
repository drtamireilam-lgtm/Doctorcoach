import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,integerField,validId} from './care.ts';
import {todayIsrael} from './wellness.ts';
import {parseJointReview,type JointReview,type JointReviewBundle,type ReviewRole} from './joint-care-review.ts';
type Config=CareConfig&{liorEmail?:string};
const emails=(v?:string)=>[...new Set((v??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
const deny=()=>new TrainingError('אין הרשאה לסיכום המשותף.',403);
const conflict=()=>new TrainingError('הרשומה או ההרשאה השתנו. רעננו לפני פעולה נוספת.',409);
const notDeleted=(id:string)=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
const columns='id,author_role AS author,title,period_from AS periodFrom,period_to AS periodTo,meeting_day AS meetingDay,next_review_day AS nextReviewDay,summary,next_steps AS nextSteps,state,version,created_at AS createdAt,updated_at AS updatedAt,consent_at AS consentAt,reviewer_role AS reviewer,reviewed_at AS reviewedAt,closed_at AS closedAt';
export function jointCareReviewStore(db:D1Database,config:Config={}){
 const owners=emails(config.ownerProgramEmails),diets=emails(config.liorEmail),team=owners.length===1&&diets.length===1&&owners[0]!==diets[0]?{physician:owners[0],dietitian:diets[0]}:null;
 const role=(u:StaffIdentity,c:string):ReviewRole|null=>u.userId===c?'patient':team&&u.email.toLowerCase()===team.physician?'physician':team&&u.email.toLowerCase()===team.dietitian?'dietitian':null;
 const guard=(u:StaffIdentity,c:string)=>team?combineCareGuards(notDeleted(c),notDeleted(u.userId),healthConsentGuard(c),staffRoleGuard(team.physician,'clinician',config),staffRoleGuard(team.dietitian,'dietitian',config),nutritionCredentialGuard(team.dietitian),careConnectionGuard({clientId:c,email:team.physician,role:'clinician',grant:'medical_access'},config),careConnectionGuard({clientId:c,email:team.dietitian,role:'dietitian',grant:'nutrition_access'},config)):{sql:'0=1',args:[] as string[]};
 const pair=team?{sql:'physician_email=? AND dietitian_email=?',args:[team.physician,team.dietitian]}:{sql:'0=1',args:[] as string[]};
 const authorsLive="NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (joint_care_reviews.author_id,joint_care_reviews.reviewer_id))";
 async function allowed(g:{sql:string;args:(string|number)[]}){return !!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;}
 async function list(u:StaffIdentity,c:string,offset=0):Promise<JointReviewBundle>{
  integerField(offset,'עמוד',0,1000000);const viewer=role(u,c),g=guard(u,c),today=todayIsrael();
  if(!await allowed(notDeleted(u.userId)))throw deny();
  if(!viewer&&!( !team&&owners.includes(u.email.toLowerCase())))throw deny();
  const empty:JointReviewBundle={viewer:viewer??'setup-pending',available:false,items:[],limited:false,today,offset};
  const current=await allowed(g),self=viewer==='patient';if(!self&&!current)return empty;
  const gate=self?notDeleted(c):g;
  const rows=await db.prepare(`SELECT ${columns},CASE WHEN (${pair.sql}) AND (${authorsLive}) THEN 1 ELSE 0 END AS currentPair FROM joint_care_reviews WHERE client_id=? AND (${gate.sql}) ${self?'':`AND (${pair.sql}) AND (${authorsLive}) AND (state IN ('shared','published') OR (author_id=? AND author_role=? AND state IN ('pending','declined')))`} ORDER BY created_at DESC,id LIMIT 51 OFFSET ?`).bind(...pair.args,c,...gate.args,...(self?[]:[...pair.args,u.userId,viewer!]),offset).all<JointReview>();
  if(!await allowed(notDeleted(u.userId)))throw deny();const active=await allowed(g);if(!self&&!active)return empty;
  // Patient retains history even when the team or current sharing authorization changes.
  return {...empty,available:active,items:rows.results.slice(0,50).map(r=>({...r,currentPair:active&&!!r.currentPair})),limited:rows.results.length>50};
 }
 return {list,async change(u:StaffIdentity,c:string,payload:unknown){
  const viewer=role(u,c),p=inputRecord(payload),id=validId(p.id),at=new Date().toISOString(),g=guard(u,c);
  if(!viewer||!await allowed(notDeleted(u.userId)))throw deny();if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
  let row:unknown;
  if(p.action==='create'){
   if(viewer==='patient'||!team||!await allowed(g))throw deny();const v=parseJointReview(p,todayIsrael());
   row=await db.prepare(`INSERT INTO joint_care_reviews(id,client_id,author_id,author_role,physician_email,dietitian_email,title,period_from,period_to,meeting_day,next_review_day,summary,next_steps,state,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,? WHERE (${g.sql}) ON CONFLICT DO NOTHING RETURNING id`).bind(id,c,u.userId,viewer,team.physician,team.dietitian,v.title,v.periodFrom,v.periodTo,v.meetingDay,v.nextReviewDay,v.summary,v.nextSteps,at,at,...g.args).first();
  }else{
   const version=integerField(p.version,'גרסה',1,1000000);let set:string,values:(string|number)[],where:string,args:(string|number)[];
   if(viewer==='patient'&&p.action==='share'){
    set="state='shared',consent_at=?";values=[at];where=`state='pending' AND (${pair.sql}) AND (${g.sql}) AND (${authorsLive})`;args=[...pair.args,...g.args];
   }else if(viewer==='patient'&&(p.action==='decline'||p.action==='revoke')){
    set='state=?,closed_at=?';values=[p.action==='decline'?'declined':'revoked',at];where=p.action==='decline'?"state='pending'":"state IN ('shared','published')";args=[];
   }else if(viewer!=='patient'&&p.action==='publish'){
    set="state='published',reviewer_id=?,reviewer_role=?,reviewed_at=?";values=[u.userId,viewer,at];where=`state='shared' AND author_role<>? AND author_id<>? AND (${pair.sql}) AND (${g.sql}) AND (${authorsLive})`;args=[viewer,u.userId,...pair.args,...g.args];
   }else if(viewer!=='patient'&&p.action==='cancel'){
    set="state='cancelled',closed_at=?";values=[at];where=`state IN ('pending','shared','published') AND author_id=? AND author_role=? AND (${pair.sql}) AND (${g.sql}) AND (${authorsLive})`;args=[u.userId,viewer,...pair.args,...g.args];
   }else throw deny();
   row=await db.prepare(`UPDATE joint_care_reviews SET ${set},updated_at=?,version=version+1 WHERE id=? AND client_id=? AND version=? AND (${notDeleted(c).sql}) AND (${where}) RETURNING id`).bind(...values,at,id,c,version,c,...args).first();
  }
  if(!row)throw conflict();return list(u,c);
 }};
}
