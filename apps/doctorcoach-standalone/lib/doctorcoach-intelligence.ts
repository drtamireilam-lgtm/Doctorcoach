import {recoveryReadiness,recoveryEffort,recoveryDeloadReviews} from './smart-recovery.ts';
import {progressDashboard} from './progress-dashboard.ts';
import {progressMeasurementKey} from './progress-measurements.ts';
import {israelDay} from './workout-context.ts';
import {completedMuscleSessions} from './completed-muscle-map.ts';
import {recoveryHref} from './recovery-navigation.ts';
import {shiftCalendarDay} from './training-calendar.ts';
import type {TrainingFeed} from './training.ts';
import type {WellnessBundle,WellnessRecord} from './wellness.ts';

/** Personal-only, explanatory view of existing recorded data. No medical risk
 * score, training clearance, program mutation or network request. */
export function personalIntelligence(feed:TrainingFeed,wellness:WellnessBundle|null,now=new Date()){
 const today=israelDay(now.toISOString()),owned=!!feed.ownerId&&wellness?.self===true&&wellness.ownerId===feed.ownerId;
 const records=owned?wellness!.records:[],readiness=owned?recoveryReadiness(records,today):null;
 const effort=recoveryEffort(feed.history,today,now.toISOString()).recent;
 const progress=progressDashboard(feed.history,feed.stats.total,7,now);
 const reviews=recoveryDeloadReviews(feed.history,today).slice(0,3);
 // Compare only the same explicitly linked injury, region, side, motion and
 // timing, and never compare two entries from the same day.
 const groups=new Map<string,Map<string,WellnessRecord>>();
 for(const record of records){
  const d=record.data;
  if(record.kind!=='rehab'||record.day<shiftCalendarDay(today,-13)||record.day>today||!/^\d{4}-\d{2}-\d{2}$/.test(record.day)||!Number.isFinite(Date.parse(record.day))||new Date(record.day+'T12:00:00Z').toISOString().slice(0,10)!==record.day||typeof d.pain!=='number'||!Number.isFinite(d.pain)||d.pain<0||d.pain>10||![d.episodeId,d.region,d.side,d.motion,d.response].every(v=>typeof v==='string'&&v.trim()))continue;
  const key=progressMeasurementKey(record),group=groups.get(key)??new Map<string,WellnessRecord>(),previous=group.get(record.day);
  if(!previous||record.updatedAt>previous.updatedAt)group.set(record.day,record);groups.set(key,group);
 }
 const painChanges=[...groups.values()].flatMap(group=>{
  const [latest,prior]=[...group.values()].sort((a,b)=>b.day.localeCompare(a.day));
  return latest&&prior&&Number(latest.data.pain)>Number(prior.data.pain)?[{region:String(latest.data.region),side:String(latest.data.side),motion:String(latest.data.motion),previous:Number(prior.data.pain),latest:Number(latest.data.pain),from:prior.day,to:latest.day,recordId:latest.id,episodeId:String(latest.data.episodeId)}]:[];
 }).sort((a,b)=>b.to.localeCompare(a.to)).slice(0,3);
 const latestWorkout=completedMuscleSessions(feed.history).find(({session,day})=>day>=progress.start&&day<=today&&!!(session.retrospective?.performedAt??session.finishedAt)&&Date.parse(session.retrospective?.performedAt??session.finishedAt!)<=now.getTime());
 return {today,start:progress.start,latestWorkoutId:latestWorkout?.session.id??null,wellnessAvailable:owned,readiness,effort,workouts:progress.currentComplete?progress.workouts:null,workoutChange:progress.workoutChange,records:feed.stats.total<=progress.availableSessions?progress.recordCount:null,trends:progress.cards.filter(c=>c.estimateChange!==null).slice(0,3).map(c=>({key:c.key,exerciseId:c.exerciseId,name:c.name,change:c.estimateChange,previous:c.previousEstimate,current:c.estimate})),reviews,painChanges};
}

export type IntelligenceAction={kind:'pain'|'performance'|'readiness'|'workout'|'history';label?:string;href?:string;sessionId?:string};
/** Stable, evidence-based navigation only. Never prescribe or infer medical urgency. */
export function intelligenceActions(report:ReturnType<typeof personalIntelligence>):IntelligenceAction[]{
 const actions:IntelligenceAction[]=[];
 for(const p of report.painChanges)actions.push({kind:'pain',label:[p.region,p.side,p.motion].join(' · '),href:recoveryHref({tab:'rehab',from:'history',episodeId:p.episodeId,recordId:p.recordId})});
 if(report.reviews.length||report.trends.length||report.effort.paired>0)actions.push({kind:'performance'});
 if(!report.wellnessAvailable||!report.readiness?.points.some(p=>p.day===report.today&&p.energy!==null&&p.sleep!==null))actions.push({kind:'readiness'});
 if(report.latestWorkoutId)actions.push({kind:'workout',sessionId:report.latestWorkoutId});
 else actions.push({kind:'history'});
 return actions;
}
