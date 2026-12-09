// Reference labels are private and must be bound to the exact source file.
// A joint-centre or ridge proposal is never compared as an anatomical result.
import {readFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,join} from 'node:path';
import {inspectVideo} from './analyze.mjs';
const valid=(p,w,h)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<w&&p[1]>=0&&p[1]<h;
export function compareSurface(reference,result,sourceSha,{width,height}){
 const r=reference?.reference??{},out={referenceBound:sourceSha===r.sourceSha256,independent:r.independent===true,
  timeMatch:false,surfaceCompared:false,hipErrorPx:null,kneeErrorPx:null,releaseEligible:false};
 if(!out.referenceBound||!valid(r.estimatedHipCreasePx,width,height)||!valid(r.estimatedUpperKneePx,width,height))return {...out,reason:'invalid-or-different-source-reference'};
 if(!result||result.sourceSha256!==sourceSha||!Number.isFinite(result.timestamp))return {...out,reason:'no-source-bound-automatic-surface-result'};
 out.timeMatch=Math.abs(result.timestamp-r.bottomAt)<=1/15;
 if(result.anatomicalDepthVerified!==true||!out.timeMatch||!valid(result.hipCreasePx,width,height)||!valid(result.topOfKneePx,width,height))return {...out,reason:'no-verified-anatomical-surface-result'};
 out.surfaceCompared=true;
 out.hipErrorPx=Math.hypot(...result.hipCreasePx.map((v,i)=>v-r.estimatedHipCreasePx[i]));
 out.kneeErrorPx=Math.hypot(...result.topOfKneePx.map((v,i)=>v-r.estimatedUpperKneePx[i]));
 // A provisional, non-independent reference cannot authorize release.
 return {...out,reason:out.independent?'requires-independent-set-acceptance':'reference-is-not-independent'};
}
if(process.argv[1]?.endsWith('/surface-reference-audit.mjs')){
 const [manifest,mediaDir]=process.argv.slice(2),refs=JSON.parse(await readFile(manifest,'utf8'));const rows=[];
 for(const c of refs){
  if(c.video!==basename(c.video))throw Error('Invalid reference filename');
  const p=join(mediaDir,c.video),v=await inspectVideo(p),hash=createHash('sha256');
  for await(const chunk of createReadStream(p))hash.update(chunk);
  const sha=hash.digest('hex');
  rows.push(compareSurface(c,null,sha,{width:v.width,height:v.height}));
 }
 console.log(JSON.stringify({cases:rows.length,sourceBound:rows.filter(r=>r.referenceBound).length,independent:rows.filter(r=>r.independent).length,surfacesCompared:rows.filter(r=>r.surfaceCompared).length,releaseEligible:false},null,2));
 process.exitCode=2;
}
