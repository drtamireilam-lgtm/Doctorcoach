// Private reference audit; reference media and manifests must never enter Git.
import {readFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,basename} from 'node:path';
export function assessCase(reference,report){
 const within=(value,range)=>Array.isArray(range)&&range.length===2&&Number.isFinite(value)&&value>=range[0]&&value<=range[1];
 const r=reference.reference??{},row=report.poseRows?.[0],bar=report.checkpoint;
 const fine=report.finePose?.status==='candidate'&&report.finePose.rows?.length===1?report.finePose.rows[0].checkpoint:null;
 const bottomMatch=Array.isArray(r.bottomWindowSeconds)?within(bar?.bottomAt,r.bottomWindowSeconds):null;
 const finishMatch=Array.isArray(r.observedFinishWindowSeconds)?within(bar?.ascentEnd,r.observedFinishWindowSeconds):null;
 const nativePose=report.poseStatus==='native-model-ran',liftMatch=report.estimatedLift===reference.lift;
 const poseTimeMatch=reference.lift==='deadlift'?within(row?.descentStart??row?.bottomAt,r.ascentStartWindowSeconds):within(row?.bottomAt,r.bottomWindowSeconds);
 // The current experimental server cannot produce verified surface points.
 // No partial checkpoint or comparison can promote itself to a release.
 const finePoseTimeMatch=reference.lift==='squat'?within(fine?.t,r.bottomWindowSeconds):null;
 const anatomy=report.anatomy?.verified===true,independent=r.independent===true;
 const eligible=report.releaseEligible===true&&nativePose&&liftMatch&&poseTimeMatch&&(reference.lift!=='squat'||finePoseTimeMatch)&&anatomy&&independent;
 return {bottomMatch,finishMatch,nativePose,liftMatch,poseTimeMatch,finePoseTimeMatch,anatomy,independent,eligible};
}
if(process.argv[1]?.endsWith('/audit.mjs')){
 const [manifest,mediaDir,resultsDir]=process.argv.slice(2);
 if(!manifest||!mediaDir||!resultsDir)throw Error('Usage: audit.mjs reference.json private-media-dir results-dir');
 const doc=JSON.parse(await readFile(manifest,'utf8')),cases=doc.cases;
 if(!Array.isArray(cases)||!cases.length)throw Error('No cases');
 const rows=[];
 for(const c of cases){
  if(c.video!==basename(c.video))throw Error('Invalid reference filename');
  const hash=createHash('sha256');for await(const chunk of createReadStream(join(mediaDir,c.video)))hash.update(chunk);
  if(hash.digest('hex')!==c.sha256)throw Error('Reference media digest mismatch');
  const report=JSON.parse(await readFile(join(resultsDir,c.video.replace(/[^a-zA-Z0-9._-]/g,'_')+'.json'),'utf8'));
  rows.push({lift:c.lift,...assessCase(c,report)});
 }
 const squat=rows.filter(r=>r.lift==='squat');
 console.log(JSON.stringify({cases:rows.length,squatBottomMatches:squat.filter(r=>r.bottomMatch).length,squatCases:squat.length,squatFinePoseMatches:squat.filter(r=>r.finePoseTimeMatch).length,squatFinishMatches:squat.filter(r=>r.finishMatch).length,nativePoseVerified:rows.filter(r=>r.nativePose).length,independentCases:rows.filter(r=>r.independent).length,releaseEligible:rows.every(r=>r.eligible)},null,2));
 if(!rows.every(r=>r.eligible))process.exitCode=2;
}
