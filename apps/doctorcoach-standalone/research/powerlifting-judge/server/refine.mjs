// High-rate re-observation of a coarse motion candidate. The anatomical
// surfaces needed by competition rules are NOT represented by these landmarks.
import {usableLandmark} from '../src/pose.mjs';
const finite=Number.isFinite;
const sideIds={left:[11,23,25,27],right:[12,24,26,28]};
function geometry(sample,side,aspect){
 if(sample?.status!=='measured'||sample.personCount!==1)return null;
 const ids=sideIds[side];if(!ids)return null;
 const pts=ids.map(i=>sample.points?.[i]);
 if(!pts.every(p=>usableLandmark(p,.7)))return null;
 const [shoulder,hip,knee,ankle]=pts,torso=Math.hypot((shoulder.x-hip.x)*aspect,shoulder.y-hip.y);
 const kneeAngle=sample.angles?.[side+'Knee'],hipAngle=sample.angles?.[side+'Hip'];
 if(torso<.04||!finite(kneeAngle)||!finite(hipAngle))return null;
 return {pts,torso,hip,knee,position:hip.y-ankle.y,flexion:.6*kneeAngle+.4*hipAngle};
}
function distance(a,b,aspect){
 if(!a||!b)return Infinity;
 const ratio=a.torso/b.torso;if(ratio<.7||ratio>1.42)return Infinity;
 const displacement=a.pts.reduce((s,p,i)=>s+Math.hypot((p.x-b.pts[i].x)*aspect,p.y-b.pts[i].y),0)/4;
 return displacement/Math.max(.04,b.torso)+.3*Math.abs(Math.log(ratio));
}
function nearest(samples,t){
 let best=null,delta=.125;
 for(const s of samples){const d=Math.abs(s.t-t);if(d<=delta){delta=d;best=s;}}
 return best;
}
const failed=reason=>({status:'unverified',reason,checkpoint:null,anatomicalDepthVerified:false,officialJudgment:null});
/**
 * Coarse track establishes which body is being reviewed. Fine frames must
 * agree with that track and each other, and two motion signals must agree.
 * Do not create a body track from bar motion alone or resolve identity visually.
 */
export function refineSquatCheckpoint({coarse,row,frames,width,height,bar=null,fps=30}){
 if(!Array.isArray(coarse)||!Array.isArray(frames)||frames.length<15||frames.length>90||
    !finite(width)||!finite(height)||width<32||height<32||!finite(row?.bottomAt)||
    !sideIds[row.side]||!finite(fps)||fps<15||fps>60)return failed('invalid-input');
 const aspect=width/height,track=[];
 let previous=null,last=-Infinity;
 for(const f of frames){
  if(!finite(f.t)||f.t<=last)return failed('invalid-time');last=f.t;
  const anchor=geometry(nearest(coarse,f.t),row.side,aspect);
  const options=(f.people??[]).slice(0,5).map(p=>geometry(p,row.side,aspect)).filter(Boolean)
   .map(g=>({g,score:distance(g,anchor,aspect)})).filter(x=>x.score<=.4).sort((a,b)=>a.score-b.score);
  let g=null;
  if(options.length&&(!options[1]||options[1].score-options[0].score>=.16)){
   g=options[0].g;
   if(previous&&(f.t-previous.t>1.6/fps||distance(g,previous.g,aspect)>.22))g=null;
  }
  if(!g){previous=null;track.push({t:f.t,g:null});continue;}
  previous={t:f.t,g};track.push(previous);
 }
 // Require continuous evidence through both sides of the coarse checkpoint.
 const relevant=track.filter(x=>Math.abs(x.t-row.bottomAt)<=.42);
 if(relevant.length<Math.floor(.65*fps)||relevant.some(x=>!x.g))return failed('occluded-or-competing-subject');
 if(relevant.some((x,i)=>i&&x.t-relevant[i-1].t>1.6/fps))return failed('sampling-gap');
 const flexionMin=Math.min(...relevant.map(x=>x.g.flexion)),positionMax=Math.max(...relevant.map(x=>x.g.position));
 const flex=relevant.reduce((a,b)=>a.g.flexion<b.g.flexion?a:b);
 const pos=relevant.reduce((a,b)=>a.g.position>b.g.position?a:b);
 if(Math.abs(flex.t-pos.t)>.16)return failed('motion-signals-disagree');
 const candidates=relevant.filter(x=>x.g.flexion<=flexionMin+3&&x.g.position>=positionMax-.012);
 if(!candidates.length)return failed('no-overlapping-checkpoint');
 if(candidates.at(-1).t-candidates[0].t>.2)return failed('wide-or-ambiguous-bottom');
 const chosen=candidates.reduce((a,b)=>Math.abs(a.t-pos.t)<Math.abs(b.t-pos.t)?a:b);
 const before=relevant[0],after=relevant.at(-1);
 if(chosen.t-before.t<.12||after.t-chosen.t<.12||
    before.g.flexion-chosen.g.flexion<5||after.g.flexion-chosen.g.flexion<5||
    chosen.g.position-before.g.position<.008||chosen.g.position-after.g.position<.008)
    return failed('incomplete-reversal');
 if(bar&&(!finite(bar.bottomAt)||Math.abs(bar.bottomAt-chosen.t)>.35))return failed('bar-and-pose-disagree');
 return {status:'candidate',reason:null,checkpoint:{t:Number(chosen.t.toFixed(4)),side:row.side,
  hipCentre:{x:chosen.g.hip.x,y:chosen.g.hip.y},kneeCentre:{x:chosen.g.knee.x,y:chosen.g.knee.y},
  projectedDifferencePercent:Number(((chosen.g.hip.y-chosen.g.knee.y)*100).toFixed(2)),
  sampleRate:fps,source:'fine-pose-joint-centres',barAgreement:bar?true:null},
  anatomicalDepthVerified:false,officialJudgment:null};
}
