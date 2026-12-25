import {hasTotalLoad,hasExternalResistance} from './load-units.ts';
import {workoutSection} from './workout-sections.ts';
import {estimated1RM,exerciseVariantKey} from './training.ts';
import type {TrainingSession} from './training.ts';
import {mayBeLatest,workoutOrder} from './workout-order.ts';
import {setEstimated1RM} from './set-load.ts';

export type EstimateMethod='effort'|'reps';
export function performancePoints(history:TrainingSession[],exerciseId:string,method:EstimateMethod='effort'){
 return performanceReport(history,exerciseId,method).points;
}
export function performanceReport(history:TrainingSession[],exerciseId:string,method:EstimateMethod='effort'){
 const {entries,ambiguous}=workoutOrder(history.filter(s=>s.status==='completed'&&s.items.some(i=>i.exerciseId===exerciseId)));
 const latest=ambiguous?null:entries[0]?.session??null;
 const ambiguousPainIncrease=ambiguous&&entries.some(entry=>{
  const s=entry.session;
  return (entry.day===entries[0].day||mayBeLatest(entries[0],entry))&&s.before!==null&&s.after!==null&&s.after>s.before;
 });
 const measured=new Set<string>();
 const points=entries.reverse().flatMap(({session,at})=>{
  const items=session.items.filter(item=>!item.cardio&&hasTotalLoad(item)&&item.exerciseId===exerciseId&&item.unit==='reps'&&workoutSection(item)==='main');
  if(!items.length)return [];
  const sets=items.flatMap(item=>item.results).filter(set=>set.done);
  // A session can contain several sides or variants. Only an earlier session
  // with an estimate for the winning variant can establish its baseline.
  const estimates=(items.every(hasExternalResistance)?items:[]).flatMap(item=>{
   const variant=exerciseVariantKey(item);
   return item.results.filter(set=>set.done).flatMap(set=>{
    const value=method==='effort'?setEstimated1RM(set,'reps'):estimated1RM(set.weight,set.amount);
    return value===null?[]:[{variant,value}];
   });
  });
  const e1rm=estimates.length?Math.max(...estimates.map(e=>e.value)):null;
  const comparable=estimates.some(e=>e.value===e1rm&&measured.has(e.variant));
  for(const e of estimates)measured.add(e.variant);
  const weights=sets.map(set=>set.weight).filter((weight):weight is number=>weight!==null&&Number.isFinite(weight)&&weight>0&&weight<=1000);
  // Keep missing estimates as gaps; never substitute a different formula silently.
  return [{id:session.id,at,isLatest:session===latest,e1rm,...(session===latest&&!comparable?{comparable:false}:{}),weight:weights.length?Math.max(...weights):null}];
 });
 return {points,latest,ambiguous,ambiguousPainIncrease};
}
export function performanceSummary(points:ReturnType<typeof performancePoints>){
 const estimates=points.map(p=>p.e1rm).filter((n):n is number=>n!==null);
 const end=points.at(-1);
 const last=end?.isLatest===false?null:end?.e1rm??null;
 const previous=points.slice(0,-1).map(p=>p.e1rm).filter((n):n is number=>n!==null);
 return {best:estimates.length?Math.max(...estimates):null,last,isPr:end?.comparable!==false&&last!==null&&previous.length>0&&last>Math.max(...previous)};
}
