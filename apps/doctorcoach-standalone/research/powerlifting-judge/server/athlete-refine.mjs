import {trackAthlete} from './athlete-track.mjs';
import {assessPose,usableLandmark} from '../src/pose.mjs';
import {refineSquatCheckpoint} from './refine.mjs';
// Fine scan is diagnostic and can never turn a bar-only or joint-centre
// observation into anatomical depth or an official ruling.
export function refineAthleteBottom(coarse,fine,trace,bounds,{width,height}){
 const unavailable=reason=>({status:'unverified',reason,checkpoint:null,anatomicalDepthVerified:false,officialJudgment:null});
 if(!Array.isArray(fine)||fine.length<15||fine.length>90)return unavailable('missing-fine-window');
 const base=trackAthlete(coarse,trace,bounds,{width,height});
 if(!base.bottom)return unavailable('no-observed-coarse-body-at-checkpoint');
 const merged=[...coarse.filter(r=>r.t<fine[0].t-.001||r.t>fine.at(-1).t+.001),...fine].sort((a,b)=>a.t-b.t);
 const tracked=trackAthlete(merged,trace,bounds,{width,height});
 if(tracked.seedAt!==base.seedAt)return unavailable('anchor-inconsistent');
 const samples=base.observations.map(x=>x.landmarks?{t:x.t,...assessPose([x.landmarks],width,height)}:{t:x.t,status:'no-pose',personCount:0,points:[],angles:{}});
 const frames=tracked.observations.filter(x=>x.t>=fine[0].t-.001&&x.t<=fine.at(-1).t+.001).map(x=>({t:x.t,people:x.landmarks?[assessPose([x.landmarks],width,height)]:[]}));
 const reg=samples.filter(x=>Math.abs(x.t-bounds.bottomAt)<=.55);
 const counts=[['left',[11,23,25,27]],['right',[12,24,26,28]]].map(([side,ids])=>({side,n:reg.filter(x=>ids.every(i=>usableLandmark(x.points?.[i],.7))).length})).sort((a,b)=>b.n-a.n);
 if(counts[0].n<3)return unavailable('insufficient-same-side-coarse-landmarks');
 const side=counts[0].side;
 const result=refineSquatCheckpoint({coarse:samples,row:{bottomAt:bounds.bottomAt,side},frames,width,height,bar:bounds,fps:30});
 return {...result,trackedFineFrames:frames.filter(f=>f.people.length).length,totalFineFrames:frames.length,side};
}
