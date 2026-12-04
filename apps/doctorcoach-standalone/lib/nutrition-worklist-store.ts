import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {CONSENT_REVISION} from './intake.ts';
import {configuredDietitian} from './nutrition-exchanges-store.ts';
import {journalPredicate} from './nutrition-journal.ts';
import {todayIsrael} from './wellness.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import {TrainingError} from './training.ts';
import type {NutritionWorklist} from './nutrition-worklist.ts';

/** A read-only documentation queue. No clinical grading, meal data, measurements or medical notes. */
export async function nutritionWorklist(db:D1Database,user:StaffIdentity,config:CareConfig&{liorEmail?:string}={}):Promise<NutritionWorklist>{
 const configured=configuredDietitian(config),exact=configured!==null&&configured===user.email.toLowerCase();
 const today=todayIsrael(),from=shiftCalendarDay(today,-29);
 const role=staffRoleGuard(user.email,'dietitian',config),credential=nutritionCredentialGuard(user.email);
 // Evaluate role, verified qualification, active nutrition-specific relationship and
 // latest required consents together with the aggregates in a single DB snapshot.
 const result=await db.prepare(`WITH actor AS (
  SELECT CASE WHEN (${role.sql}) THEN 1 ELSE 0 END AS roleAllowed,
   CASE WHEN (${credential.sql}) THEN 1 ELSE 0 END AS verified
 ), eligible AS (
  SELECT DISTINCT p.user_id AS id,p.name
  FROM care_profiles p JOIN care_connections c ON c.client_id=p.user_id
  CROSS JOIN actor a
  WHERE a.roleAllowed=1 AND a.verified=1 AND c.staff_email=? AND c.scope='care' AND c.active=1 AND c.nutrition_access<>0
   AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (p.user_id,?))
   AND NOT EXISTS (SELECT 1 FROM json_each(?) required WHERE COALESCE((
     SELECT accepted<>0 AND revision=? FROM user_consents
     WHERE user_id=p.user_id AND consent_id=required.value ORDER BY created_at DESC,rowid DESC LIMIT 1
   ),0)=0)
 ), worklist AS (
  SELECT e.id,e.name,
   EXISTS(SELECT 1 FROM wellness_records w WHERE w.client_id=e.id AND w.kind='assessment') AS assessmentRecorded,
   EXISTS(SELECT 1 FROM wellness_records w WHERE w.client_id=e.id AND w.kind='plan') AS planRecorded,
   (SELECT COUNT(*) FROM wellness_records w WHERE w.client_id=e.id AND w.kind='weekly'
    AND NOT EXISTS(SELECT 1 FROM wellness_records reply WHERE reply.client_id=e.id AND reply.kind='weeklyReview' AND reply.slot=w.slot AND reply.updated_at>=w.updated_at)) AS pendingReviews,
   (SELECT MAX(day) FROM wellness_records w WHERE w.client_id=e.id AND w.kind='weekly') AS lastWeekly,
   (SELECT COUNT(*) FROM nutrition_exchanges x WHERE x.client_id=e.id AND x.dietitian_email=? AND x.state='open' AND x.author_role='patient') AS communicationPending,
   (SELECT COUNT(*) FROM nutrition_exchanges x WHERE x.client_id=e.id AND x.dietitian_email=? AND x.state='answered' AND x.author_role='dietitian' AND x.author_id=?) AS communicationReplies,
   (SELECT COUNT(*) FROM wellness_records w WHERE ?=1 AND w.client_id=e.id AND w.kind='daily' AND w.day BETWEEN ? AND ? AND ${journalPredicate('w')}
     AND NOT EXISTS(SELECT 1 FROM nutrition_journal_reviews j WHERE j.client_id=e.id AND j.dietitian_email=? AND j.record_id=w.id AND j.record_version=w.version)) AS journalPending,
   (SELECT MAX(w.day) FROM wellness_records w WHERE ?=1 AND w.client_id=e.id AND w.kind='daily' AND w.day BETWEEN ? AND ? AND ${journalPredicate('w')}) AS lastJournal,
   EXISTS(SELECT 1 FROM personal_nutrition_plans p WHERE ?=1 AND p.client_id=e.id AND p.dietitian_email=? AND p.state='draft') AS personalPlanDraft,
   COALESCE((SELECT p.state='published' AND p.id=(SELECT x.id FROM personal_nutrition_plans x WHERE x.client_id=e.id AND x.state IN ('published','withdrawn') ORDER BY x.published_at DESC,x.rowid DESC LIMIT 1) AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=p.author_id) FROM personal_nutrition_plans p WHERE ?=1 AND p.client_id=e.id AND p.dietitian_email=? AND p.state IN ('published','withdrawn') ORDER BY p.revision DESC LIMIT 1),0) AS personalPlanActive,
   (SELECT COUNT(*) FROM nutrition_plan_followups f WHERE ?=1 AND f.client_id=e.id AND f.dietitian_email=? AND f.state='pending') AS planFollowupPending,
   EXISTS(SELECT 1 FROM personal_nutrition_plans p WHERE ?=1 AND p.client_id=e.id AND p.dietitian_email=? AND p.state='published' AND p.id=(SELECT x.id FROM personal_nutrition_plans x WHERE x.client_id=e.id AND x.state IN ('published','withdrawn') ORDER BY x.published_at DESC,x.rowid DESC LIMIT 1) AND json_extract(p.content_json,'$.followupDay')<=? AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=p.author_id)) AS planFollowupDue
  FROM eligible e ORDER BY communicationPending+communicationReplies DESC,pendingReviews DESC,journalPending DESC,e.name,e.id LIMIT 101
 )
 SELECT a.roleAllowed,a.verified,w.* FROM actor a LEFT JOIN worklist w ON 1=1
 ORDER BY w.communicationPending+w.communicationReplies DESC,w.pendingReviews DESC,w.journalPending DESC,w.name,w.id`)
 .bind(...role.args,...credential.args,user.email.toLowerCase(),user.userId,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION,exact?configured!:'',exact?configured!:'',user.userId,exact?1:0,from,today,exact?configured!:'',exact?1:0,from,today,exact?1:0,exact?configured!:'',exact?1:0,exact?configured!:'',exact?1:0,exact?configured!:'',exact?1:0,exact?configured!:'',shiftCalendarDay(today,7))
 .all<{roleAllowed:number;verified:number;id:string|null;name:string|null;assessmentRecorded:number|null;planRecorded:number|null;pendingReviews:number|null;lastWeekly:string|null;communicationPending:number|null;communicationReplies:number|null;journalPending:number|null;lastJournal:string|null;personalPlanDraft:number|null;personalPlanActive:number|null;planFollowupPending:number|null;planFollowupDue:number|null}>();
 const first=result.results[0];if(!first?.roleAllowed)throw new TrainingError('לוח התזונה זמין לדיאטן פעיל בלבד.',403);
 if(!first.verified)return {state:'verification-required',clients:[],limited:false};
 const rows=result.results.filter(r=>r.id!==null);
 return {state:'ready',limited:rows.length>100,clients:rows.slice(0,100).map(r=>({id:r.id!,name:r.name??'',assessmentRecorded:!!r.assessmentRecorded,planRecorded:!!r.planRecorded||!!r.personalPlanActive,pendingReviews:r.pendingReviews??0,lastWeekly:r.lastWeekly,...(exact?{communicationPending:r.communicationPending??0,communicationReplies:r.communicationReplies??0,journalPending:r.journalPending??0,lastJournal:r.lastJournal,personalPlanDraft:!!r.personalPlanDraft,personalPlanActive:!!r.personalPlanActive,planFollowupPending:r.planFollowupPending??0,planFollowupDue:!!r.planFollowupDue}:{})}))};
}
