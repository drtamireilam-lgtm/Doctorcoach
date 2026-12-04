import type {NotificationCategory} from './notification-preferences.ts';
export type NotificationItem={id:string;category:NotificationCategory;section:string;text:string;kind?:NotificationKind;at?:string;count?:number};
export type NotificationKind='joint-summary-consent'|'joint-summary-review'|'joint-summary-due'|'nutrition-plan-pending'|'nutrition-plan-due'|'nutrition-incoming'|'nutrition-reply'|'nutrition-due'|'joint-referral-incoming'|'joint-referral-approval'|'joint-plan-approval'|'joint-assigned'|'joint-review'|'joint-due'|'calendar-workout'|'consultation-tasks'|'care-followup'|'active-workout'|'record'|'weekly'|'goal'|'goal-pending'|'followup'|'rom'|'document'|'messages'|'appointment'|'appointment-cancelled'|'consultation-feedback'|'program'|'checkin';
const kinds:Record<string,NotificationKind>={'consultation-tasks':'consultation-tasks','care-followup':'care-followup',training:'active-workout',record:'record',weekly:'weekly',goal:'goal','goal-pending':'goal-pending',followup:'followup',rom:'rom',document:'document',messages:'messages',appointments:'appointment','appointment-cancelled':'appointment-cancelled','consultation-feedback':'consultation-feedback',program:'program',checkin:'checkin'};
export const notificationKind=(item:NotificationItem):NotificationKind|undefined=>item.kind??(Object.hasOwn(kinds,item.id.split(':')[0])?kinds[item.id.split(':')[0]]:undefined);
export function notificationDismissible(id:string){
 return /^[-a-zA-Z0-9_:]{1,180}$/.test(id)&&!['messages','appointments','program','joint-care','nutrition-communication','nutrition-plan-followup'].includes(id.split(':')[0]);
}
export const notificationCenterCategories=['training','progress','team','appointments','rehab'] as const;
export type NotificationFilter='all'|NotificationCategory;
export function notificationGroups(items:readonly NotificationItem[]){
 const unique=[...new Map(items.map(item=>[item.id,item])).values()];
 return {all:unique.length,counts:Object.fromEntries(notificationCenterCategories.map(category=>[category,unique.filter(i=>i.category===category).length])) as Record<NotificationCategory,number>,items:unique};
}
export function notificationCopy(item:NotificationItem,language:'he'|'en'){
 const he=language==='he',t=(h:string,e:string)=>he?h:e;
 const count=item.count;
 switch(notificationKind(item)){
  case 'nutrition-plan-pending':return {title:t('משוב תוכנית למענה','Plan feedback awaiting reply'),description:t('משובי מטופלים ממתינים למענה.','Patient feedback awaits a reply.'),action:t('למעקב התוכנית','Open plan follow-up')};
  case 'nutrition-plan-due':return {title:t('מועד מעקב תזונתי','Nutrition follow-up date'),description:t('מועד המעקב קרוב או עבר.','The follow-up date is near or past.'),action:t('למעקב התוכנית','Open plan follow-up')};
  case 'nutrition-incoming':return {title:t('פניות תזונה למענה','Nutrition exchanges awaiting reply'),description:t(`${count??0} פניות פרטיות ממתינות למענה.`,`${count??0} private exchanges await a reply.`),action:t('לתקשורת התזונתית','Open nutrition communication')};
  case 'nutrition-reply':return {title:t('מענה בתקשורת תזונתית','Nutrition reply available'),description:t(`${count??0} תשובות ממתינות לעיון שלך.`,`${count??0} replies are ready for your review.`),action:t('למענה','Review replies')};
  case 'nutrition-due':return {title:t('תזכורת לדיווח מתוכנן','Planned check-in reminder'),description:t(`${count??0} בקשות דיווח עם תאריך יעד שעבר או עד שבעה ימים מהיום.`,`${count??0} check-in requests have a past due date or a date within seven days.`),action:t('לדיווח','Open check-ins')};
  case 'joint-referral-approval':return {title:t('הפניות לעיונך','Referrals for your review'),description:t(`${count??0} הפניות ממתינות לאישור שיתוף שלך.`,`${count??0} referrals await your sharing approval.`),action:t('להפניות שלי','My referrals')};
  case 'joint-referral-incoming':return {title:t('הפניות לטיפולך','Incoming referrals'),description:t(`${count??0} הפניות משותפות ממתינות לטיפולך.`,`${count??0} shared referrals await your attention.`),action:t('ללוח הבקרה','Open clinical board')};
  case 'joint-plan-approval':return {title:t('תוכנית טיפול לעיונך','Care plan for your review'),description:t(`${count??0} פריטי טיפול ממתינים לאישור שיתוף.`,`${count??0} care plan items await sharing approval.`),action:t('לתוכנית הטיפול','Care plan')};
  case 'joint-assigned':return {title:t('פריטי טיפול באחריותך','Assigned care items'),description:t(`${count??0} יעדים או משימות ממתינים לעדכון.`,`${count??0} goals or tasks await an update.`),action:t('למעקב הטיפולי','Care follow-up')};
  case 'joint-review':return {title:t('בקשות לעיון','Review requests'),description:t(`${count??0} בקשות לעיון בפריטי טיפול משותפים.`,`${count??0} shared care items have a review request.`),action:t('ללוח הבקרה','Open clinical board')};
  case 'joint-summary-consent':return {title:t('סיכום משותף ממתין להסכמה','Joint summary awaiting consent'),description:t('סיכומים ממתינים להסכמת השיתוף שלך.','Summaries await your sharing consent.'),action:t('לסיכומים','Open summaries')};
  case 'joint-summary-review':return {title:t('סיכום משותף לעיון','Joint summary awaiting review'),description:t('סיכומים ממתינים לאישור מקצועי.','Summaries await professional approval.'),action:t('ללוח הקליני','Open clinical board')};
  case 'joint-summary-due':return {title:t('מעקב משותף מתוכנן','Planned joint review'),description:t('מועד המעקב המתוכנן קרוב.','A planned review date is approaching.'),action:t('לסיכומים','Open summaries')};
  case 'joint-due':return {title:t('תזכורת למעקב מתוכנן','Planned follow-up reminder'),description:t(`${count??0} פריטים באחריותך עם תאריך יעד שעבר או עד שבעה ימים מהיום.`,`${count??0} assigned items have a past due date or a due date within seven days.`),action:t('למעקב הטיפולי','Care follow-up')};
  case 'consultation-tasks':return {title:t('תזכורת אישית','Personal reminder'),description:t('משימות ממתינות לעדכון בתיק האישי.','Tasks are waiting for an update in your personal file.'),action:t('למשימות שלי','My tasks')};
  case 'care-followup':return {title:t('משימות תיאום מעקב','Follow-up coordination'),description:count?t(`${count} משימות תיאום ממתינות לך.`,`${count} coordination tasks are waiting.`):t('משימת תיאום מעקב ממתינה.','A coordination task is waiting.'),action:t('למשימות הצוות','Open team tasks')};
  case 'calendar-workout':return {title:t('אימון מתוכנן היום','Workout planned today'),description:t('האימון מופיע ביומן האימונים שלך.','Your training calendar has a workout scheduled today.'),action:t('לתוכנית שלי','My plan')};
  case 'active-workout':return {title:t('אימון ממתין להמשך','Workout in progress'),description:t('יש אימון פתוח. המשיכו מהמקום שבו עצרתם.','You have an open workout. Continue where you left off.'),action:t('המשך אימון','Resume workout')};
  case 'record':return {title:t('שיאים חדשים באימון','New workout bests'),description:count&&count>0?t(`${count} שיאים חדשים לפי ההיסטוריה הזמינה.`,`${count} new bests in your available history.`):t('שיא חדש תועד בהיסטוריה הזמינה.','A new best was recorded in your available history.'),action:t('לצפייה באימון','View workout')};
  case 'weekly':return {title:t('סיכום התקדמות שבועי','Weekly progress summary'),description:t('הסיכום של השבוע הקודם זמין לצפייה.','Your previous week’s summary is available.'),action:t('הצגת הסיכום','View summary')};
  case 'goal':return {title:t('יעד האימונים הושג','Workout goal reached'),description:t('הגעתם למספר האימונים שתכננתם לשבוע זה.','You reached the number of workouts planned this week.'),action:t('להתקדמות שלי','My progress')};
  case 'goal-pending':return {title:t('יעד האימונים השבועי','Weekly workout goal'),description:t('מספר האימונים שתכננתם לשבוע טרם הושלם.','Your planned number of workouts for this week is not yet complete.'),action:t('בדיקת התכנון','Review progress')};
  case 'followup':return {title:t('דיווח היום שאחרי','Next-day check-in'),description:t('אפשר לעדכן את התחושה אחרי האימון.','A post-workout check-in is available.'),action:t('פתיחת האימון','Open workout')};
  case 'rom':return {title:t('עדכון מעקב שיקום','Rehabilitation check-in'),description:t('אם הונחיתם למדוד טווח תנועה, אפשר לעדכן את המעקב.','If you were advised to measure range of motion, you can update your tracking.'),action:t('למעקב שיקום','Rehabilitation tracking')};
  case 'document':return {title:t('מסמך חדש בתיק','New document'),description:t('מסמך חדש זמין בתיק האישי.','A new document is available in your personal file.'),action:t('לתיק שלי','My file')};
  case 'messages':return {title:t('הודעות חדשות מהצוות','New team messages'),description:count&&count>0?t(`${count} הודעות חדשות ממתינות לך.`,`${count} new messages are waiting.`):t('יש הודעות חדשות לצפייה.','New messages are available.'),action:t('להודעות מהצוות','Team messages')};
  case 'appointment':return {title:t('מפגש קרוב','Upcoming appointment'),description:t('מפגש נקבע ב־24 השעות הקרובות.','An appointment is scheduled in the next 24 hours.'),action:t('לתורים שלי','My appointments')};
  case 'appointment-cancelled':return {title:t('עדכון ביטול מפגש','Appointment cancelled'),description:t('ביטול המפגש אושר.','The appointment cancellation has been confirmed.'),action:t('לפרטי התורים','Appointment details')};
  case 'consultation-feedback':return {title:t('משוב על מפגש','Appointment feedback'),description:t('הצוות ביקש משוב על המפגש.','The team requested feedback about your appointment.'),action:t('למשוב על המפגש','Give feedback')};
  case 'program':return {title:t('תוכנית חדשה מהצוות','New program from your team'),description:t('תוכנית מהצוות ממתינה לאישור שלך.','A program from your team awaits your approval.'),action:t('לתוכנית בתיק שלי','Review program')};
  case 'checkin':return {title:t('דיווח שבועי','Weekly check-in'),description:t('הדיווח השבועי שלך ממתין למילוי.','Your weekly check-in is available.'),action:t('לדיווח השבועי','Open check-in')};
  default:return {title:t('עדכון אישי','Personal update'),description:he?item.text:'A new update is available in the app.',action:t('פתיחת העדכון','Open update')};
 }
}

