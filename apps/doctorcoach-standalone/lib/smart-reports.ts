import {TrainingError,type TrainingSession} from './training.ts';
import {calendarDate,shiftCalendarDay,type CalendarEntry,matchesCalendar} from './training-calendar.ts';
import {israelDay} from './workout-context.ts';
import {completedMuscleSessions} from './completed-muscle-map.ts';
import {assignedDays,workoutDayId} from './workout-days.ts';
import {resistanceGoalItem,goalProgress,romSelector,selectorKey,type PersonalGoal} from './smart-goals.ts';
import {performedCardioSeconds,cardioActivity} from './cardio.ts';
import {recoveryMetrics} from './smart-recovery.ts';
import {exercises} from './content.ts';
import type {WellnessRecord} from './wellness.ts';
export type ReportPeriod='week'|'month'|'year';
export type ReportKind='training'|'rehab';
export type ReportMetric='attendance'|'strength'|'cardio'|'recovery'|'goals'|'rehab';
export const reportMetricKinds=['attendance','strength','cardio','recovery','goals','rehab'] as const;
export type ReportWindow={start:string;end:string;days:number}; // inclusive dates
export type ReportRow={key:string;he:string;en:string;current:number|null;previous:number|null;unit:string;currentCount?:number;previousCount?:number;change:number|null};
export type ReportSection={metric:ReportMetric;rows:ReportRow[];partial:boolean};
export type ReportSeries={key:string;he:string;en:string;points:{day:string;value:number}[]};
export type SmartReport={ownerId:string;viewerId:string;kind:ReportKind;scope:'personal'|'coached'|'clinical';period:ReportPeriod;anchor:string;current:ReportWindow;previous:ReportWindow;generatedAt:string;metrics:ReportMetric[];sections:ReportSection[];strengthSeries:ReportSeries[]};
type Input={sessions:TrainingSession[];wellness:WellnessRecord[];calendar:CalendarEntry[];partialTraining:boolean;partialWellness:boolean};
const days=(start:string,end:string)=>Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
const window=(start:string,end:string):ReportWindow=>({start,end,days:days(start,end)});
const periodStart=(day:string,p:ReportPeriod)=>p==='year'?day.slice(0,4)+'-01-01':p==='month'?day.slice(0,7)+'-01':shiftCalendarDay(day,-new Date(day+'T12:00:00Z').getUTCDay());
const nextStart=(start:string,p:ReportPeriod)=>{if(p==='week')return shiftCalendarDay(start,7);const d=new Date(start+'T12:00:00Z');if(p==='year')d.setUTCFullYear(d.getUTCFullYear()+1);else d.setUTCMonth(d.getUTCMonth()+1);return d.toISOString().slice(0,10);};
export function reportWindows(period:unknown,anchor:unknown,now=new Date()){
 if(!['week','month','year'].includes(String(period)))throw new TrainingError('בחרו תקופה תקינה.');
 const p=period as ReportPeriod,today=israelDay(now.toISOString()),day=calendarDate(anchor??today);
 if(day>today||day<'2000-01-01')throw new TrainingError('בחרו תאריך שאינו בעתיד.');
 const start=periodStart(day,p),end=shiftCalendarDay(nextStart(start,p),-1),current=window(start,end>today?today:end);
 const prevStart=periodStart(shiftCalendarDay(start,-1),p),prevEnd=shiftCalendarDay(start,-1),comparableEnd=shiftCalendarDay(prevStart,current.days-1);
 return {period:p,anchor:day,today,current,previous:window(prevStart,comparableEnd<prevEnd?comparableEnd:prevEnd)};
}
export function reportMetrics(kind:unknown,raw:unknown):{kind:ReportKind;metrics:ReportMetric[]}{
 if(kind!=='training'&&kind!=='rehab')throw new TrainingError('סוג דוח לא תקין.');
 const allowed=kind==='rehab'?['rehab']:['attendance','strength','cardio','recovery','goals'];
 const list=raw==null?allowed:typeof raw==='string'?raw.split(','):[];
 if(!list.length||list.some(k=>!allowed.includes(k))||new Set(list).size!==list.length)throw new TrainingError('יש לבחור מדדים מתאימים לדוח.');
 return {kind,metrics:list as ReportMetric[]};
}
const catalog=new Map(exercises.map(e=>[e.id,e]));
const valid=(x:unknown,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=max;
const mean=(v:number[])=>v.length?v.reduce((a,b)=>a+b,0)/v.length:null;
const eligible=(data:Input,w:ReportWindow,now:string)=>completedMuscleSessions(data.sessions).filter(({session,day})=>{const at=session.retrospective?session.retrospective.performedAt:session.finishedAt;return day>=w.start&&day<=w.end&&(session.retrospective||!!session.finishedAt)&&(!at||Number.isFinite(Date.parse(at))&&Date.parse(at)<=Date.parse(now));});
const inWindow=(day:string,w:ReportWindow)=>day>=w.start&&day<=w.end;
type MetricRow={he:string;en:string;unit:string;value:number|null;count?:number};
type Values=Map<string,MetricRow>;
function readPeriod(input:Input,w:ReportWindow,scope:SmartReport['scope'],today:string,now:string,metrics:ReportMetric[]){
 const sessions=eligible(input,w,now),records=input.wellness.filter(r=>inWindow(r.day,w)),output=new Map<ReportMetric,Values>(),strengthSeries=new Map<string,ReportSeries>();
 const add=(metric:ReportMetric,key:string,row:MetricRow)=>{let m=output.get(metric);if(!m){m=new Map();output.set(metric,m);}m.set(key,row);};
 const work=(s:TrainingSession)=>s.items.some(i=>i.cardio?scope==='personal'&&i.cardioResult?.status==='completed':i.results.some(r=>r.done===true));
 if(metrics.includes('attendance')){
  const finished=sessions.filter(({session})=>work(session));
  const actual=finished.map(({session:s,day})=>({id:s.id,day,dayId:s.retrospective?.source==='free'||assignedDays(s.items).length!==1?null:workoutDayId(s.items[0]),planMode:s.planMode??'legacy',programId:s.programId??null}));
  const scheduled=input.calendar.filter(e=>e.kind==='workout'&&e.day<today&&inWindow(e.day,w));
  const matched=scheduled.filter(e=>actual.some(a=>matchesCalendar(e,a))).length;
  add('attendance','workouts',{he:'אימונים מתועדים',en:'Recorded workouts',unit:'count',value:finished.length});
  add('attendance','planned',{he:'אימונים מתוכננים שחלף מועדם',en:'Elapsed scheduled workouts',unit:'count',value:scheduled.length});
  add('attendance','matched',{he:'מתוכננים שתועדו',en:'Scheduled workouts recorded',unit:'count',value:matched});
  add('attendance','unrecorded',{he:'מתוכננים שלא תועדו',en:'Scheduled workouts not recorded',unit:'count',value:input.partialTraining?null:scheduled.length-matched});
 }
 if(metrics.includes('strength')){
  let sets=0;
  for(const {session:s,day} of sessions)for(const i of s.items){
   if(i.cardio||!resistanceGoalItem(i)||(i.side??'both')!=='both')continue;
   const results=i.results.filter(r=>r.done===true);sets+=results.length;
   const loads=results.filter(r=>valid(r.weight,1000)&&r.weight!>0&&valid(r.amount,100)&&r.amount!>=1).map(r=>r.weight!);if(!loads.length)continue;
   const e=catalog.get(i.exerciseId),he=i.customExercise?.name??e?.name??i.name,en=i.customExercise?.en??e?.en??i.name;
   const top=Math.max(...loads),old=output.get('strength')?.get(i.exerciseId);
   add('strength',i.exerciseId,{he,en,unit:'kg',value:Math.max(old?.value??0,top),count:(old?.count??0)+loads.length});
   const series=strengthSeries.get(i.exerciseId)??{key:i.exerciseId,he,en,points:[]};const prior=series.points.find(p=>p.day===day);if(prior)prior.value=Math.max(prior.value,top);else series.points.push({day,value:top});strengthSeries.set(i.exerciseId,series);
  }
  add('strength','sets',{he:'סטים מתועדים בתרגילי כוח עם עומס כולל',en:'Recorded total-load resistance sets',unit:'count',value:sets});
 }
 if(metrics.includes('cardio')){
  const selected=sessions.flatMap(({session})=>session.items.filter(i=>i.cardio&&cardioActivity(i.cardio.activityId)&&i.cardioResult?.status==='completed'));
  const times=selected.map(i=>performedCardioSeconds(i.cardioResult!)).filter((n):n is number=>valid(n,86400)),distances=selected.map(i=>i.cardioResult!.metrics.distanceMeters).filter((n):n is number=>valid(n,1000000));
  add('cardio','activities',{he:'פעילויות אירוביות מתועדות',en:'Recorded cardio activities',unit:'count',value:selected.length});
  add('cardio','minutes',{he:'משך אירובי מדווח',en:'Reported cardio duration',unit:'min',value:times.length?times.reduce((a,b)=>a+b,0)/60:null,count:times.length});
  add('cardio','distance',{he:'מרחק אירובי מדווח',en:'Reported cardio distance',unit:'m',value:distances.length?distances.reduce((a,b)=>a+b,0):null,count:distances.length});
 }
 if(metrics.includes('recovery')){
  const latest=new Map<string,WellnessRecord>();for(const r of records.filter(r=>r.kind==='readiness')){const old=latest.get(r.day);if(!old||r.version>old.version||r.version===old.version&&r.updatedAt>old.updatedAt)latest.set(r.day,r);}
  for(const m of recoveryMetrics){const values=[...latest.values()].map(r=>r.data[m.key]).filter((n):n is number=>valid(n,m.max));add('recovery',m.key,{he:m.he,en:m.en,unit:m.key==='sleep'?'h':'score',value:mean(values),count:values.length});}
 }
 if(metrics.includes('rehab')){
  const groups=new Map<string,WellnessRecord[]>();for(const r of records.filter(r=>r.kind==='rehab')){const key=selectorKey(romSelector(r));groups.set(key,[...(groups.get(key)??[]),r]);}
  for(const [key,rs] of groups){
   const sel=romSelector(rs[0]),name=[sel.region,sel.side,sel.motion,sel.response,sel.episodeId?'#'+sel.episodeId.slice(0,6):''].filter(Boolean).join(' · ');
   for(const [metric,he,en,unit,max] of [['rom','טווח תנועה','ROM','deg',360],['pain','כאב מדווח','Reported pain','score',10],['functionScore','תפקוד מדווח','Reported function','score',10]] as const){
    const values=rs.map(r=>r.data[metric]).filter((n):n is number=>valid(n,max));
    if(values.length)add('rehab',key+':'+metric,{he:he+' · '+name,en:en+' · '+name,unit,value:mean(values),count:values.length});
   }
  }
 }
 return {output,strengthSeries};
}
export function buildSmartReport(input:Input,meta:Omit<SmartReport,'sections'|'strengthSeries'>,today:string,goalDefinitions:PersonalGoal[]=[],goalSessions?:TrainingSession[],goalRecords?:WellnessRecord[],goalPartial=false){
 const current=readPeriod(input,meta.current,meta.scope,today,meta.generatedAt,meta.metrics),previous=readPeriod(input,meta.previous,meta.scope,today,meta.generatedAt,meta.metrics);
 const sections:ReportSection[]=meta.metrics.map(metric=>{
  if(metric==='goals'){
   const relevant=goalDefinitions.filter(g=>g.status==='active'&&g.startDay<=meta.current.end&&g.endDay>=meta.current.start);
   const results=relevant.map(g=>goalProgress(g,goalSessions??input.sessions,goalRecords??input.wellness,meta.current.end,goalPartial,meta.generatedAt));
   const reached=results.filter(r=>r.achievementDay&&inWindow(r.achievementDay,meta.current)).length;
   return {metric,partial:goalPartial,rows:[{key:'active',he:'יעדים קיימים החופפים לתקופה',en:'Current goals overlapping period',current:relevant.length,previous:null,change:null,unit:'count'},{key:'reached',he:'יעדים שהושגו בתקופה לפי תיעוד',en:'Goals reached in period from records',current:reached,previous:null,change:null,unit:'count'}]};
  }
  const a=current.output.get(metric)??new Map<string,MetricRow>(),b=previous.output.get(metric)??new Map<string,MetricRow>();
  const partial=metric==='recovery'||metric==='rehab'?input.partialWellness:input.partialTraining;
  const keys=[...new Set([...a.keys(),...b.keys()])].sort((x,y)=>metric==='strength'?(x==='sets'?-1:y==='sets'?1:(a.get(y)?.count??0)-(a.get(x)?.count??0)):0);
  const selected=keys.slice(0,metric==='strength'?13:metric==='rehab'?36:100);
  return {metric,partial:partial||keys.length>selected.length,rows:selected.map(key=>{const x=a.get(key),y=b.get(key),r=(x??y)!,cv=x?.value??null,pv=y?.value??null;return {key,he:r.he,en:r.en,current:cv,previous:pv,unit:r.unit,currentCount:x?.count,previousCount:y?.count,change:!partial&&meta.current.days===meta.previous.days&&cv!==null&&pv!==null&&(metric!=='cardio'||key==='activities'||x?.count===a.get('activities')?.value&&y?.count===b.get('activities')?.value)?cv-pv:null};})};
 });
 const strengthSeries=[...current.strengthSeries.values()].sort((a,b)=>b.points.length-a.points.length).slice(0,3).map(s=>({...s,points:s.points.sort((a,b)=>a.day.localeCompare(b.day))}));
 return {...meta,sections,strengthSeries};
}
