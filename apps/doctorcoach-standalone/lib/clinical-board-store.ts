import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {CONSENT_REVISION} from './intake.ts';
import {TrainingError} from './training.ts';
import {todayIsrael} from './wellness.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import {boardFilters,type BoardFilter,type ClinicalBoard,type ClinicalBoardRow} from './clinical-board.ts';
type Config=CareConfig&{liorEmail?:string};
const emails=(value?:string)=>[...new Set((value??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
const deny=()=>new TrainingError('לוח הטיפול המשולב זמין לרופא ולדיאטן המוגדרים בלבד.',403);
// A bounded, read-only administrative queue. All authorization and counts are
// evaluated in the same SQL statement, and no underlying clinical text is returned.
export async function clinicalBoard(db:D1Database,user:StaffIdentity,config:Config={},options:{query?:string;filter?:string}={}):Promise<ClinicalBoard>{
 const owners=emails(config.ownerProgramEmails),diets=emails(config.liorEmail),email=user.email.toLowerCase(),today=todayIsrael();
 const team=owners.length===1&&diets.length===1&&owners[0]!==diets[0]?{physician:owners[0],dietitian:diets[0]}:null;
 const viewer=team&&email===team.dietitian?'dietitian':owners.length===1&&email===owners[0]?'physician':null;
 if(!viewer)throw deny();
 const empty=(state:ClinicalBoard['state']):ClinicalBoard=>({viewer,state,today,clients:[],limited:false});
 const actor=staffRoleGuard(email,viewer==='physician'?'clinician':'dietitian',config);
 if(!team){
  if(!(await db.prepare(`SELECT CASE WHEN ${actor.sql} THEN 1 ELSE 0 END allowed`).bind(...actor.args).first<{allowed:number}>())?.allowed)throw deny();
  return empty('setup-pending');
 }
 const q=(options.query??'').trim();
 if(q.length>100)throw new TrainingError('חיפוש ארוך מדי.');
 const filter=(options.filter??'all') as BoardFilter;
 if(!boardFilters.includes(filter))throw new TrainingError('סינון לא תקין.');
 const filters:Record<BoardFilter,string>={all:'1=1','my-work':'incomingReferrals+myOpenItems+summaryReviewPending>0',referrals:'openReferrals>0',tasks:'openGoals+openTasks>0',review:'reviewRequests>0',due:'overdue+dueSoon>0',consent:'awaitingPatientApproval+summaryConsentPending>0',appointments:'activeNutritionAppointments>0',pathways:'activePathways>0',summaries:'summaryReviewPending+summaryConsentPending>0'};
 const physician=staffRoleGuard(team.physician,'clinician',config),dietitian=staffRoleGuard(team.dietitian,'dietitian',config),credential=nutritionCredentialGuard(team.dietitian);
 const result=await db.prepare(`WITH authority AS (
  SELECT CASE WHEN (${actor.sql}) THEN 1 ELSE 0 END AS actorAllowed,
   CASE WHEN (${physician.sql}) AND (${dietitian.sql}) THEN 1 ELSE 0 END AS teamAllowed,
   CASE WHEN (${credential.sql}) THEN 1 ELSE 0 END AS verified
 ), eligible AS (
  SELECT p.user_id AS id,p.name FROM care_profiles p CROSS JOIN authority a
  WHERE a.actorAllowed=1 AND a.teamAllowed=1 AND a.verified=1 AND p.user_id<>?
   AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.user_id=p.user_id)
   AND EXISTS(SELECT 1 FROM care_connections c WHERE c.client_id=p.user_id AND c.staff_email=? AND c.scope='care' AND c.active=1 AND c.medical_access<>0)
   AND EXISTS(SELECT 1 FROM care_connections c WHERE c.client_id=p.user_id AND c.staff_email=? AND c.scope='care' AND c.active=1 AND c.nutrition_access<>0)
   AND NOT EXISTS(SELECT 1 FROM json_each(?) required WHERE COALESCE((
     SELECT accepted<>0 AND revision=? FROM user_consents WHERE user_id=p.user_id AND consent_id=required.value ORDER BY created_at DESC,rowid DESC LIMIT 1
   ),0)=0)
   AND instr(lower(p.name),lower(?))>0
 ), refs AS (
  SELECT r.client_id,
   SUM(CASE WHEN r.state='shared' THEN 1 ELSE 0 END) AS openReferrals,
   SUM(CASE WHEN r.state='shared' AND r.recipient_email=? THEN 1 ELSE 0 END) AS incomingReferrals,
   SUM(CASE WHEN r.state='awaiting-consent' AND r.sender_id=? AND r.sender_email=? THEN 1 ELSE 0 END) AS awaiting
  FROM coordinated_care_referrals r JOIN eligible e ON e.id=r.client_id
  WHERE ((r.direction='physician-to-dietitian' AND r.sender_email=? AND r.recipient_email=?) OR (r.direction='dietitian-to-physician' AND r.sender_email=? AND r.recipient_email=?))
   AND (r.state='shared' OR (r.state='awaiting-consent' AND r.sender_id=? AND r.sender_email=?))
  GROUP BY r.client_id
 ), plan AS (
  SELECT i.client_id,
   SUM(CASE WHEN i.consent_state='shared' AND i.kind='goal' AND i.progress<>'done' THEN 1 ELSE 0 END) AS openGoals,
   SUM(CASE WHEN i.consent_state='shared' AND i.kind='task' AND i.progress<>'done' THEN 1 ELSE 0 END) AS openTasks,
   SUM(CASE WHEN i.consent_state='shared' AND i.assignee=? AND i.progress<>'done' THEN 1 ELSE 0 END) AS myOpenItems,
   SUM(CASE WHEN i.consent_state='shared' AND i.progress='needs-review' THEN 1 ELSE 0 END) AS reviewRequests,
   SUM(CASE WHEN i.consent_state='shared' AND i.progress<>'done' AND i.due_day>=? AND i.due_day<=? THEN 1 ELSE 0 END) AS dueSoon,
   SUM(CASE WHEN i.consent_state='shared' AND i.progress<>'done' AND i.due_day<? THEN 1 ELSE 0 END) AS overdue,
   MIN(CASE WHEN i.consent_state='shared' AND i.progress<>'done' THEN i.due_day END) AS nextDueDay,
   SUM(CASE WHEN i.consent_state='pending' AND i.author_id=? AND i.author_role=? THEN 1 ELSE 0 END) AS awaiting
  FROM joint_care_items i JOIN eligible e ON e.id=i.client_id
  WHERE i.physician_email=? AND i.dietitian_email=? AND (i.consent_state='shared' OR (i.consent_state='pending' AND i.author_id=? AND i.author_role=?))
  GROUP BY i.client_id
 ), appts AS (
  SELECT a.client_id,COUNT(*) AS activeNutritionAppointments,MIN(CASE WHEN a.state='scheduled' AND julianday(a.starts_at)>=julianday(?) THEN a.starts_at END) AS nextNutritionAt
  FROM care_appointments a JOIN eligible e ON e.id=a.client_id WHERE a.provider='lior' AND a.state IN ('requested','scheduled','cancel_requested','followup') GROUP BY a.client_id
 ), paths AS (
  SELECT p.client_id,COUNT(*) AS activePathways FROM condition_pathways p JOIN eligible e ON e.id=p.client_id
  WHERE p.physician_email=? AND p.dietitian_email=? AND p.consent_state='shared' GROUP BY p.client_id
 ), summaries AS (
  SELECT j.client_id,SUM(CASE WHEN j.state='shared' AND j.author_role<>? AND j.author_id<>? THEN 1 ELSE 0 END) AS incoming,
   SUM(CASE WHEN j.state='pending' AND j.author_role=? AND j.author_id=? THEN 1 ELSE 0 END) AS awaiting
  FROM joint_care_reviews j JOIN eligible e ON e.id=j.client_id
  WHERE j.physician_email=? AND j.dietitian_email=? AND j.state IN ('shared','pending') AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id IN (j.author_id,j.reviewer_id))
  GROUP BY j.client_id
 ), combined AS (
  SELECT e.id,e.name,COALESCE(r.openReferrals,0) AS openReferrals,COALESCE(r.incomingReferrals,0) AS incomingReferrals,
   COALESCE(p.openGoals,0) AS openGoals,COALESCE(p.openTasks,0) AS openTasks,COALESCE(p.myOpenItems,0) AS myOpenItems,
   COALESCE(p.reviewRequests,0) AS reviewRequests,COALESCE(p.dueSoon,0) AS dueSoon,COALESCE(p.overdue,0) AS overdue,p.nextDueDay,
   COALESCE(r.awaiting,0)+COALESCE(p.awaiting,0) AS awaitingPatientApproval,
   COALESCE(a.activeNutritionAppointments,0) AS activeNutritionAppointments,a.nextNutritionAt,COALESCE(c.activePathways,0) AS activePathways,COALESCE(j.incoming,0) AS summaryReviewPending,COALESCE(j.awaiting,0) AS summaryConsentPending
  FROM eligible e LEFT JOIN refs r ON r.client_id=e.id LEFT JOIN plan p ON p.client_id=e.id LEFT JOIN appts a ON a.client_id=e.id LEFT JOIN paths c ON c.client_id=e.id LEFT JOIN summaries j ON j.client_id=e.id
 ), worklist AS (
  SELECT * FROM combined WHERE ${filters[filter]} ORDER BY nextDueDay IS NULL,nextDueDay,name,id LIMIT 101
 )
 SELECT a.actorAllowed,a.teamAllowed,a.verified,w.* FROM authority a LEFT JOIN worklist w ON 1=1
 ORDER BY w.nextDueDay IS NULL,w.nextDueDay,w.name,w.id`)
 .bind(...actor.args,...physician.args,...dietitian.args,...credential.args,user.userId,team.physician,team.dietitian,JSON.stringify(['terms','privacy','health','team']),CONSENT_REVISION,q,
  email,user.userId,email,team.physician,team.dietitian,team.dietitian,team.physician,user.userId,email,
  viewer,today,shiftCalendarDay(today,7),today,user.userId,viewer,team.physician,team.dietitian,user.userId,viewer,new Date().toISOString(),team.physician,team.dietitian,viewer,user.userId,viewer,user.userId,team.physician,team.dietitian)
 .all<ClinicalBoardRow&{actorAllowed:number;teamAllowed:number;verified:number}>();
 const first=result.results[0];
 if(!first?.actorAllowed)throw deny();
 if(!first.teamAllowed)return empty('team-unavailable');
 if(!first.verified)return empty('verification-required');
 const rows=result.results.filter(r=>r.id!==null);
 const clients=rows.slice(0,100).map(({actorAllowed:_,teamAllowed:__,verified:___,...row})=>row);
 return {state:'ready',viewer,today,clients,limited:rows.length>100};
}
