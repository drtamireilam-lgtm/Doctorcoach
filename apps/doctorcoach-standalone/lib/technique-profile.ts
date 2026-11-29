import {parseTechniqueSeries,summarizeTechniqueSeries,type TechniqueSeries,type TechniqueMetric} from '../research/powerlifting-judge/src/technique-intelligence.mjs';
import {setEstimated1RM} from './set-load.ts';

export const MOVEMENT_PROFILE_SCHEMA='dc-movement-profile-v1';
export const MAX_PROFILE_SESSIONS=30;
const metrics:TechniqueMetric[]=['ascentSeconds','angleExcursion','projectedTravel'];
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const finite=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const round=(x:number)=>Math.round(x*1000)/1000;
const median=(x:number[])=>{const a=[...x].sort((a,b)=>a-b),m=Math.floor(a.length/2);return round(a.length%2?a[m]:(a[m-1]+a[m])/2);};
export type MovementSession={date:string;weight:number;reps:number;rpe:number;setupAttested:true;series:TechniqueSeries};
export type MovementProfile={schema:typeof MOVEMENT_PROFILE_SCHEMA;reviewOnly:true;independentlyValidated:false;automaticLoadAdjustment:false;sessions:MovementSession[]};
export function emptyMovementProfile():MovementProfile{return {schema:MOVEMENT_PROFILE_SCHEMA,reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false,sessions:[]};}
export function validMovementDate(x:unknown):x is string{
 if(typeof x!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(x))return false;
 const d=new Date(x+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===x;
}
export function parseMovementSession(x:unknown):MovementSession{
 if(!object(x)||!validMovementDate(x.date)||!finite(x.weight,0,1000)||!finite(x.reps,2,35)||!Number.isInteger(x.reps)||!finite(x.rpe,1,10)||!Number.isInteger(x.rpe*2)||x.setupAttested!==true)throw Error('Invalid session');
 const series=parseTechniqueSeries(x.series);
 if(series.groups.length!==1||series.excluded!==0||series.groups[0].length!==x.reps)throw Error('Incomplete or mismatched repetitions');
 return {date:x.date,weight:x.weight,reps:x.reps,rpe:x.rpe,setupAttested:true,series};
}
/** Imported records are self-attested local notes, not workout records or authenticated observations. */
export function parseMovementProfile(x:unknown):MovementProfile{
 if(!object(x)||x.schema!==MOVEMENT_PROFILE_SCHEMA||x.reviewOnly!==true||x.independentlyValidated!==false||x.automaticLoadAdjustment!==false||!Array.isArray(x.sessions)||x.sessions.length>MAX_PROFILE_SESSIONS)throw Error('Invalid profile');
 const sessions=x.sessions.map(parseMovementSession).sort((a,b)=>a.date.localeCompare(b.date));
 if(new Set(sessions.map(s=>s.date)).size!==sessions.length||new Set(sessions.map(s=>JSON.stringify(s.series))).size!==sessions.length)throw Error('Duplicate date or report');
 if(sessions.some(s=>s.series.lift!==sessions[0].series.lift||s.series.side!==sessions[0].series.side))throw Error('Different lift or side');
 return {...emptyMovementProfile(),sessions};
}
export function addMovementSession(profile:MovementProfile,session:unknown):MovementProfile{
 const current=parseMovementProfile(profile);return parseMovementProfile({...current,sessions:[...current.sessions,session]});
}
type Baseline={dates:string[];metrics:Record<TechniqueMetric,{median:number;min:number;max:number}>;rpe:number;e1rm:number|null;timingResolutionSeconds:number};
export type MovementRow={date:string;weight:number;reps:number;rpe:number;e1rm:number|null;medians:Record<TechniqueMetric,number>;resolution:number;state:'collecting'|'baseline'|'comparison';baseline:Baseline|null;delta:Record<TechniqueMetric,number>|null;rpeDelta:number|null;e1rmDelta:number|null;timingOutsideObservedRange:boolean|null};
const estimate=(s:MovementSession)=>setEstimated1RM({done:true,weight:s.weight,amount:s.reps,actualRpe:s.rpe},'reps');
/** Three earliest distinct dates in each matched weight/rep group. Later entries never enlarge that baseline. */
export function describeMovementProfile(profile:MovementProfile):MovementRow[]{
 const p=parseMovementProfile(profile),groups=new Map<string,MovementRow[]>();
 return p.sessions.map(s=>{
  const summary=summarizeTechniqueSeries(s.series)[0],e1rm=estimate(s),key=JSON.stringify([s.weight,s.reps]),prior=groups.get(key)??[];
  const row:MovementRow={date:s.date,weight:s.weight,reps:s.reps,rpe:s.rpe,e1rm,medians:summary.median,resolution:summary.timingResolutionSeconds,state:prior.length<3?'collecting':'comparison',baseline:null,delta:null,rpeDelta:null,e1rmDelta:null,timingOutsideObservedRange:null};
  if(prior.length>=3){
   const b=prior.slice(0,3),v=Object.fromEntries(metrics.map(k=>{const a=b.map(r=>r.medians[k]);return [k,{median:median(a),min:Math.min(...a),max:Math.max(...a)}];})) as Baseline['metrics'];
   const estimates=b.map(r=>r.e1rm),base:Baseline={dates:b.map(r=>r.date),metrics:v,rpe:median(b.map(r=>r.rpe)),e1rm:estimates.every((x):x is number=>x!==null)?median(estimates):null,timingResolutionSeconds:Math.max(row.resolution,...b.map(r=>r.resolution))};
   const as=row.medians.ascentSeconds;
   row.baseline=base;row.delta=Object.fromEntries(metrics.map(k=>[k,round(row.medians[k]-v[k].median)])) as MovementRow['delta'];
   row.rpeDelta=round(row.rpe-base.rpe);row.e1rmDelta=row.e1rm!==null&&base.e1rm!==null?round(row.e1rm-base.e1rm):null;
   row.timingOutsideObservedRange=as<v.ascentSeconds.min-base.timingResolutionSeconds-1e-9||as>v.ascentSeconds.max+base.timingResolutionSeconds+1e-9;
  }
  prior.push(row);groups.set(key,prior);
  // Third comparable record completes the baseline, but is not compared against itself.
  if(prior.length===3)prior.forEach(r=>r.state='baseline');
  return row;
 });
}
