// Research only: detect a squat-like angular excursion on observed frames.
// No official depth, lockout, identity or rep-count decisions. No interpolation.
import fs from 'node:fs';
import {validatePoseTrace} from '../src/pose.mjs';
import {analyzePoseMotion} from '../src/pose-motion.mjs';
const finite=Number.isFinite;
const sides={left:{shoulder:11,hip:23,knee:25,ankle:27},right:{shoulder:12,hip:24,knee:26,ankle:28}};
function observed(s,side,aspect){
 if(s?.status!=='measured'||s.personCount!==1)return null;
 const p=Object.fromEntries(Object.entries(sides[side]).map(([k,i])=>[k,s.points?.[i]]));
 if(!Object.values(p).every(v=>v&&finite(v.x)&&finite(v.y)&&v.visibility>=.65))return null;
 const a=s.angles[side+'Knee'],b=s.angles[side+'Hip'];
 if(!finite(a)||!finite(b))return null;
 const torso=Math.hypot((p.shoulder.x-p.hip.x)*aspect,p.shoulder.y-p.hip.y);
 if(torso<.025)return null;
 return {t:s.t,angle:.6*a+.4*b,hipHeight:p.hip.y-p.ankle.y,torso,cx:(p.hip.x+p.shoulder.x)*aspect/2,cy:(p.hip.y+p.shoulder.y)/2};
}
export function researchSquatMotion(samples,{width,height}){
 const aspect=width/height;
 const tracks=Object.keys(sides).map(side=>{
  const runs=[];let run=[],prev=null,observations=0;
  for(const sample of samples){
   const a=observed(sample,side,aspect);
   if(!a)continue;
   observations++;
   if(prev&&(a.t-prev.t>.61||a.torso/prev.torso<.62||a.torso/prev.torso>1.62||Math.hypot(a.cx-prev.cx,a.cy-prev.cy)>Math.max(.045,prev.torso*.60))){
    if(run.length)runs.push(run);run=[];
   }
   run.push(a);prev=a;
  }
  if(run.length)runs.push(run);
  return {side,runs,observations};
 });
 const chosen=tracks.sort((a,b)=>b.observations-a.observations)[0];
 const events=[];
 for(const run of chosen.runs){
  // Bottom must have observed movement before and after it, with overlapping independent hip-height evidence.
  // Find a top before and after, not necessarily an immobile plateau.
  let floor=0;
  for(let b=2;b<run.length-2;b++){
   const low=run[b],prior=run[b-1],next=run[b+1];
   if(low.angle>prior.angle+3||low.angle>next.angle+3)continue;
   let start=null,end=null;
   for(let a=b-2;a>=floor&&low.t-run[a].t<=8;a--){
    const v=run[a];if(low.t-v.t<.35||v.angle-low.angle<30||low.hipHeight-v.hipHeight<.025)continue;
    if(!start||v.angle>start.angle)start=v;
   }
   for(let c=b+2;c<run.length&&run[c].t-low.t<=8;c++){
    const v=run[c];if(v.t-low.t<.35||v.angle-low.angle<30||low.hipHeight-v.hipHeight<.025)continue;
    if(start&&Math.abs(v.hipHeight-start.hipHeight)>.075)continue;
    end=v;break;
   }
   if(start&&end&&Math.abs(start.angle-end.angle)<=30){
    events.push({bottomAt:low.t,descentStart:start.t,ascentEnd:end.t,side:chosen.side,kind:'research-squat-like-motion',officialJudgment:null});
    floor=run.findIndex(v=>v.t===end.t);b=floor;
   }
  }
 }
 return {observations:chosen.observations,events,officialJudgment:null};
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const [input,out]=process.argv.slice(2);
 const data=JSON.parse(fs.readFileSync(input,'utf8'));
 const rows=data.map(r=>{
  const base={id:r.id,split:r.split,view:r.view,exercise:r.exercise??r.lift};
  if(!r.trace||!fs.existsSync(r.trace))return {...base,status:'missing'};
  const {samples,width,height}=validatePoseTrace(JSON.parse(fs.readFileSync(r.trace,'utf8')));
  const old=analyzePoseMotion(samples,'squat',{width,height}),candidate=researchSquatMotion(samples,{width,height});
  return {...base,status:'processed',oldCandidates:old.completeCandidates,newCandidates:candidate.events.length,officialJudgment:null};
 });
 const summary={};
 for(const split of ['development','holdout'])for(const kind of ['squat','other']){
  const a=rows.filter(r=>r.status==='processed'&&r.split===split&&(kind==='squat'?r.exercise==='squat':r.exercise!=='squat'));
  summary[split+'-'+kind]={n:a.length,baselineWithCandidate:a.filter(r=>r.oldCandidates>0).length,researchWithCandidate:a.filter(r=>r.newCandidates>0).length};
 }
 fs.writeFileSync(out,JSON.stringify({schema:'dc-motion-research-v1',summary,rows,warning:'Clip-level candidate presence, not validated repetition counting or judging.'},null,2));
 console.log(summary);
}
