export const traineeAppointmentPageSize=50;
export type Appointment={id:string;clientId:string;clientName:string;serviceId:string;title:string;provider:string;duration:number;priceAgorot:number;preference:string;state:string;startsAt:string|null;endsAt:string|null;meetingUrl:string;staffNote:string;paymentState:string;paymentReference:string;version:number;createdAt:string;updatedAt:string;feedbackMessage?:string;feedbackRequestedAt?:string|null;feedbackResponse?:string;feedbackRespondedAt?:string|null;calendarStatus?:string;calendarSync?:{eventId:string|null;lastAttempt:string|null;lastSynced:string|null;errorCode:string;error:string;timeZone:string}|null;bookingUrl?:string;paymentUrl?:string;paymentInstructions?:string};
export const appointmentStates:Record<string,string>={requested:'ממתין לתיאום',scheduled:'נקבע',cancel_requested:'בקשת ביטול נשלחה',cancelled:'בוטל',completed:'בוצע',followup:'נדרש מעקב',no_show:'לא התקיים'};
export const paymentStates:Record<string,string>={unpaid:'טרם אושר תשלום',reported:'התשלום דווח — בבדיקת הצוות',confirmed:'התשלום אומת על ידי הצוות',refund_pending:'ממתין לטיפול בהחזר',refunded:'ההחזר אומת על ידי הצוות'};
// Follow-up, completion and no-show all end the scheduled state.
export function canRecordAppointmentOutcome(a:Pick<Appointment,'state'|'endsAt'>,now=Date.now()){
 return a.state==='scheduled'&&!!a.endsAt&&Date.parse(a.endsAt)<=now;
}
export function appointmentDate(value:string,language='he'):string{return new Intl.DateTimeFormat(language==='en'?'en-GB':'he-IL',{timeZone:'Asia/Jerusalem',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));}
// An API appointment or Calendar receipt must identify one instant.
// Validate the civil day before applying the offset. Date.parse alone rolls
// February 30 into March and treats an unzoned time as server-local.
export function appointmentInstant(value:string):number{
 const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(value);
 if(!match)return NaN;
 const day=new Date(match[1]+'T00:00:00Z');
 if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==match[1])return NaN;
 return Date.parse(value);
}
// Resolve a wall-clock time in Israel without relying on the browser's time zone.
// Reject skipped/repeated clock-change times so that no appointment is shifted silently.
export function israelAppointmentTime(value:string):string{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw new Error('יש לבחור תאריך ושעה תקינים.');
 const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const matches=['+02:00','+03:00'].map(offset=>new Date(value+':00'+offset)).filter(d=>Number.isFinite(d.getTime())&&formatter.format(d).replace(' ','T')===value);
 if(matches.length!==1)throw new Error('השעה שנבחרה נמצאת במעבר שעון קיץ/חורף. בחרו שעה אחרת.');
 return matches[0].toISOString();
}
export function calendarEvent(appointment:Appointment):string{if(!appointment.startsAt||!appointment.endsAt||appointment.state!=='scheduled')throw new Error('ניתן לייצא רק מפגש שמועדו אושר.');const stamp=(s:string)=>new Date(s).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//DoctorCoach//Appointments//HE','CALSCALE:GREGORIAN','BEGIN:VEVENT',`UID:${appointment.id}@doctorcoach`,`DTSTAMP:${stamp(new Date().toISOString())}`,`DTSTART:${stamp(appointment.startsAt)}`,`DTEND:${stamp(appointment.endsAt)}`,'SUMMARY:מפגש DoctorCoach',`SEQUENCE:${appointment.version}`,'STATUS:CONFIRMED','BEGIN:VALARM','TRIGGER:-P1D','ACTION:DISPLAY','DESCRIPTION:תזכורת למפגש DoctorCoach','END:VALARM','BEGIN:VALARM','TRIGGER:-PT1H','ACTION:DISPLAY','DESCRIPTION:תזכורת למפגש DoctorCoach','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');}

export type AppointmentMutationResult={appointment:Appointment;calendarSync?:{status:string}};
// A cancelled appointment leaves the active list before Calendar may confirm deletion.
export function unverifiedCalendarCancellation(a:Pick<Appointment,'state'|'provider'|'startsAt'>,status:string|undefined){
 return a.state==='cancelled'&&a.provider==='tamir'&&!!a.startsAt&&status!=='synced'&&status!=='none';
}
export function calendarMutationMessage(result:AppointmentMutationResult,action:string){
 const {appointment,calendarSync}=result;
 if(appointment.provider!=='tamir'||!['schedule','cancel','retryCalendar'].includes(action))return 'פרטי הבקשה עודכנו.';
 const status=calendarSync?.status;
 if(action==='cancel'||(action==='retryCalendar'&&appointment.state==='cancelled')){
  if(status==='synced')return 'הייעוץ בוטל והביטול אומת ב־Google Calendar.';
  if(status==='pending')return 'הייעוץ בוטל באפליקציה. ביטול האירוע ב־Google Calendar עדיין ממתין לאימות.';
  return 'הייעוץ בוטל באפליקציה. ביטול האירוע ב־Google Calendar לא אומת.';
 }
 if(status==='synced')return 'הייעוץ נשמר וסונכרן ל־Google Calendar.';
 if(status==='pending')return 'הייעוץ נשמר. הסנכרון ל־Google Calendar עדיין ממתין.';
 return action==='retryCalendar'?'הסנכרון ל־Google Calendar לא הושלם. הייעוץ נשמר באפליקציה.':'הייעוץ אושר, אך הסנכרון ל-Google Calendar נכשל.';
}

export function calendarMutationFeedback(result:AppointmentMutationResult,action:string){const text=calendarMutationMessage(result,action);return result.appointment.provider==='tamir'&&['schedule','cancel','retryCalendar'].includes(action)&&!['synced','pending'].includes(result.calendarSync?.status??'')?{error:text}:text;}
