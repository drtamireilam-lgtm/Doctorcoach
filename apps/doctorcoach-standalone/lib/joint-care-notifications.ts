import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {CONSENT_REVISION} from './intake.ts';
import {todayIsrael} from './wellness.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import type {NotificationItem,NotificationKind} from './notification-center.ts';
type Config=CareConfig&{liorEmail?:string};
const emails=(value?:string)=>[...new Set((value??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
// Live, in-app-only counts. No clinical text, patient names, identifiers or external delivery.
export async function jointCareNotifications(db:D1Database,user:StaffIdentity,config:Config={}):Promise<NotificationItem[]>{
 const owners=emails(config.ownerProgramEmails),diets=emails(config.liorEmail);
 if(owners.length!==1||diets.length!==1||owners[0]===diets[0])return [];
 const physician=owners[0],dietitian=diets[0],email=user.email.toLowerCase(),viewer=email===physician?'physician':email===dietitian?'dietitian':'patient';
 const staff=viewer!=='patient',today=todayIsrael(),endDay=shiftCalendarDay(today,7);
 const p=staffRoleGuard(physician,'clinician',config),d=staffRoleGuard(dietitian,'dietitian',config),c=nutritionCredentialGuard(dietitian);
 const row=await db.prepare(`WITH eligible AS (
 SELECT x.user_id AS id FROM care_profiles x
 WHERE (${p.sql}) AND (${d.sql}) AND (${c.sql})
 AND COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=? AND consent_id='notifications' ORDER BY created_at DESC,rowid DESC LIMIT 1),0)=1
 AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (x.user_id,?))
 AND ((?=0 AND x.user_id=?) OR (?=1 AND x.user_id<>?))
 AND EXISTS(SELECT 1 FROM care_connections g WHERE g.client_id=x.user_id AND g.staff_email=? AND g.active=1 AND g.scope='care' AND g.medical_access<>0)
 AND EXISTS(SELECT 1 FROM care_connections g WHERE g.client_id=x.user_id AND g.staff_email=? AND g.active=1 AND g.scope='care' AND g.nutrition_access<>0)
 AND NOT EXISTS(SELECT 1 FROM json_each(?) required WHERE COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=x.user_id AND consent_id=required.value ORDER BY created_at DESC,rowid DESC LIMIT 1),0)=0)
 ), refs AS (
 SELECT COUNT(*) AS n FROM coordinated_care_referrals r JOIN eligible e ON e.id=r.client_id
 WHERE ((r.direction='physician-to-dietitian' AND r.sender_email=? AND r.recipient_email=?) OR (r.direction='dietitian-to-physician' AND r.sender_email=? AND r.recipient_email=?))
 AND ((?=0 AND r.state='awaiting-consent') OR (?=1 AND r.state='shared' AND r.recipient_email=?))
 ), plan AS (
 SELECT COALESCE(SUM(CASE WHEN ?=0 AND i.consent_state='pending' THEN 1 ELSE 0 END),0) AS approvals,
 COALESCE(SUM(CASE WHEN i.consent_state='shared' AND i.assignee=? AND i.progress<>'done' THEN 1 ELSE 0 END),0) AS assigned,
 COALESCE(SUM(CASE WHEN ?=1 AND i.consent_state='shared' AND i.progress='needs-review' AND i.assignee<>? THEN 1 ELSE 0 END),0) AS reviews,
 COALESCE(SUM(CASE WHEN i.consent_state='shared' AND i.assignee=? AND i.progress<>'done' AND i.due_day<=? THEN 1 ELSE 0 END),0) AS due
 FROM joint_care_items i JOIN eligible e ON e.id=i.client_id WHERE i.physician_email=? AND i.dietitian_email=?
 ), summaries AS (
 SELECT COALESCE(SUM(CASE WHEN ?=0 AND j.state='pending' THEN 1 ELSE 0 END),0) AS summaryConsent,
 COALESCE(SUM(CASE WHEN ?=1 AND j.state='shared' AND j.author_role<>? AND j.author_id<>? THEN 1 ELSE 0 END),0) AS summaryReview,
 COALESCE(SUM(CASE WHEN j.state='published' AND j.next_review_day<=? AND j.next_review_day>=? THEN 1 ELSE 0 END),0) AS summaryDue
 FROM joint_care_reviews j JOIN eligible e ON e.id=j.client_id WHERE j.physician_email=? AND j.dietitian_email=? AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (j.author_id,j.reviewer_id))
 )
 SELECT refs.n AS referrals,plan.*,summaries.* FROM refs CROSS JOIN plan CROSS JOIN summaries`)
 .bind(...p.args,...d.args,...c.args,CONSENT_REVISION,user.userId,user.userId,staff?1:0,user.userId,staff?1:0,user.userId,physician,dietitian,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION,
 physician,dietitian,dietitian,physician,staff?1:0,staff?1:0,email,staff?1:0,viewer,staff?1:0,viewer,viewer,endDay,physician,dietitian,staff?1:0,staff?1:0,viewer,user.userId,endDay,today,physician,dietitian)
 .first<{referrals:number;approvals:number;assigned:number;reviews:number;due:number;summaryConsent:number;summaryReview:number;summaryDue:number}>();
 if(!row)return [];
 const items:NotificationItem[]=[];
 const add=(kind:NotificationKind,count:number,text:string)=>{if(count>0)items.push({id:'joint-care:'+kind,category:'team',section:staff?'dashboard':'nutrition',kind,count,text});};
 add(staff?'joint-referral-incoming':'joint-referral-approval',row.referrals,staff?'הפניות משותפות ממתינות לטיפול':'הפניות ממתינות לאישור שלך');
 add('joint-plan-approval',row.approvals,'פריטי טיפול ממתינים לאישור שלך');
 add('joint-assigned',row.assigned,'יעדים ומשימות באחריותך ממתינים לעדכון');
 add('joint-review',row.reviews,'בקשות לעיון בפריטי טיפול משותפים');
 add('joint-due',row.due,'תאריכי יעד בתוכנית הטיפול הגיעו או קרובים');
 add('joint-summary-consent',row.summaryConsent,'סיכומים משותפים ממתינים להסכמתך');
 add('joint-summary-review',row.summaryReview,'סיכומים משותפים ממתינים לאישור מקצועי');
 add('joint-summary-due',row.summaryDue,'מועד מעקב מוסכם קרוב');
 return items;
}
