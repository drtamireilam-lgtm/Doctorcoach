// Local-only audit. No video, personal identifiers or reference labels are uploaded.
// Usage: node scripts/competition-validation.mjs private-cases.json > private-report.json
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {PatchTracker,RedPlateTracker,ConsensusTracker,grayscale} from '../src/tracker.mjs';
import {reviewCompetitionMotion} from '../src/deadlift-judgment.mjs';
const W=180,H=320,FPS=30,bytes=W*H*4;
export function compareReference(rows){
 const counts={referenceTotal:0,referenceUncertain:0,matched:0,missed:0,falsePositive:0,trueNegative:0,abstained:0,unlabeled:0};
 for(const row of rows){
  const label=row.reference?.descent,valid=/^[a-f0-9]{64}$/.test(row.sha256??'')&&row.reference?.independent===true&&row.reference?.sha256===row.sha256&&['present','absent','uncertain'].includes(label);
  if(!valid){counts.unlabeled++;continue;}
  counts.referenceTotal++;
  if(label==='uncertain'){counts.referenceUncertain++;continue;}
  // Only image-level descent candidates are compared; a single point cannot prove a bench fault.
  if(!row.motion?.available||!['candidate','none-resolved'].includes(row.motion.downward)){counts.abstained++;continue;}
  const present=row.motion.downward==='candidate';
  if(present&&label==='present')counts.matched++;
  else if(!present&&label==='present')counts.missed++;
  else if(present)counts.falsePositive++;
  else counts.trueNegative++;
 }
 const n=counts.matched+counts.missed+counts.falsePositive+counts.trueNegative;
 return {...counts,evaluable:n,agreement:n?(counts.matched+counts.trueNegative)/n:null};
}
export function auditCase(c){
 if(!['squat','bench','deadlift'].includes(c.lift)||!Number.isFinite(c.start)||!Number.isFinite(c.top)||c.start<0||c.top-c.start<.25||c.top-c.start>30||!Array.isArray(c.seed)||!Array.isArray(c.references)||c.references.length!==2)throw Error('invalid case');
 const sha256=createHash('sha256').update(readFileSync(c.video)).digest('hex');
 const decoded=spawnSync('ffmpeg',['-v','error','-ss',String(c.start),'-i',c.video,'-t',String(c.top-c.start+.04),'-vf','fps=30,scale=180:320','-pix_fmt','rgba','-f','rawvideo','pipe:1'],{maxBuffer:250*1024*1024});
 if(decoded.status!==0)throw Error('video decoding failed');
 const frames=[];let bar,refs,baseline,lost=null;
 for(let i=0;i*bytes+bytes<=decoded.stdout.length;i++){
  const t=c.start+i/FPS;if(t>c.top+.00001)break;
  const rgba=decoded.stdout.subarray(i*bytes,(i+1)*bytes),g=grayscale(rgba,W,H);
  try{
   if(i===0){bar=c.tracker==='red'?new RedPlateTracker(rgba,W,H,...c.seed):new PatchTracker(g,W,H,...c.seed);refs=c.references.map(p=>c.referenceTracker!=='patch'?new ConsensusTracker(g,W,H,...p):new PatchTracker(g,W,H,...p,{radius:5,search:8,minScore:.84,minMargin:.035}));baseline=[refs[1].x-refs[0].x,refs[1].y-refs[0].y];}
   const p=i===0?{ok:true,x:bar.x,y:bar.y}:bar.next(c.tracker==='red'?rgba:g);
   const rr=i===0?refs.map(r=>({ok:true,x:r.x,y:r.y})):refs.map(r=>r.next(g));
   if(!p.ok){lost=p.reason??'bar-lost';frames.push({t,tracked:false,metricEligible:false});break;}
   const refOk=rr.every(r=>r.ok)&&Math.abs(rr[1].x-rr[0].x-baseline[0])<=W*.012&&Math.abs(rr[1].y-rr[0].y-baseline[1])<=H*.009;
   frames.push({t,barY:p.y/H,x:p.x/W,tracked:true,metricEligible:true,cameraRefValid:refOk,cameraRefY:refOk?(rr[0].y+rr[1].y)/(2*H):null});
   if(!refOk){lost='reference-lost';break;}
  }catch(e){lost='seed-or-tracking-rejected';break;}
 }
 const motion=reviewCompetitionMotion({source:'local-video',lift:c.lift,start:c.start,top:c.top,frames,cameraStable:c.stationaryReferencesAttested===true,cameraMode:'reference'});
 return {id:c.id,lift:c.lift,sha256,trackedSamples:frames.filter(f=>f.tracked).length,expectedSamples:Math.floor((c.top-c.start)*FPS+1e-8)+1,lost,motion:{available:motion.available,reason:motion.reason,downward:motion.downward,oscillation:motion.oscillation,events:motion.events,oscillationEvents:motion.oscillationEvents??[]},reference:c.reference??null};
}
if(process.argv[1]?.endsWith('/competition-validation.mjs')&&process.argv[2]){
 const cases=JSON.parse(readFileSync(process.argv[2],'utf8'));if(!Array.isArray(cases)||cases.length>100)throw Error('invalid case manifest');
 const rows=cases.map(auditCase);console.log(JSON.stringify({schema:'dc-competition-local-audit-v1',rows,comparison:compareReference(rows),officialJudgment:null},null,2));
}
