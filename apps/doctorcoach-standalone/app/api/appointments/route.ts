import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {appointmentsStore} from '../../../lib/appointments-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {inputRecord} from '../../../lib/care';
import {TrainingError} from '../../../lib/training';
import {privateJson} from '../../../lib/private-json';
import {serverCalendar} from '../../../lib/calendar-server';
const clinicalEmails=()=>[env.DOCTORCOACH_ADMIN_EMAILS,env.DOCTORCOACH_CLINICIAN_EMAILS].filter(Boolean).join(',');
const store=()=>appointmentsStore(getRawDb(),[clinicalEmails(),env.DOCTORCOACH_OPERATIONS_EMAILS].filter(Boolean).join(','),{clinicalEmails:clinicalEmails(),operationsEmails:env.DOCTORCOACH_OPERATIONS_EMAILS,rootAdminEmails:env.DOCTORCOACH_ADMIN_EMAILS??''});
export async function GET(request:Request){try{
 const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר כדי לצפות בתורים.',401);
 const params=new URL(request.url).searchParams,manage=params.get('manage')==='1';
 const offset=Number(params.get('offset')??0);
 // Keep names out of request URLs. Retain the query parameter for older history clients.
 const searching=manage&&params.get('search')==='1';
 const query=searching?new URLSearchParams(request.headers.get('X-DC-Search')??'').get('q'):params.get('query');
 if(searching&&!query?.trim())throw new TrainingError('חיפוש לא תקין.');
 const filters=manage?{view:params.get('view')??undefined,query:query??undefined,provider:params.get('provider')??undefined,dateFrom:params.get('from')??undefined,dateTo:params.get('to')??undefined,status:params.get('status')??undefined,offset}:{offset};
 const target=store();
 const {appointments:records,nextOffset}=await target.listPage(user,manage,filters);
 const ids=records.map(a=>a.id),calendar=serverCalendar();const statuses=manage?await calendar.statuses(ids):{};const details=manage?await calendar.details(ids):{};
 return privateJson({ownerId:manage?undefined:user.userId,viewerId:manage?user.userId:undefined,canConfigureCalendar:user.administration!=='secretary',pendingCount:manage?await target.pendingCount(user,records):undefined,
  canComplete:user.administration!=='secretary'&&clinicalEmails().split(',').some(e=>e.trim().toLowerCase()===user.email.toLowerCase()),
  nextOffset,
  appointments:records.map(a=>({...a,...(manage?{calendarStatus:statuses[a.id]??'none',calendarSync:details[a.id]??null}:{})}))});
}catch(e){return apiError(e);}}
export async function POST(request:Request){try{
 const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר כדי לשלוח בקשה לתור.',401);
 const p=inputRecord(await readPayload(request));
 // A different tab may switch between two staff accounts authorized for the
 // same visit. Check the original viewer before any write or Calendar call.
 // Authorization still comes exclusively from the authenticated user.
 const expected=p.action==='create'?p.expectedOwnerId:p.expectedViewerId;
 if(expected!==user.userId)throw new TrainingError('החשבון השתנה. יש לטעון מחדש את התורים.',401);
 const target=store(),retry=p.action==='retryCalendar';
 let appointment;
 if(retry){
  if(typeof p.version!=='number'||!Number.isSafeInteger(p.version)||p.version<1)throw new TrainingError('גרסת הייעוץ אינה תקינה.',400);
  appointment=await target.calendarTarget(user,typeof p.id==='string'?p.id:'',p.version);
 }else{
  appointment=p.action==='create'?await target.create(user,p):await target.update(user,p);
 }
 let calendarSync={status:'disabled'};
 if(appointment.provider==='tamir'&&(retry||p.action==='schedule'||p.action==='cancel')){
  const {id}=appointment,calendar=serverCalendar();
  try{calendarSync=await calendar.sync(id,async()=>{await target.calendarTarget(user,id);},retry);}
  catch{calendarSync={status:'error'};}
  if(calendarSync.status==='unchanged'){
   const status=(await calendar.statuses([id]))[id];
   if(status)calendarSync={...calendarSync,status};
  }
  // An authorized local write can outlive the staff grant while Calendar responds.
  await target.requireManagementAccess(user,[appointment]);
 }
 return privateJson({appointment,calendarSync});
}catch(e){return apiError(e);}}
