import {TrainingError} from './training.ts';
export const INVALID_LOCAL_DAY_WINDOW='Invalid local day window';
export const ACTIVITY_SOURCE_READ_CONFLICT='Activity source changed during read';
export type ActivityPlatform='healthkit'|'health_connect';
export type ActivityDay={date:string;timezone:string;startAt:string;endAt:string;steps:number|null;observedAt:string;partial:boolean;method:'healthkit_cumulative'|'health_connect_aggregate'|'shortcut_daily_total';provenance:string[];boundaryChange?:boolean};
export type ActivityShare={coachEmail:string;steps:boolean;cardio:boolean;heartRate:boolean;version:number};
export type ActivityFeed={accountScope:string;collectionAllowed?:boolean;connection:{id:string;platform:ActivityPlatform|'apple_shortcuts';status:string;timezone:string;lastSyncAt:string|null;version:number;generation:string;revision:number}|null;days:ActivityDay[];goal:{dailyTarget:number|null;weeklyTarget:number|null;version:number}|null;shares:ActivityShare[];goals?:{dailyTarget:number|null;weeklyTarget:number|null;effectiveAt:string;version:number}[];summary:{today:number|null;weeklyAverage:number|null;observedDays:number}};
export function fail(message:string,status=400):never{throw new TrainingError(message,status);}
export function record(p:unknown):Record<string,unknown>{if(!p||typeof p!=='object'||Array.isArray(p))return fail('Invalid activity request');return p as Record<string,unknown>;}
export function integer(n:unknown,min=0,max=1000000):number{if(typeof n!=='number'||!Number.isSafeInteger(n)||n<min||n>max)return fail('Invalid activity number/revision');return n;}
export function timezone(v:unknown):string{if(typeof v!=='string'||v.length>100)return fail('Invalid timezone');try{new Intl.DateTimeFormat('en',{timeZone:v});return v;}catch{return fail('Invalid timezone');}}
export function localDate(time:number,zone:string){return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(time);}
// A civil day begins at the first actual local instant, not necessarily
// 00:00. Midnight gaps (e.g. Santiago) and skipped dates (e.g. Apia) are
// valid. Check the adjacent instants rather than accepting arbitrary hour
// offsets; a second occurrence of midnight inside the same date is invalid.
// Retain the existing 20–28h safety envelope for unusual historical shifts.
function firstDateBoundary(date:string,zone:string,at:number){
 if(localDate(at,zone)!==date||localDate(at-1,zone)>=date)return false;
 // Some historical folds actually return to the preceding date (rather
 // than repeat 00:00 within the same date). Inspect the previous civil
 // offset too: if it gives an earlier real midnight, this is the later
 // occurrence. This keeps canonical windows anchored at the first start.
 const earlier=at-12*3600000;
 const offsetName=new Intl.DateTimeFormat('en',{timeZone:zone,timeZoneName:'longOffset'})
    .formatToParts(earlier).find(p=>p.type==='timeZoneName')?.value;
 const offset=/^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(offsetName??'');
 if(offsetName!=='GMT'&&!offset)return false;
 const offsetSeconds=offset?(offset[1]==='-'?-1:1)*(Number(offset[2])*3600+Number(offset[3])*60+Number(offset[4]??0)):0;
 const priorMidnight=Date.parse(date+'T00:00:00.000Z')-offsetSeconds*1000;
 return priorMidnight>=at||localDate(priorMidnight,zone)!==date;
}
function validDayWindow(date:string,zone:string,start:number,end:number){
 if(start%1000||end%1000||end-start<20*3600000||end-start>28*3600000)return false;
 if(!firstDateBoundary(date,zone,start)||localDate(end-1,zone)!==date)return false;
 const midnight=Date.parse(date+'T00:00:00.000Z');
 const endDate=localDate(end,zone);
 // A full date may be skipped at the international date line. The
 // immediately adjacent instants above prove a real calendar boundary.
 return firstDateBoundary(endDate,zone,end)&&[1,2].some(days=>endDate===new Date(midnight+days*86400000).toISOString().slice(0,10));
}
export function parseDays(value:unknown,platform:ActivityPlatform):ActivityDay[]{if(!Array.isArray(value)||value.length<1||value.length>35)return fail('Expected 1–35 activity days');const keys=new Set<string>();return value.map(raw=>{const p=record(raw),zone=timezone(p.timezone);if(Object.keys(p).some(k=>!['date','timezone','startAt','endAt','steps','observedAt','partial','method','provenance'].includes(k)))return fail('Unexpected activity fields');if(typeof p.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.date))return fail('Invalid activity date');const times=['startAt','endAt','observedAt'].map(k=>{if(typeof p[k]!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(p[k] as string))return fail('Invalid activity timestamp');const n=Date.parse(p[k] as string);if(!Number.isFinite(n))return fail('Invalid timestamp');return n;});const [start,end,observed]=times;if(!validDayWindow(p.date,zone,start,end))return fail(INVALID_LOCAL_DAY_WINDOW);if(typeof p.partial!=='boolean'||observed<start||observed>Date.now()+300000||!p.partial&&observed<end||p.partial&&observed>=end)return fail('Invalid observation coverage');const method:ActivityDay['method']=platform==='healthkit'?'healthkit_cumulative':'health_connect_aggregate';if(p.method!==method||!Array.isArray(p.provenance)||p.provenance.length<1||p.provenance.length>20||p.provenance.some(v=>typeof v!=='string'||v.length<1||v.length>200))return fail('Invalid platform provenance');const key=p.date;if(keys.has(key))return fail('Duplicate local reporting date');keys.add(key);return {date:p.date,timezone:zone,startAt:p.startAt as string,endAt:p.endAt as string,steps:p.steps===null?null:integer(p.steps),observedAt:p.observedAt as string,partial:p.partial,method,provenance:p.provenance as string[]};}).sort((a,b)=>a.date.localeCompare(b.date));}

// An explicitly reported native observation has one captured zone and at
// most seven civil-date labels. The native window zone, not the browser's
// current default, controls the reporting date. The parser has already
// sorted and validated each day; elapsed hours are deliberately not used.
export function requireNativeReportingWindow(days:ActivityDay[],zone:string){
 if(!days.length||days.length>7||days.some(d=>d.timezone!==zone)||
    Date.parse(days[days.length-1].date)-Date.parse(days[0].date)>6*86400000)
  fail('Invalid native steps reporting window');
}
