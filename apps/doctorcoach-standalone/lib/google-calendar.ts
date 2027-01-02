import {appointmentInstant} from './appointments.ts';
import {TrainingError} from './training.ts';
import type {StaffIdentity} from './staff.ts';
import {isAdmin} from './staff.ts';

export const CALENDAR_ORIGIN='https://doctorcoach.dr-tamireilam.chatgpt.site';
export const CALENDAR_CALLBACK=CALENDAR_ORIGIN+'/api/google-calendar/callback';
export const CALENDAR_SCOPE='https://www.googleapis.com/auth/calendar.events.owned';
export const CALENDAR_COOKIE='__Host-doctorcoach-calendar';
export type CalendarConfig={clientId?:string;ownerEmail?:string;encryptionKey?:string;adminEmails?:string;origin?:string;calendarId?:string;labTestOnly?:boolean;labAppointmentId?:string};
type Connection={owner_id:string;owner_email:string;client_secret_cipher:string;refresh_cipher:string|null;enabled:number;revision:number;lease_id:string|null;lease_until:string|null;last_error:string};
type Sync={appointment_id:string;desired_version:number;synced_version:number;operation:string;event_id:string|null};
type CalendarAppointment={id:string;provider:string;clientName:string;serviceId:string;state:string;startsAt:string|null;endsAt:string|null;meetingUrl:string};
type Json=Record<string,unknown>;
const clock=()=>new Date().toISOString();
const enc=new TextEncoder();
function base64(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function unbase64(value:string){return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}
export function calendarRandom(){return base64(crypto.getRandomValues(new Uint8Array(32)));}
export async function calendarHash(value:string){return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))));}
export async function calendarEventId(id:string){const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode('DoctorCoach:tamir:'+id)));return 'dc'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
export async function sealCalendar(value:string,key:string,purpose:string){const raw=unbase64(key);if(raw.length!==32)throw new TrainingError('מפתח חיבור היומן אינו מוגדר.',503);const iv=crypto.getRandomValues(new Uint8Array(12));const k=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(purpose)},k,enc.encode(value));return base64(iv)+'.'+base64(new Uint8Array(cipher));}
export async function openCalendar(value:string,key:string,purpose:string){try{const [iv,data,...extra]=value.split('.');if(extra.length||!iv||!data)throw new Error();const raw=unbase64(key);if(raw.length!==32)throw new Error();const k=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(iv),additionalData:enc.encode(purpose)},k,unbase64(data)));}catch{throw new TrainingError('לא ניתן לפתוח את חיבור היומן. נדרש חיבור מחדש.',503);}}
export function calendarOwner(user:StaffIdentity|null,config:CalendarConfig){return !!user&&isAdmin(user,config.adminEmails)&&!!config.ownerEmail?.trim()&&user.email.trim().toLowerCase()===config.ownerEmail.trim().toLowerCase();}
export function requireCalendarOwner(user:StaffIdentity|null,config:CalendarConfig):asserts user is StaffIdentity{if(!calendarOwner(user,config))throw new TrainingError('חיבור היומן האישי זמין לתמיר בלבד.',403);}
export function calendarOrigin(config:CalendarConfig={}){const origin=config.origin??CALENDAR_ORIGIN;if(![CALENDAR_ORIGIN,'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev'].includes(origin))throw new TrainingError('כתובת חיבור היומן אינה מורשית.',503);return origin;}
export const calendarCallback=(config:CalendarConfig={})=>calendarOrigin(config)+'/api/google-calendar/callback';
function configured(config:CalendarConfig){if(!config.clientId||!config.ownerEmail?.trim()||!config.encryptionKey)throw new TrainingError('חיבור היומן ממתין להגדרת השרת.',503);calendarOrigin(config);if(config.origin&&config.origin!==CALENDAR_ORIGIN&&!/^[A-Za-z0-9_-]+@group\.calendar\.google\.com$/.test(config.calendarId??''))throw new TrainingError('במעבדה נדרש יומן בדיקות נפרד. היומן האישי חסום.',503);}
function calendarReady(config:CalendarConfig){try{configured(config);return true;}catch{return false;}}
export function calendarSameOrigin(request:Request,config:CalendarConfig={}){if(new URL(request.url).origin!==calendarOrigin(config)||request.headers.get('Origin')!==calendarOrigin(config)||request.headers.get('Sec-Fetch-Site')==='cross-site')throw new TrainingError('יש לבצע את הפעולה מתוך DoctorCoach.',403);}
// Deliberately exclude free-text medical titles, preferences, notes and files.
export function calendarPayload(a:CalendarAppointment,eventId:string){if(a.provider!=='tamir'||!a.startsAt||!a.endsAt||!['scheduled','cancel_requested','completed','followup','no_show'].includes(a.state))throw new TrainingError('התור אינו מוכן לסנכרון.',409);return {id:eventId,summary:'DoctorCoach — ייעוץ רפואי',description:'פרטי הייעוץ זמינים ב־DoctorCoach לאחר כניסה לחשבון.',start:{dateTime:a.startsAt,timeZone:'Asia/Jerusalem'},end:{dateTime:a.endsAt,timeZone:'Asia/Jerusalem'},visibility:'private',status:'confirmed',transparency:'opaque',reminders:{useDefault:false,overrides:[{method:'popup',minutes:60}]},extendedProperties:{private:{doctorcoachAppointment:a.id,doctorcoachProvider:'tamir'}}};}

