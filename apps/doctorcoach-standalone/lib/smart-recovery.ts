import {israelDay} from './workout-context.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import {completedMuscleSessions} from './completed-muscle-map.ts';
import {exerciseOccurrenceKey,targetRpeForSet,type PlanItem,type TrainingSession} from './training.ts';
import {workoutDayId} from './workout-days.ts';
import {workoutSection} from './workout-sections.ts';
import {isRecordedRpe} from './effort.ts';
import {trainingDeloadSignal} from './training-deload.ts';

export const recoveryMetrics=[
 {key:'sleep',he:'שעות שינה',en:'Sleep hours',max:24},
 {key:'energy',he:'אנרגיה',en:'Energy',max:10},
 {key:'stress',he:'עומס מורגש',en:'Perceived stress',max:10},
 {key:'sleepQuality',he:'איכות שינה',en:'Sleep quality',max:10},
 {key:'recovery',he:'התאוששות נתפסת',en:'Perceived recovery',max:10},
 {key:'soreness',he:'כאבי שרירים',en:'Muscle soreness',max:10},
 {key:'fatigue',he:'עייפות',en:'Fatigue',max:10},
] as const;
export type RecoveryMetric=typeof recoveryMetrics[number]['key'];
export type ReadinessDay={day:string;data:Partial<Record<RecoveryMetric,unknown>>};
type ReadinessInput=ReadinessDay&{kind?:string;version?:number;updatedAt?:string};
export type RecoveryMetricSummary={latest:number|null;latestDay:string|null;recent:number|null;previous:number|null;recentDays:number;previousDays:number;change:number|null};
export const recoveryRange=(today:string)=>({start:shiftCalendarDay(today,-13),middle:shiftCalendarDay(today,-6),end:today});
const validDay=(d:string)=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
const mean=(values:number[])=>values.length?values.reduce((sum,n)=>sum+n,0)/values.length:null;
const value=(v:unknown,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
/** Self-reported measurements, with missing dates represented as null. No composite health/readiness score. */
export function recoveryReadiness(records:readonly ReadinessInput[],today:string){
 const range=recoveryRange(today),byDay=new Map<string,ReadinessInput>();
 for(const r of records){if((r.kind!==undefined&&r.kind!=='readiness')||!validDay(r.day)||r.day<range.start||r.day>today)continue;const previous=byDay.get(r.day);if(!previous||(r.version??0)>(previous.version??0)||(r.version??0)===(previous.version??0)&&(r.updatedAt??'')>(previous.updatedAt??''))byDay.set(r.day,r);}
 const points=Array.from({length:14},(_,i)=>{const day=shiftCalendarDay(range.start,i),r=byDay.get(day);return {day,...Object.fromEntries(recoveryMetrics.map(m=>[m.key,value(r?.data?.[m.key],m.max)]))} as {day:string}&Record<RecoveryMetric,number|null>;});
 const summary=Object.fromEntries(recoveryMetrics.map(m=>{
  const series=points.filter(p=>p[m.key]!==null),recent=series.filter(p=>p.day>=range.middle).map(p=>p[m.key]!),previous=series.filter(p=>p.day<range.middle).map(p=>p[m.key]!);
  const r=mean(recent),p=mean(previous);
  return [m.key,{latest:series.at(-1)?.[m.key]??null,latestDay:series.at(-1)?.day??null,recent:r,previous:p,recentDays:recent.length,previousDays:previous.length,change:recent.length>=3&&previous.length>=3?r!-p!:null}];
 })) as Record<RecoveryMetric,RecoveryMetricSummary>;
 return {range,points,summary,reportDays:byDay.size};
}
type EffortPoint={day:string;target:number|null;actual:number|null;paired:number;completed:number;above:number};
type EffortTotals={paired:number;completed:number;target:number|null;actual:number|null;above:number};
const empty=()=>({paired:0,completed:0,targetSum:0,actualSum:0,above:0});
type Accumulator=ReturnType<typeof empty>;
const totals=(a:Accumulator):EffortTotals=>({paired:a.paired,completed:a.completed,target:a.paired?a.targetSum/a.paired:null,actual:a.paired?a.actualSum/a.paired:null,above:a.above});
const working=(i:PlanItem)=>i.unit==='reps'&&!i.cardio&&!i.exerciseId.startsWith('cardio:')&&workoutSection(i)==='main';
function samePrescription(item:PlanItem,p:PlanItem){return exerciseOccurrenceKey(item)===exerciseOccurrenceKey(p)&&workoutDayId(item)===workoutDayId(p)&&item.exerciseId===p.exerciseId&&item.unit===p.unit&&(item.side??'both')===(p.side??'both')&&(item.load?.basis??'total')===(p.load?.basis??'total');}
/** Paired original prescribed RPE and saved actual RPE, at the same set index.
 * Missing original targets, changed exercise, added sets and free logs never invent a target.
 * RIR is stored canonically as RPE by the existing training engine. */
export function recoveryEffort(history:readonly TrainingSession[],today:string,now=new Date().toISOString()){
 const range=recoveryRange(today),daily=new Map<string,Accumulator>(),recent=empty(),previous=empty();
 for(const {session,day} of completedMuscleSessions(history)){
  const at=session.retrospective?session.retrospective.performedAt:session.finishedAt;
  if(day<range.start||day>today||at&&(!Number.isFinite(Date.parse(at))||Date.parse(at)>Date.parse(now))||!session.retrospective&&!session.finishedAt)continue;
  const d=daily.get(day)??empty();daily.set(day,d);
  for(const item of session.items){
   if(!working(item)||!Array.isArray(item.results))continue;
   const baseline=session.retrospective?session.retrospective.source==='program'?session.retrospective.prescription?.filter(p=>samePrescription(item,p))??[]:[]:item.prescription&&samePrescription(item,item.prescription)?[item.prescription]:[];
   for(const [i,r] of item.results.entries()){
    if(r?.done!==true)continue;d.completed++;
    if(item.swappedFrom||baseline.length!==1||!working(baseline[0])||i>=baseline[0].sets)continue;
    const target=targetRpeForSet(baseline[0],i),actual=r.actualRpe;
    if(!isRecordedRpe(target)||!isRecordedRpe(actual))continue;
    d.paired++;d.targetSum+=target;d.actualSum+=actual;if(actual>target+.5)d.above++;
   }
  }
 }
 const points:EffortPoint[]=Array.from({length:14},(_,i)=>{const day=shiftCalendarDay(range.start,i),a=daily.get(day)??empty(),group=day>=range.middle?recent:previous;for(const key of ['paired','completed','targetSum','actualSum','above'] as const)group[key]+=a[key];return {day,...totals(a)};});
 return {range,points,recent:totals(recent),previous:totals(previous)};
}
export type RecoveryDeloadReview={exerciseId:string;name:string;dayId:string;kind:'decline'|'plateau';from:string;to:string;workouts:number};
/** Reuse the existing strict comparable-session rule. No dose recommendation. */
export function recoveryDeloadReviews(history:readonly TrainingSession[],today:string,program?:{id:string|null;mode:'self'|'coached'}):RecoveryDeloadReview[]{
 const all=completedMuscleSessions(history),seen=new Set<string>(),out:RecoveryDeloadReview[]=[];
 for(const {session,day} of all){if(day>today||day<shiftCalendarDay(today,-21)||session.retrospective?.source==='free'||program&&(session.programId!==program.id||session.planMode!==program.mode))continue;
  for(const item of session.items){
   const key=JSON.stringify([session.planMode,session.programId,workoutDayId(item),exerciseOccurrenceKey(item)]);
   if(seen.has(key))continue;seen.add(key);
   // The latest available session anchors review; old program versions are not mixed.
   const signal=trainingDeloadSignal(item,session,[...history]);if(!signal)continue;
   out.push({exerciseId:item.exerciseId,name:item.name,dayId:workoutDayId(item),kind:signal.kind,from:signal.evidence[0].day,to:signal.evidence.at(-1)!.day,workouts:signal.evidence.length});
  }
 }
 return out;
}
export type CoachRecoverySummary={effort:EffortTotals;fatigue:RecoveryMetricSummary|null;reportDays:number|null;deloadReview:number|null;historyLimited:boolean};
