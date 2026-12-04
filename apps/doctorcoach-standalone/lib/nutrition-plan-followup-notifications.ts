import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {configuredDietitian} from './nutrition-exchanges-store.ts';
import {CONSENT_REVISION} from './intake.ts';
import {todayIsrael} from './wellness.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import type {NotificationItem,NotificationKind} from './notification-center.ts';
export async function nutritionPlanFollowupNotifications(db:D1Database,u:StaffIdentity,config:CareConfig&{liorEmail?:string}={}):Promise<NotificationItem[]>{
 const diet=configuredDietitian(config);if(!diet)return [];
 const staff=u.email.toLowerCase()===diet,end=shiftCalendarDay(todayIsrael(),7);
 const role=staffRoleGuard(diet,'dietitian',config),credential=nutritionCredentialGuard(diet);
 // This is an in-app-only administrative queue. Each count is disjoint and
 // authorization, consent and deletion state are evaluated in the same SQL.
 const counts=await db.prepare(`WITH eligible AS (
  SELECT p.user_id FROM care_profiles p WHERE (${role.sql}) AND (${credential.sql})
  AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (p.user_id,?))
  AND COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=? AND consent_id='notifications' ORDER BY created_at DESC,rowid DESC LIMIT 1),0)=1
  AND ((?=1 AND p.user_id<>?) OR (?=0 AND p.user_id=?))
  AND EXISTS(SELECT 1 FROM care_connections c WHERE c.client_id=p.user_id AND c.staff_email=? AND c.scope='care' AND c.active=1 AND c.nutrition_access<>0)
  AND NOT EXISTS(SELECT 1 FROM json_each(?) required WHERE COALESCE((SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=p.user_id AND consent_id=required.value ORDER BY created_at DESC,rowid DESC LIMIT 1),0)=0)
 )
 SELECT (SELECT count(*) FROM nutrition_plan_followups f JOIN eligible e ON e.user_id=f.client_id WHERE ?=1 AND f.dietitian_email=? AND f.state='pending') AS pending,
 (SELECT count(*) FROM personal_nutrition_plans p JOIN eligible e ON e.user_id=p.client_id WHERE p.dietitian_email=? AND p.state='published' AND p.id=(SELECT x.id FROM personal_nutrition_plans x WHERE x.client_id=p.client_id AND x.state IN ('published','withdrawn') ORDER BY x.published_at DESC,x.rowid DESC LIMIT 1) AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=p.author_id) AND json_extract(p.content_json,'$.followupDay')<=?) AS due
 `).bind(...role.args,...credential.args,u.userId,CONSENT_REVISION,u.userId,staff?1:0,u.userId,staff?1:0,u.userId,diet,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION,staff?1:0,diet,diet,end).first<{pending:number;due:number}>();
 if(!counts)return [];
 const items:NotificationItem[]=[];
 const add=(kind:NotificationKind,n:number,text:string)=>{if(n>0)items.push({id:'nutrition-plan-followup:'+kind,kind,category:'team',section:staff?'dashboard':'nutrition',count:n,text});};
 add('nutrition-plan-pending',counts.pending,'משובי תוכנית ממתינים למענה');
 add('nutrition-plan-due',counts.due,'מועד מעקב תוכנית קרוב או עבר');
 return items;
}