// Workers supports follow/manual, but rejects redirect:error before sending.
// Handle redirects ourselves so Google credentials never follow a Location.
export async function calendarRequest(url:string,init:RequestInit={},fetcher:typeof fetch=fetch){
 try{
  const r=await fetcher(url,{...init,redirect:'manual',signal:AbortSignal.timeout(8000)});
  if(r.status>=300&&r.status<400)throw new Error('Unexpected provider redirect');
  const text=await r.text();if(text.length>100000)throw new Error('Provider response too large');
  let json:Json={};try{json=JSON.parse(text);}catch{}
  return {status:r.status,ok:r.ok,json};
 }catch{throw new TrainingError('החיבור ל־Google לא הושלם. התור נשמר באפליקציה; יש לנסות סנכרון מחדש.',503);}
}

// One appointment owns one standalone event. Check the same identity fields
// before writing and when confirming the result, including cancelled instances.
const calendarIdentityFields='id,status,extendedProperties,recurrence,recurringEventId,originalStartTime,attendeesOmitted,attendees(responseStatus)';
// A private event can still have guests. Request only the response status
// of each attendee and never overwrite a guest list or accept a partial one.
function requireNoGuests(event:Json,status:409|502){
 if((event?.attendeesOmitted!==undefined&&event.attendeesOmitted!==false)||
    (event?.attendees!==undefined&&(!Array.isArray(event.attendees)||event.attendees.length>0))){
  throw new TrainingError('לא ניתן לאמת שהאירוע ביומן ללא אורחים. בדקו את רשימת האורחים ב־Google Calendar לפני ניסיון חוזר.',status);
 }
}
// Active events must match both private markers sent by calendarPayload.
// A cancelled event may lose either marker. Any surviving value must match.
function calendarIdentityMatches(event:Json,eventId:string,appointmentId:string,deleting:boolean){
 if(event?.id!==eventId||event.recurringEventId!=null||event.originalStartTime!=null)return false;
 if(event.recurrence!=null&&(!Array.isArray(event.recurrence)||event.recurrence.length!==0))return false;
 const markers=(event.extendedProperties as {private?:Json}|undefined)?.private;
 const cancelled=deleting&&event.status==='cancelled';
 const matches=(value:unknown,expected:string)=>value===expected||(cancelled&&value===undefined);
 return matches(markers?.doctorcoachAppointment,appointmentId)&&matches(markers?.doctorcoachProvider,'tamir');
}
// Bind the write to the exact event version whose ownership was checked.
// A missing tag, wildcard, weak tag or list cannot establish that condition.
function calendarVersionHeaders(event:Json){
 const tag=event.etag;
 if(typeof tag!=='string'||!/^"[\x21\x23-\x7e\x80-\xff]+"$/.test(tag)){
  throw new TrainingError('לא ניתן לאמת את גרסת האירוע ב־Google Calendar. נסו לסנכרן שוב.',502);
 }
 return {'If-Match':tag};
}
// PATCH replaces the overrides array. Carry forward explicit reminder pairs from
// the same version covered by If-Match, without forwarding other event data.
function includeOwnerReminders(expected:ReturnType<typeof calendarPayload>['reminders'],existing:unknown){
 const source=existing as Json|null;
 if(source?.useDefault!==false||!Array.isArray(source.overrides))return;
 for(const entry of source.overrides){
  const method=entry?.method,minutes=entry?.minutes;
  if((method!=='popup'&&method!=='email')||!Number.isInteger(minutes)||minutes<0||minutes>40320)continue;
  if(expected.overrides.some(r=>r.method===method&&r.minutes===minutes))continue;
  // Google allows five overrides. Never displace an owner's reminder.
  if(expected.overrides.length>=5)throw new TrainingError('אין מקום לתזכורת של שעה לפני התור. בדקו את התזכורות ב־Google Calendar ונסו שוב.',409);
  expected.overrides.push({method,minutes});
 }
}
// Verify every requested reminder on readback without relying on updated.
function calendarReminderMatches(actual:unknown,expected:ReturnType<typeof calendarPayload>['reminders']){
 const reminders=actual as Json|null;
 if(!reminders||reminders.useDefault!==expected.useDefault)return false;
 const overrides=reminders.overrides;
 return Array.isArray(overrides)&&expected.overrides.every(wanted=>
  overrides.some(entry=>entry?.method===wanted.method&&entry.minutes===wanted.minutes));
}
function calendarTimeMatches(actual:unknown,expected:{dateTime:string;timeZone:string}){
 const value=actual as {dateTime?:string;timeZone?:string}|null;
 if(typeof value?.dateTime!=='string'||value.timeZone!==expected.timeZone)return false;
 const instant=appointmentInstant(value.dateTime);
 return Number.isFinite(instant)&&instant===appointmentInstant(expected.dateTime);
}
function calendarProviderError(status:number){return new TrainingError(status===401?'הרשאת Google פגה. יש לחבר מחדש את היומן.':status===403?'Google דחה את הרשאת הכתיבה ליומן.':status===404?'יומן היעד לא נמצא או אינו נגיש.':status===429?'Google הגביל את קצב הבקשות. המתינו ונסו שוב.':'Google לא השלים את הסנכרון. נסו שוב.',status===401?401:status===403?403:status===404?404:status===429?429:503);}
function calendarErrorCode(error:unknown){const status=error instanceof TrainingError?error.status:0;return status===401?'reauthorize':status===403?'forbidden':status===404?'calendar_not_found':status===429?'rate_limited':status===409?'conflict':status===502?'unverified':status===503?'provider_unavailable':'local_failure';}
export function googleCalendarStore(db:D1Database,config:CalendarConfig,fetcher:typeof fetch=fetch){
 // LAB may authorize OAuth with an empty allowlist; no existing appointment can reach Google.
 const allowed=(id:string)=>!config.labTestOnly||!!config.labAppointmentId&&id===config.labAppointmentId;
 // A recheck can outlive its lease or stop before recording an outcome.
 // Keep the earlier receipt for history, but exclude it from current
 // confirmation until a worker verifies the event under a valid lease.
 const pendingCondition="(desired_version>synced_version OR last_error<>'' OR last_error_code='verifying' OR NULLIF(last_synced_at,'') IS NULL OR (operation='upsert' AND NULLIF(event_id,'') IS NULL))";
 const pendingScope=config.labTestOnly?' AND appointment_id=?':'';
 const pendingArgs=config.labTestOnly?[config.labAppointmentId??'']:[];
 const get=()=>db.prepare("SELECT * FROM google_calendar_connection WHERE id='tamir'").first<Connection>();
 // The singleton can outlive a change of owner configuration. Match the
 // same address as the worker lease, plus the account ID for owner actions.
 const ownerEmail=config.ownerEmail?.trim().toLowerCase()??'';
 const matchesOwner=(c:Connection,user?:StaffIdentity)=>c.owner_email===ownerEmail&&(!user||c.owner_id===user.userId);
 const ownerConnection=(withUser=false)=>"EXISTS(SELECT 1 FROM google_calendar_connection WHERE id='tamir' AND owner_email=?"+(withUser?" AND owner_id=?":"")+")";
 const purpose=(kind:string)=>'doctorcoach-calendar:'+ownerEmail+':'+kind;
 const request=(url:string,init:RequestInit={})=>calendarRequest(url,init,fetcher);
 async function token(body:Record<string,string>){const r=await request('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body).toString()});if(!r.ok||typeof r.json.access_token!=='string'){if(r.json.error==='invalid_grant')throw new TrainingError('הרשאת Google פגה או בוטלה. יש לחבר מחדש את היומן.',401);throw new TrainingError('Google לא אישר את החיבור. בדקו את הגדרות OAuth ונסו שוב.',503);}return r.json;}
 async function lock(){const id=crypto.randomUUID(),at=clock();const row=await db.prepare("UPDATE google_calendar_connection SET lease_id=?,lease_until=? WHERE id='tamir' AND enabled=1 AND refresh_cipher IS NOT NULL AND owner_email=? AND (lease_until IS NULL OR lease_until<?) RETURNING *").bind(id,new Date(Date.now()+90000).toISOString(),ownerEmail,at).first<Connection>();return row?{id,row}:null;}
 return {
  async status(user:StaffIdentity|null){
   if(!user)throw new TrainingError('יש להתחבר לחשבון.',401);
   if(!calendarOwner(user,config))return {canConfigure:false};
   const c=await get();
   if(c&&!matchesOwner(c,user))return {canConfigure:false};
   const count=await db.prepare("SELECT COUNT(*) n FROM google_calendar_sync WHERE "+pendingCondition+pendingScope).bind(...pendingArgs).first<{n:number}>();
   return {canConfigure:true,serverReady:calendarReady(config),credentialsReady:!!c?.client_secret_cipher,connected:calendarReady(config)&&!!c?.enabled&&!!c?.refresh_cipher,ownerEmail,clientId:config.clientId,callback:calendarCallback(config),revision:c?.revision??0,pending:count?.n??0,error:c?.last_error??''};
  },
  async credentials(user:StaffIdentity|null,secret:unknown,expectedRevision:unknown){
   requireCalendarOwner(user,config);
   configured(config);
   if(typeof secret!=='string'||secret.length<12||secret.length>300||/[\s\u0000-\u001f]/.test(secret))throw new TrainingError('יש להזין Client secret תקין.');
   if(!Number.isSafeInteger(expectedRevision)||Number(expectedRevision)<0)throw new TrainingError('רעננו את חיבור היומן.',409);
   const cipher=await sealCalendar(secret,config.encryptionKey!,purpose('client-secret'));
   const row=Number(expectedRevision)===0?await db.prepare("INSERT INTO google_calendar_connection(id,owner_id,owner_email,client_secret_cipher,updated_at) VALUES('tamir',?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING revision").bind(user.userId,user.email.trim().toLowerCase(),cipher,clock()).first():await db.prepare("UPDATE google_calendar_connection SET client_secret_cipher=?,refresh_cipher=NULL,enabled=0,revision=revision+1,last_error='',updated_at=? WHERE id='tamir' AND owner_id=? AND owner_email=? AND revision=? AND (lease_until IS NULL OR lease_until<?) RETURNING revision").bind(cipher,clock(),user.userId,ownerEmail,expectedRevision,clock()).first();
   if(!row)throw new TrainingError('חיבור היומן השתנה או שסנכרון מתבצע כרגע. רעננו ונסו שוב.',409);
  },
  async begin(user:StaffIdentity|null){
   requireCalendarOwner(user,config);
   configured(config);
   const c=await get();
   if(c&&!matchesOwner(c,user))throw new TrainingError('חיבור היומן שייך לחשבון אחר.',403);
   if(!c)throw new TrainingError('יש להגדיר תחילה את Client secret בחיבור המאובטח.');
   const state=calendarRandom(),verifier=calendarRandom();
   const cipher=await sealCalendar(verifier,config.encryptionKey!,purpose('pkce'));
   await db.prepare('DELETE FROM google_calendar_states WHERE expires_at<?').bind(clock()).run();
   await db.prepare('INSERT INTO google_calendar_states(state_hash,user_id,revision,verifier_cipher,expires_at) VALUES(?,?,?,?,?)').bind(await calendarHash(state),user.userId,c.revision,cipher,new Date(Date.now()+600000).toISOString()).run();
   const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
   url.search=new URLSearchParams({client_id:config.clientId!,redirect_uri:calendarCallback(config),response_type:'code',scope:CALENDAR_SCOPE+' https://www.googleapis.com/auth/userinfo.email',access_type:'offline',prompt:'consent',state,code_challenge:await calendarHash(verifier),code_challenge_method:'S256',login_hint:ownerEmail}).toString();
   return {url:url.toString(),state};
  },
  async finish(user:StaffIdentity|null,state:string,cookie:string,code:string){
   requireCalendarOwner(user,config);
   configured(config);
   if(!/^[A-Za-z0-9_-]{43}$/.test(state)||state!==cookie||!code||code.length>3000)throw new TrainingError('אישור החיבור פג. התחילו מחדש מתוך DoctorCoach.',403);
   const claim=await db.prepare('DELETE FROM google_calendar_states WHERE state_hash=? AND user_id=? AND expires_at>? AND '+ownerConnection(true)+' RETURNING revision,verifier_cipher').bind(await calendarHash(state),user.userId,clock(),ownerEmail,user.userId).first<{revision:number;verifier_cipher:string}>();
   if(!claim)throw new TrainingError('אישור החיבור כבר שומש או פג.',403);
   const c=await get();
   if(!c||!matchesOwner(c,user)||c.revision!==claim.revision)throw new TrainingError('הגדרות החיבור השתנו. התחילו שוב.',409);
   const secret=await openCalendar(c.client_secret_cipher,config.encryptionKey!,purpose('client-secret'));
   const verifier=await openCalendar(claim.verifier_cipher,config.encryptionKey!,purpose('pkce'));
   const t=await token({client_id:config.clientId!,client_secret:secret,grant_type:'authorization_code',redirect_uri:calendarCallback(config),code,code_verifier:verifier});
   if(typeof t.scope!=='string'||!t.scope.split(' ').includes(CALENDAR_SCOPE)||typeof t.refresh_token!=='string')throw new TrainingError('לא אושרה הרשאת יומן ברקע. התחילו שוב ואשרו את הרשאת היומן.',403);
   const profile=await request('https://www.googleapis.com/oauth2/v2/userinfo',{headers:{Authorization:'Bearer '+t.access_token}});
   if(!profile.ok||profile.json.verified_email!==true||typeof profile.json.email!=='string'||profile.json.email.toLowerCase()!==ownerEmail)throw new TrainingError('יש לאשר את החיבור עם חשבון Google של תמיר בלבד.',403);
   const cipher=await sealCalendar(t.refresh_token,config.encryptionKey!,purpose('refresh'));
   const done=await db.prepare("UPDATE google_calendar_connection SET refresh_cipher=?,enabled=1,revision=revision+1,last_error='',updated_at=? WHERE id='tamir' AND owner_id=? AND owner_email=? AND revision=? AND (lease_until IS NULL OR lease_until<?) RETURNING revision").bind(cipher,clock(),user.userId,ownerEmail,claim.revision,clock()).first();
   if(!done)throw new TrainingError('החיבור השתנה בזמן האישור. התחילו מחדש.',409);
    // Reconnecting verifies the account only. Clearing a same-version error
    // would revive an older receipt and silently remove the event from retry.
    await db.prepare(`INSERT INTO google_calendar_sync(appointment_id,desired_version,operation,updated_at)
      SELECT id,version,'upsert',updated_at FROM care_appointments
      WHERE provider='tamir' AND state IN ('scheduled','cancel_requested') AND ends_at>?
      ON CONFLICT(appointment_id) DO UPDATE SET desired_version=excluded.desired_version,
        operation='upsert',last_error='',last_error_code='',updated_at=excluded.updated_at
      WHERE excluded.desired_version>google_calendar_sync.desired_version`).bind(clock()).run();
  },
  async disconnect(user:StaffIdentity|null){
   requireCalendarOwner(user,config);
   const done=await db.prepare("UPDATE google_calendar_connection SET enabled=0,refresh_cipher=NULL,revision=revision+1,last_error='',updated_at=? WHERE id='tamir' AND owner_id=? AND owner_email=? AND (lease_until IS NULL OR lease_until<?) RETURNING revision").bind(clock(),user.userId,ownerEmail,clock()).first();
   if(!done)throw new TrainingError('סנכרון מתבצע כרגע. נסו שוב בעוד רגע.',409);
   await db.prepare('DELETE FROM google_calendar_states WHERE user_id=?').bind(user.userId).run();
  },
  async details(ids:string[]){
   const scoped=ids.slice(0,100).filter(allowed);
   if(!scoped.length||!ownerEmail)return {};
   const rows=await db.prepare('SELECT appointment_id,event_id,last_attempt_at,last_synced_at,last_error_code,last_error,time_zone FROM google_calendar_sync WHERE appointment_id IN (SELECT value FROM json_each(?)) AND '+ownerConnection()).bind(JSON.stringify(scoped),ownerEmail).all();
   return Object.fromEntries(rows.results.map(r=>[r.appointment_id,{eventId:r.event_id,lastAttempt:r.last_attempt_at,lastSynced:r.last_synced_at,errorCode:r.last_error_code==='verifying'?'':r.last_error_code,error:r.last_error,timeZone:r.time_zone}]));
  },
  async statuses(ids:string[]){
   if(!ids.length)return {};
   const c=await get();
   const rows=await db.prepare('SELECT appointment_id,last_error,'+pendingCondition+' AS pending FROM google_calendar_sync WHERE appointment_id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(ids.slice(0,100))).all<{appointment_id:string;last_error:string;pending:number}>();
   return Object.fromEntries(rows.results.map(r=>[r.appointment_id,
    !allowed(r.appointment_id)||!calendarReady(config)||!c?.enabled||!matchesOwner(c)||!c.refresh_cipher?'disabled':
    r.last_error?'error':r.pending?'pending':'synced']));
  },
  async pendingIds(user?:StaffIdentity|null){
   if(user!==undefined)requireCalendarOwner(user,config);
   if(!ownerEmail)return [];
   const scope=ownerConnection(!!user);
   return (await db.prepare("SELECT appointment_id FROM google_calendar_sync WHERE "+pendingCondition+pendingScope+" AND "+scope+" ORDER BY COALESCE(last_attempt_at,''),updated_at,appointment_id LIMIT 3").bind(...pendingArgs,ownerEmail,...(user?[user.userId]:[])).all<{appointment_id:string}>()).results.map(r=>r.appointment_id);
  },
  async sync(id:string,authorize?:()=>Promise<void>,verify=false){
   if(!allowed(id)||!config.clientId||!config.ownerEmail?.trim()||!config.encryptionKey)return {status:'disabled'};
   configured(config);
   const l=await lock();
   if(!l){
    const c=await get();
    return {status:c?.enabled&&matchesOwner(c)&&c.refresh_cipher?'pending':'disabled'};
   }
    // A replacement worker can be processing the very same booking version.
    // Test lease ownership inside each write, including delayed provider errors.
    const lease="id='tamir' AND enabled=1 AND revision=? AND lease_id=? AND lease_until>?";
    const ownsLease='EXISTS(SELECT 1 FROM google_calendar_connection WHERE '+lease+')';
    const leaseArgs=()=>[l.row.revision,l.id,clock()] as const;
    let task:Sync|null=null;try{await authorize?.();task=await db.prepare("SELECT * FROM google_calendar_sync WHERE appointment_id=? AND ("+pendingCondition+" OR ?=1)").bind(id,verify?1:0).first<Sync>();if(!task)return {status:'unchanged'};const a=await db.prepare('SELECT id,provider,client_name AS clientName,service_id AS serviceId,state,starts_at AS startsAt,ends_at AS endsAt,meeting_url AS meetingUrl FROM care_appointments WHERE id=?').bind(id).first<CalendarAppointment>();if(task.operation==='upsert'&&(!a||a.provider!=='tamir'))throw new TrainingError('פרטי התור השתנו. נדרש רענון.',409);
    const {desired_version:version,operation}=task;
    // Only a forced check can select a confirmed row. Retrying pending
    // work must keep its marker or previous error until the result is known.
    const attempted=await db.prepare(`UPDATE google_calendar_sync SET last_attempt_at=?,
      last_error_code=CASE WHEN NOT ${pendingCondition} THEN 'verifying'
        WHEN last_error<>'' OR last_error_code='verifying' THEN last_error_code ELSE '' END
      WHERE appointment_id=? AND desired_version=? AND operation=? AND ${ownsLease} RETURNING appointment_id`)
     .bind(clock(),id,version,operation,...leaseArgs()).first();
    if(!attempted)return {status:'pending'};
    const secret=await openCalendar(l.row.client_secret_cipher,config.encryptionKey!,purpose('client-secret'));const refresh=await openCalendar(l.row.refresh_cipher!,config.encryptionKey!,purpose('refresh'));const refreshAccess=()=>token({client_id:config.clientId!,client_secret:secret,grant_type:'refresh_token',refresh_token:refresh});let t=await refreshAccess(),refreshed=false;const headers={Authorization:'Bearer '+t.access_token,'Content-Type':'application/json'};
    // A reschedule or cancellation can arrive during an event lookup or token
    // refresh. Check the outbox and the lease together before each write.
    const checkMutation=async(init:RequestInit)=>{
     if(!init.method||init.method==='GET')return;
     await authorize?.();
     const guard=await db.prepare(`SELECT EXISTS(
       SELECT 1 FROM google_calendar_sync WHERE appointment_id=? AND desired_version=? AND operation=?
      ) AS current_task FROM google_calendar_connection
      WHERE ${lease}`)
      .bind(id,version,operation,...leaseArgs()).first<{current_task:number}>();
     if(!guard)throw new TrainingError('חיבור היומן השתנה במהלך הסנכרון.',409);
     if(!guard.current_task)throw new TrainingError('פרטי התור השתנו במהלך הסנכרון.',409);
    };
    const google=async(url:string,init:RequestInit={})=>{await checkMutation(init);let r=await request(url,{...init,headers:{...headers,...init.headers}});if(r.status===401&&!refreshed){refreshed=true;t=await refreshAccess();headers.Authorization='Bearer '+t.access_token;await checkMutation(init);r=await request(url,{...init,headers:{...headers,...init.headers,Authorization:headers.Authorization}});}return r;};const eventId=task.event_id||await calendarEventId(id);const root='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(config.calendarId??'primary')+'/events';const url=root+'/'+eventId;const found=await google(url+'?fields='+calendarIdentityFields+',etag,start,end'+(operation==='upsert'?',reminders':''));
    if(found.ok)requireNoGuests(found.json,409);
    if(found.ok&&!calendarIdentityMatches(found.json,eventId,id,operation==='delete'))throw new TrainingError('האירוע ביומן אינו תואם לתור. נדרשת בדיקה ידנית.',409);
    if(!found.ok&&![404,410].includes(found.status))throw calendarProviderError(found.status);
    const stillAuthorized=await db.prepare("SELECT id FROM google_calendar_connection WHERE "+lease).bind(...leaseArgs()).first();if(!stillAuthorized)throw new TrainingError('חיבור היומן השתנה במהלך הסנכרון. נדרש ניסיון חוזר.',409);
    await authorize?.();let result:{ok:boolean;status:number;json:Json}|null=null;
    const payload=operation==='delete'?null:calendarPayload(a!,eventId);
    if(!payload){
     if(found.ok&&found.json.status!=='cancelled'){
      result=await google(url+'?sendUpdates=none',{method:'DELETE',headers:calendarVersionHeaders(found.json)});
      if([404,410].includes(result.status))result={...result,ok:true};
     }
    }else{
     if(found.ok){
      // A full replacement erases owner fields omitted by the privacy-limited
      // lookup. Keep those fields and the verified identity markers on Google.
      includeOwnerReminders(payload.reminders,found.json.reminders);
      const {summary,description,start,end,visibility,status,transparency,reminders}=payload;
      const body=JSON.stringify({summary,description,start,end,visibility,status,transparency,reminders});
      result=await google(url+'?sendUpdates=none&fields=id',{method:'PATCH',headers:calendarVersionHeaders(found.json),body});
     }else{
      result=await google(root+'?sendUpdates=none',{method:'POST',body:JSON.stringify(payload)});
     }
    }
    if(result?.status===412)throw new TrainingError('האירוע השתנה ב־Google Calendar. בדקו אותו לפני סנכרון חוזר.',409);
    if(result&&!result.ok)throw calendarProviderError(result.status);
    if(task.operation==='upsert'&&result?.json.id!==eventId)throw new TrainingError('Google לא החזיר אישור אירוע תואם. יש לנסות שוב.',502);
    const fields=operation==='delete'?calendarIdentityFields:calendarIdentityFields+',visibility,transparency,endTimeUnspecified,start,end,reminders';
    const receipt=await google(url+'?fields='+fields);
    if(receipt.ok)requireNoGuests(receipt.json,502);
    if(!payload){
     // An event 404 can also mean the entire calendar is inaccessible.
     // Without a deletion receipt, check visibility without requesting any items.
     if(receipt.status===404&&(found.status===404||result?.status===404)){
      await authorize?.();
      const access=await google(root+'?maxResults=1&fields=kind,accessRole');
      if(!access.ok)throw calendarProviderError(access.status);
      if(access.json?.kind!=='calendar#events'||(access.json.accessRole!=='owner'&&access.json.accessRole!=='writer'))
       throw new TrainingError('ביטול האירוע טרם אומת ב־Google.',502);
     }
     if(![404,410].includes(receipt.status)&&!(receipt.ok&&receipt.json?.status==='cancelled'&&calendarIdentityMatches(receipt.json,eventId,id,true)))
      throw new TrainingError('ביטול האירוע טרם אומת ב־Google.',502);
    }
    else{const expected=payload,actual=receipt.json;
     if(!receipt.ok||!calendarIdentityMatches(actual,eventId,id,false))throw new TrainingError('שמירת האירוע והמועד טרם אומתה ב־Google. יש לנסות שוב.',502);
     if(actual.visibility!==expected.visibility)throw new TrainingError('לא ניתן לאמת שהאירוע פרטי. בדקו את הגדרות הפרטיות שלו ב־Google Calendar ונסו שוב.',502);
     // Google can return a compatibility end time even for an open-ended
     // event. Omitted flags default to busy and a specified end.
     const busy=actual.transparency===undefined||actual.transparency===expected.transparency;
     const fixedEnd=actual.endTimeUnspecified===undefined||actual.endTimeUnspecified===false;
     if(!busy||!fixedEnd||actual.status!==expected.status||!calendarReminderMatches(actual.reminders,expected.reminders)||
        !calendarTimeMatches(actual.start,expected.start)||!calendarTimeMatches(actual.end,expected.end))throw new TrainingError('שמירת האירוע והמועד טרם אומתה ב־Google. יש לנסות שוב.',502);
    }
    // A request already in transit can still finish. Never stamp its receipt
    // or failure onto a newer operation. The next sync uses the stable event ID.
    await db.prepare(`UPDATE google_calendar_sync SET synced_version=MAX(synced_version,?),event_id=?,
      last_synced_at=?,last_error_code='',last_error=''
      WHERE appointment_id=? AND desired_version=? AND operation=? AND ${ownsLease}`)
     .bind(version,eventId,clock(),id,version,operation,...leaseArgs()).run();
    const current=await db.prepare('SELECT appointment_id FROM google_calendar_sync WHERE appointment_id=? AND desired_version=? AND operation=? AND synced_version>=? AND '+ownsLease)
     .bind(id,version,operation,version,...leaseArgs()).first();
    if(!current)return {status:'pending'};
    await db.prepare("UPDATE google_calendar_connection SET last_error='' WHERE "+lease).bind(...leaseArgs()).run();
    return {status:'synced'};
   }catch(error){
    const message=error instanceof TrainingError?error.message:'הסנכרון לא הושלם. נסו שוב.';
    if(task){
     const failed=await db.prepare(`UPDATE google_calendar_sync SET last_error=?,last_error_code=?
       WHERE appointment_id=? AND desired_version=? AND operation=? AND ${ownsLease} RETURNING appointment_id`)
      .bind(message,calendarErrorCode(error),id,task.desired_version,task.operation,...leaseArgs()).first();
     if(!failed)return {status:'pending'};
    }
    await db.prepare("UPDATE google_calendar_connection SET last_error=? WHERE "+lease).bind(message,...leaseArgs()).run();
    return {status:'error'};
   }finally{await db.prepare("UPDATE google_calendar_connection SET lease_id=NULL,lease_until=NULL WHERE id='tamir' AND lease_id=?").bind(l.id).run();}
  },
 };
}
