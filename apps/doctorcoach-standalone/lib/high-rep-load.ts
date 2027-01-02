/** Conservative product heuristic for comparable high-repetition sets, not a
 * validated dose-response or 1RM estimator. RPE is reported, not measured. */
export const supportedEffort=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=6&&n<=10&&Number.isInteger(n*2);
export const highReps=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=11&&n<=35;
export const validWeight=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1000;
export type ComparableSet={done:boolean;amount:number|null;weight:number|null;actualRpe?:number|null};
function comparableAtReps(set:ComparableSet,reps:number){return set.done&&set.amount===reps&&validWeight(set.weight)&&supportedEffort(set.actualRpe);}
export function comparableHighRep(set:ComparableSet,reps:number){return highReps(reps)&&comparableAtReps(set,reps);}
/** Changes in observed effort/performance, not a physiological fatigue diagnosis. */
export function highRepDecline(sets:ComparableSet[],reps:number):boolean{
 return highReps(reps)&&declineAtSameReps(sets,reps);
}
// Converting 95 lb directly or as 19 × 5 lb can differ by one floating
// point step. Compare performance at machine precision, never display precision.
export const samePerformedLoad=(a:number,b:number)=>Math.abs(a-b)<=2*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b));
export function performanceDeclined(previousWeight:number,previousRpe:number,weight:number,rpe:number){
 return samePerformedLoad(previousWeight,weight)?rpe>previousRpe:weight<previousWeight&&rpe>=previousRpe;
}
// Each transition must have a lighter load or higher effort without
// improvement in the other measure. A repeated pair breaks the trend.
export function declineAtSameReps(sets:ComparableSet[],reps:number):boolean{
 if(sets.length!==3||!sets.every(s=>comparableAtReps(s,reps)))return false;
 return sets.slice(1).every((s,i)=>performanceDeclined(sets[i].weight!,sets[i].actualRpe!,s.weight!,s.actualRpe!));
}
/** Same rep count only; no 1RM extrapolation. 21–35 reps cannot suggest an increase.
 * 0.5 RPE deadband and 1.25% per point are intentionally conservative product rules. */
export function highRepRelative(reps:number,actual:number,target:number):number|null{
 if(!highReps(reps)||!supportedEffort(actual)||!supportedEffort(target))return null;
 const gap=target-actual;
 if(Math.abs(gap)<=.5)return 0;
 return Math.max(-.025,Math.min(reps>20?0:.025,gap*.0125));
}
