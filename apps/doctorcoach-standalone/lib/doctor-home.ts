import {israelDay} from './workout-context.ts';
import type {StaffActivity} from './staff-activity.ts';

// Only the verified account response selects the clinical landing page.
export function doctorHomeEnabled(account:{access:string;careRole?:string|null}){
 return (account.access==='staff'||account.access==='member')&&account.careRole==='clinician';
}
export function doctorInitialDestination(hash:string,account:{access:string;careRole?:string|null}){
 if(hash&&hash!=='#launch')return null;
 return doctorHomeEnabled(account)?'dashboard':hash==='#launch'?'plan':null;
}
type AppointmentSummary={id:string;state:string;startsAt:string|null};
type ClientSummary={appointments:AppointmentSummary[];activity?:StaffActivity|null};
export function doctorHomeCounts(clients:ClientSummary[],now=new Date()){
 const day=israelDay(now.toISOString()),appointments=new Set<string>();
 let pending=0,visibleReports=0;
 for(const client of clients){
  for(const a of client.appointments)if(a.state==='scheduled'&&a.startsAt&&Number.isFinite(Date.parse(a.startsAt))&&israelDay(a.startsAt)===day)appointments.add(a.id);
  if(client.activity){visibleReports++;pending+=client.activity.pendingCheckins;}
 }
 return {today:appointments.size,pendingReports:clients.length&&!visibleReports?null:pending,partialReports:visibleReports<clients.length};
}
