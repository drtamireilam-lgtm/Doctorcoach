// Same-file, local-model-only optional contradiction check. Visual matching
// remains mandatory and pose never creates, chooses or fills a bar position.
import {reviewAffineRecoveryPose} from './affine-pose-review.mjs';
export function makePlateMemoryPoseCheck(samples,{poseSource,sameVideo,width,height}={}){
 if(poseSource!=='local-model'||sameVideo!==true||!Array.isArray(samples)||!samples.length||![width,height].every(v=>Number.isFinite(v)&&v>=16))return null;
 return (a,b)=>{if(!a||!b||![a.x,a.y,a.t,b.x,b.y,b.t].every(Number.isFinite))return 'unavailable';const f=(p,extra={})=>({t:p.t,x:p.x/width,barY:p.y/height,tracked:true,metricEligible:true,seedMethod:'manual-affine',...extra});
  const r=reviewAffineRecoveryPose([f(a),f(b,{recovered:true,breakBefore:true})],samples,{source:'local-video',poseSource,sameVideo,width,height});const row=r?.rows?.[0];if(!row)return 'unavailable';
  // Only bilateral measured wrists may provide a contradiction veto. One-side
  // evidence remains qualitative; it cannot stop a visually verified match.
  if(row.sides.length<2&&(row.status==='opposed'||row.status==='conflicting'))return 'inconclusive';return row.status;};
}
