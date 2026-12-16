import type {TrainingSession} from './training.ts';
import {israelDay} from './workout-context.ts';

function occurrence(session:TrainingSession){
 const retro=session.retrospective;
 // A date-only entry may be stored at local midnight. That is not its start time.
 const raw=retro?retro.performedAt:session.finishedAt??session.startedAt;
 const iso=raw?.replace(' ','T');
 const at=iso&&/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(iso)?iso+'Z':iso;
 const stamp=at?Date.parse(at):NaN;
 const day=retro?.date??(Number.isFinite(stamp)?israelDay(at!):'');
 const ms=at&&at.includes('T')&&Number.isFinite(stamp)?stamp:null;
 return {session,day,ms,at:ms===null?day:at!};
}

/** Newest first. IDs stabilize rendering only. Never let a display tie-break
 * select part of a group whose order is unknown. */
export function workoutOrder(history:TrainingSession[],count=1){
 const entries=history.map(occurrence).sort((a,b)=>
  b.day.localeCompare(a.day)||(b.ms??Number.MIN_SAFE_INTEGER)-(a.ms??Number.MIN_SAFE_INTEGER)||a.session.id.localeCompare(b.session.id));
 const boundary=entries[count-1],next=entries[count];
 const ambiguous=entries.some(e=>!e.day)||!!(boundary&&next&&boundary.day===next.day&&
  (boundary.ms===next.ms||entries.some(e=>e.day===boundary.day&&e.ms===null)));
 return {entries,ambiguous};
}
