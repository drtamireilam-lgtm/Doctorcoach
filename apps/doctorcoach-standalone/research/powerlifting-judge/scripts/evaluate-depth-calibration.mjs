// Compare verified manually reviewed frame geometry against the joint-center
// proxy. This is a research calibration, not official depth or lift accuracy.
import fs from 'node:fs';
import {validatePoseTrace} from '../src/pose.mjs';
import {simpleFemurAxis,simpleNearestPose} from '../src/simple-review.mjs';
import {squatDepthOverlay} from '../src/squat-depth-overlay.mjs';
const [candidatePath,reviewPath,reportPath]=process.argv.slice(2);
if(!candidatePath||!reviewPath||!reportPath)throw Error('Usage: node scripts/evaluate-depth-calibration.mjs candidates.json review.json report.json');
const candidates=JSON.parse(fs.readFileSync(candidatePath,'utf8'));
const file=JSON.parse(fs.readFileSync(reviewPath,'utf8'));
if(file.schema!=='dc-depth-surface-review-v1'||!Array.isArray(file.reviews)||file.totalCases!==candidates.length)throw Error('Invalid calibration export');
const ids=new Set(),rows=[];
for(const r of file.reviews){
 if(!/^case-\d{3}$/.test(r.id)||ids.has(r.id))throw Error('Duplicate or invalid case ID');
 ids.add(r.id);
 const c=candidates[Number(r.id.slice(5))-1];
 if(!c||r.group!==c.group||r.split!==c.split||!Number.isFinite(r.t)||Math.abs(r.t-c.bottomAt)>.40001)throw Error('Review does not match source case');
 const base={id:r.id,split:r.split,t:r.t,reference:'indeterminate',proxy:'indeterminate',officialJudgment:null};
 if(r.status!=='reviewed'){rows.push({...base,status:'unreviewable'});continue;}
 const confirmed=r.evidence?.bottom===true&&r.evidence?.sideVisible===true&&r.evidence?.level===true;
 const trace=validatePoseTrace(JSON.parse(fs.readFileSync(c.trace,'utf8')));
 const d=squatDepthOverlay(r.marks,trace.width,trace.height,{confirmed,uncertainty:r.uncertainty});
 if(d.result==='indeterminate'){rows.push({...base,status:'reference-indeterminate'});continue;}
 const sample=simpleNearestPose(trace.samples,r.t,.025);
 const axis=sample&&['left','right'].includes(r.evidence?.anatomicalSide)&&simpleFemurAxis(sample,trace.width,trace.height,r.evidence.anatomicalSide);
 const proxy=axis?.relation==='near'?'indeterminate':axis?.relation??'indeterminate';
 rows.push({...base,status:'reviewed',reference:d.result,proxy,angle:axis?.angle??null,referenceDifference:d.difference,agreement:proxy==='indeterminate'?null:proxy===d.result});
}
const result={schema:'dc-depth-calibration-report-v1',totalCandidates:candidates.length,reviewedCases:rows.length,referenceDeterminate:rows.filter(x=>x.status==='reviewed').length,comparable:rows.filter(x=>x.agreement!==null&&typeof x.agreement==='boolean').length,matched:rows.filter(x=>x.agreement===true).length,officialJudgingAccuracy:null,rows};
fs.writeFileSync(reportPath,JSON.stringify(result,null,2));console.log({reviewed:result.reviewedCases,comparable:result.comparable,matched:result.matched});
