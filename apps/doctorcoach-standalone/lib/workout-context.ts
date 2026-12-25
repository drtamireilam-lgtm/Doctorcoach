import type {SessionExercise} from './training.ts';

export function duringPain(items:SessionExercise[]):number|null{
 const values=items.flatMap(item=>[...item.results,...(item.warmupResults??[])]).map(set=>set.painDuring).filter((n):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=10);
 return values.length?Math.max(...values):null;
}
// Stored workout timestamps without an offset are UTC. Normalize before
// parsing so a device's local zone or DST cannot change the recorded instant.
export function workoutTimestamp(raw:string){
 if(typeof raw!=='string')return '';
 const iso=raw.replace(/^(\d{4}-\d{2}-\d{2}) /,'$1T');
 return /^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(iso)?iso+'Z':iso;
}
let dayCalendar:Intl.DateTimeFormat|undefined;
export function israelDay(at:string){
 dayCalendar??=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'});
 return dayCalendar.format(new Date(workoutTimestamp(at)));
}
export function followupDay(finishedAt:string){const day=israelDay(finishedAt);return new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);}
