import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,textField,integerField,validId} from './care.ts';
import {calendarDate,shiftCalendarDay} from './training-calendar.ts';
import {todayIsrael} from './wellness.ts';
import {feedbackChoices,exchangeKinds,type NutritionExchangeBundle,type NutritionExchange,type ExchangeRole,type FeedbackChoice} from './nutrition-exchanges.ts';
type Config=CareConfig&{liorEmail?:string};
export function configuredDietitian(config:Config){const v=[...new Set((config.liorEmail??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];return v.length===1?v[0]:null;}
const notDeleted=(id:string)=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
const deny=()=>new TrainingError('אין הרשאה לשיחה התזונתית הפרטית.',403);
const columns='id,author_role AS author,kind,prompt,due_day AS dueDay,response,feedback_choice AS feedbackChoice,state,version,created_at AS createdAt,updated_at AS updatedAt,responded_at AS respondedAt,closed_at AS closedAt,withdrawn_at AS withdrawnAt';
export function nutritionExchangesStore(db:D1Database,config:Config={}){
 const diet=configuredDietitian(config);
 const role=(u:StaffIdentity,c:string):ExchangeRole|null=>u.userId===c?'patient':diet&&u.email.toLowerCase()===diet?'dietitian':null;
 const guard=(u:StaffIdentity,c:string)=>diet?combineCareGuards(notDeleted(c),notDeleted(u.userId),healthConsentGuard(c),staffRoleGuard(diet,'dietitian',config),nutritionCredentialGuard(diet),careConnectionGuard({clientId:c,email:diet,role:'dietitian',grant:'nutrition_access'},config),{sql:'EXISTS(SELECT 1 FROM care_profiles WHERE user_id=?)',args:[c]}):{sql:'0=1',args:[] as string[]};
 async function allowed(g:{sql:string;args:(string|number)[]}){return !!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;}
 function feedback(value:unknown):FeedbackChoice{if(!feedbackChoices.some(x=>x===value))throw new TrainingError('יש לבחור משוב מובנה תקין.');return value as FeedbackChoice;}
 async function list(u:StaffIdentity,c:string,offset=0):Promise<NutritionExchangeBundle>{
  integerField(offset,'עמוד',0,1000000);
  const viewer=role(u,c);if(!viewer)throw deny();const g=guard(u,c),today=todayIsrael(),self=viewer==='patient';
  if(!await allowed(notDeleted(u.userId)))throw deny();
  const empty={viewer,today,canSend:false,items:[],offset,limited:false};
  const canSend=!!diet&&await allowed(g);
  if(!self&&!canSend)return empty;
  const rows=await db.prepare(`SELECT ${columns},dietitian_email AS internalDietitian,author_id AS internalAuthor FROM nutrition_exchanges WHERE client_id=? AND (${self?notDeleted(c).sql:`dietitian_email=? AND state<>'withdrawn' AND (${g.sql})`})
   ORDER BY CASE state WHEN 'open' THEN 0 WHEN 'answered' THEN 1 ELSE 2 END,updated_at DESC,id LIMIT 101 OFFSET ?`).bind(c,...(self?notDeleted(c).args:[diet!,...g.args]),offset).all<Omit<NutritionExchange,'canReply'|'canClose'|'canWithdraw'>&{internalDietitian:string;internalAuthor:string}>();
  if(!await allowed(notDeleted(u.userId)))throw deny();
  const current=canSend&&await allowed(g);if(!self&&!current)return empty;
  return {viewer,today,canSend:current,offset,items:rows.results.slice(0,100).map(({internalDietitian,internalAuthor,...r})=>({ ...r,canReply:current&&internalDietitian===diet&&r.author!==viewer&&r.state==='open',canClose:current&&internalDietitian===diet&&internalAuthor===u.userId&&r.author===viewer&&(r.state==='answered'||(viewer==='dietitian'&&r.state==='open')),canWithdraw:self&&r.state!=='withdrawn'})),limited:rows.results.length>100};
 }
 return {list,async change(u:StaffIdentity,c:string,input:unknown,offset=0){
  integerField(offset,'עמוד',0,1000000);
  const viewer=role(u,c);if(!viewer)throw deny();const p=inputRecord(input),id=validId(p.id),action=p.action,g=guard(u,c),at=new Date().toISOString();
  if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
  // Patient withdrawal remains possible without a current team grant.
  if(action==='withdraw'){
   if(viewer!=='patient')throw deny();const version=integerField(p.version,'גרסה',1,1000000);
   const row=await db.prepare(`UPDATE nutrition_exchanges SET state='withdrawn',withdrawn_at=?,updated_at=?,version=version+1 WHERE client_id=? AND id=? AND version=? AND state<>'withdrawn' AND (${notDeleted(c).sql}) RETURNING id`).bind(at,at,c,id,version,...notDeleted(c).args).first();
   if(!row)throw new TrainingError('השיחה השתנתה. רעננו את המסך.',409);return list(u,c,offset);
  }
  if(!diet||!await allowed(g))throw deny();
  let row:unknown;
  if(action==='create'){
   if(!exchangeKinds.some(k=>k===p.kind)||(p.kind==='question'&&viewer!=='patient')||(p.kind==='checkin'&&viewer!=='dietitian'))throw new TrainingError('סוג הפנייה אינו זמין לתפקיד זה.');
   const kind=String(p.kind),prompt=textField(p.prompt,'תוכן',2000,2);
   const due=p.dueDay===undefined||p.dueDay===null||p.dueDay===''?null:calendarDate(p.dueDay);
   const today=todayIsrael();if(due&&(viewer!=='dietitian'||due<today||due>shiftCalendarDay(today,365)))throw new TrainingError('תאריך המעקב צריך להיות מהיום ועד שנה קדימה, על ידי הדיאטן בלבד.');
   const choice=kind==='feedback'&&viewer==='patient'?feedback(p.feedbackChoice):null;
   row=await db.prepare(`INSERT INTO nutrition_exchanges(id,client_id,dietitian_email,author_id,author_role,kind,prompt,due_day,feedback_choice,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${g.sql} ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id,c,diet,u.userId,viewer,kind,prompt,due,choice,at,at,...g.args).first();
  }else{
   const version=integerField(p.version,'גרסה',1,1000000);
   if(action==='reply'){
    const current=await db.prepare(`SELECT kind,author_role AS author FROM nutrition_exchanges WHERE id=? AND client_id=? AND dietitian_email=? AND state='open' AND version=? AND author_role<>? AND (${g.sql})`).bind(id,c,diet,version,viewer,...g.args).first<{kind:string;author:ExchangeRole}>();
    if(!current)throw new TrainingError('השיחה או ההרשאה השתנו. רעננו לפני מענה.',409);
    const response=textField(p.response,'מענה',2000,2),choice=current.kind==='feedback'&&viewer==='patient'?feedback(p.feedbackChoice):null;
    row=await db.prepare(`UPDATE nutrition_exchanges SET response=?,responder_id=?,feedback_choice=CASE WHEN kind='feedback' AND author_role='dietitian' THEN ? ELSE feedback_choice END,state='answered',responded_at=?,updated_at=?,version=version+1
     WHERE id=? AND client_id=? AND dietitian_email=? AND version=? AND state='open' AND author_role<>? AND author_id<>? AND kind=? AND (${g.sql}) RETURNING id`).bind(response,u.userId,choice,at,at,id,c,diet,version,viewer,u.userId,current.kind,...g.args).first();
   }else if(action==='close'){
    row=await db.prepare(`UPDATE nutrition_exchanges SET state='closed',closed_at=?,updated_at=?,version=version+1 WHERE id=? AND client_id=? AND dietitian_email=? AND version=? AND author_role=? AND author_id=? AND (state='answered' OR (state='open' AND author_role='dietitian')) AND (${g.sql}) RETURNING id`).bind(at,at,id,c,diet,version,viewer,u.userId,...g.args).first();
   }else throw new TrainingError('פעולה לא תקינה.');
  }
  if(!row)throw new TrainingError('השיחה, הגרסה או ההרשאה השתנו. רעננו לפני פעולה נוספת.',409);
  return list(u,c,offset);
 }};
}
