import type {SessionExercise,TrainingSession} from './training.ts';
import {israelDay} from './workout-context.ts';

export function workoutOccurrence(session:TrainingSession,start=false){
 const retro=session.retrospective;
 // A date-only entry may be stored at local midnight. That is not its start time.
 const raw=retro?retro.performedAt:(start?session.startedAt:session.finishedAt??session.startedAt);
 const iso=raw?.replace(' ','T');
 const at=iso&&/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(iso)?iso+'Z':iso;
 const stamp=at?Date.parse(at):NaN;
 const day=retro?.date??(Number.isFinite(stamp)?israelDay(at!):'');
 const ms=at&&at.includes('T')&&Number.isFinite(stamp)?stamp:null;
 return {session,day,ms,at:ms===null?day:at!};
}

// A late entry supplies a performance time, not the time of each set.
// An exercise inside a live workout can have been performed on either
// side of that instant. Never infer the order from the upload time.
export function retrospectiveDuring(live:TrainingSession,entry:TrainingSession){
 if(!entry.retrospective||live.retrospective||live.status!=='completed'||!live.startedAt||!live.finishedAt)return false;
 const start=workoutOccurrence(live,true),end=workoutOccurrence(live),at=workoutOccurrence(entry);
 if(at.ms===null)return at.day>=start.day&&at.day<=end.day;
 return start.ms!==null&&end.ms!==null&&start.ms<=at.ms&&at.ms<=end.ms;
}

/** Newest first. IDs stabilize rendering only. Never let a display tie-break
 * select part of a group whose order is unknown. */
export function workoutOrder(history:TrainingSession[],count=1){
 const entries=history.map(s=>workoutOccurrence(s)).sort(newestFirst);
 return {entries,ambiguous:unknownOrder(entries,count)};
}

type Occurrence=ReturnType<typeof workoutOccurrence>;
function newestFirst(a:Occurrence,b:Occurrence){
 return b.day.localeCompare(a.day)||(b.ms??Number.MIN_SAFE_INTEGER)-(a.ms??Number.MIN_SAFE_INTEGER)||a.session.id.localeCompare(b.session.id);
}
export function mayBeLatest(latest:Occurrence,entry:Occurrence){
 return !entry.day||(entry.day===latest.day&&(entry.ms===null||entry.ms===latest.ms))||
  retrospectiveDuring(latest.session,entry.session);
}
function unknownOrder(entries:Occurrence[],count:number){
 const boundary=entries[count-1],next=entries[count];
 if(entries.some(e=>!e.day))return true;
 if(!boundary||!next)return false;
 if(boundary.day===next.day&&(boundary.ms===next.ms||entries.some(e=>e.day===boundary.day&&e.ms===null)))return true;
 // An overlap only matters when it crosses the selection boundary.
 const selected=entries.slice(0,count);
 return entries.slice(count).some(e=>e.session.retrospective&&selected.some(s=>retrospectiveDuring(s.session,e.session)));
}

/** Sort once per summary. A conflict with the current workout prevents a
 * record claim. Ties among earlier workouts only prevent a last-set delta. */
export function workoutHistoryBefore(current:TrainingSession,history:TrainingSession[]){
 const start=workoutOccurrence(current,true);
 const end=current.status==='completed'?workoutOccurrence(current):start;
 const previous:Occurrence[]=[],uncertain:TrainingSession[]=[];
 for(const s of history){
  if(s.id===current.id||s.status!=='completed'||!s.finishedAt||s.programId!==current.programId||s.planMode!==current.planMode)continue;
  const prior=workoutOccurrence(s);
  if(!prior.day||!start.day)continue;
  if(retrospectiveDuring(current,s)||retrospectiveDuring(s,current)||
   (prior.day>=start.day&&prior.day<=end.day&&(prior.ms===null||start.ms===null||prior.ms===end.ms))){
   uncertain.push(s);
  }else if(prior.day<start.day||(prior.day===start.day&&prior.ms!==null&&start.ms!==null&&prior.ms<=start.ms)){
   previous.push(prior);
  }
 }
 previous.sort(newestFirst);
 return function matching(matches:(item:SessionExercise)=>boolean){
  if(uncertain.some(s=>s.items.some(matches)))return {entries:[],orderUnknown:true};
  const entries=previous.flatMap(entry=>{
   const item=entry.session.items.find(matches);
   return item?[{...entry,item}]:[];
  });
  return {entries,orderUnknown:unknownOrder(entries,1)};
 };
}
