import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {configuredDietitian} from './nutrition-exchanges-store.ts';
import {CONSENT_REVISION} from './intake.ts';
import {todayIsrael} from './wellness.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import type {NotificationItem,NotificationKind} from './notification-center.ts';
export async function nutritionExchangeNotifications(db:D1Database,u:StaffIdentity,config:CareConfig&{liorEmail?:string}={}):Promise<NotificationItem[]>{
 const diet=configuredDietitian(config);if(!diet)return [];
 const staff=u.email.toLowerCase()===diet,viewer=staff?'dietitian':'patient',end=shiftCalendarDay(todayIsrael(),7);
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
 ), scoped AS (
  SELECT x.author_role,x.author_id,x.state,x.due_day FROM nutrition_exchanges x JOIN eligible e ON e.user_id=x.client_id WHERE x.dietitian_email=? AND x.state IN ('open','answered')
 )
 SELECT
  COALESCE(SUM(CASE WHEN state='open' AND author_role<>? AND (?=1 OR due_day IS NULL OR due_day>?) THEN 1 ELSE 0 END),0) AS incoming,
  COALESCE(SUM(CASE WHEN state='answered' AND author_role=? AND author_id=? THEN 1 ELSE 0 END),0) AS replies,
  COALESCE(SUM(CASE WHEN ?=0 AND state='open' AND author_role='dietitian' AND due_day<=? THEN 1 ELSE 0 END),0) AS due
 FROM scoped`).bind(...role.args,...credential.args,u.userId,CONSENT_REVISION,u.userId,staff?1:0,u.userId,staff?1:0,u.userId,diet,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION,diet,viewer,staff?1:0,end,viewer,u.userId,staff?1:0,end).first<{incoming:number;replies:number;due:number}>();
 if(!counts)return [];
 const items:NotificationItem[]=[];
 const add=(kind:NotificationKind,n:number,text:string)=>{if(n>0)items.push({id:'nutrition-communication:'+kind,kind,category:'team',section:staff?'dashboard':'nutrition',count:n,text});};
 add('nutrition-incoming',counts.incoming,staff?'פניות פרטיות בתזונה ממתינות למענה':'בקשות דיווח פרטיות ממתינות למענה');
 add('nutrition-reply',counts.replies,'מענה לפנייה תזונתית ממתין לעיונך');
 add('nutrition-due',counts.due,'בקשות דיווח עם תאריך מעקב קרוב או שעבר');
 return items;
}
