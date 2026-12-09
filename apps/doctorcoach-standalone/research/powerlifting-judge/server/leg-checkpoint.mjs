// Depth-like temporal checkpoint from a same-side model leg. This is
// projected motion only, never the hip-crease/upper-knee competition criterion.
const finite=Number.isFinite;
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const failed=reason=>({status:'unverified',reason,checkpoint:null,anatomicalDepthVerified:false,officialJudgment:null});
export function findLegCheckpoint(observations,barAt,{fps=30}={}){
 if(!Array.isArray(observations)||observations.length<15||observations.length>90||!finite(barAt)||fps!==30)return failed('invalid-observation-window');
 if(observations.some((x,i)=>!finite(x.t)||(i&&x.t<=observations[i-1].t)))return failed('invalid-timestamps');
 const valid=x=>x?.status==='candidate'&&x.hip&&x.knee&&x.ankle&&finite(x.flexion)&&[x.hip.y,x.ankle.y].every(finite);
 const focus=observations.filter(x=>Math.abs(x.t-barAt)<=.50);
 if(focus.length<24||focus.some(x=>!valid(x))||focus.some((x,i)=>i&&x.t-focus[i-1].t>1.6/fps))return failed('missing-or-discontinuous-leg');
 // Median smoothing reduces isolated detector jitter; chosen timestamp
 // remains an actual measured frame, not an interpolated coordinate.
 const m=[];
 for(let i=2;i<focus.length-2;i++){
  const neighbors=focus.slice(i-2,i+3);
  m.push({frame:focus[i],flexion:median(neighbors.map(x=>x.flexion)),position:median(neighbors.map(x=>x.hip.y-x.ankle.y))});
 }
 const low=m.reduce((a,b)=>a.flexion<b.flexion?a:b),high=m.reduce((a,b)=>a.position>b.position?a:b);
 if(Math.abs(low.frame.t-high.frame.t)>.12)return failed('motion-signals-disagree');
 const candidates=m.filter(x=>x.flexion<=low.flexion+2&&x.position>=high.position-.006);
 if(!candidates.length||candidates.at(-1).frame.t-candidates[0].frame.t>.16)return failed('wide-or-ambiguous-bottom');
 const first=m[0],last=m.at(-1);
 const chosen=candidates.reduce((a,b)=>Math.abs(a.frame.t-high.frame.t)<Math.abs(b.frame.t-high.frame.t)?a:b);
 if(chosen.frame.t-first.frame.t<.14||last.frame.t-chosen.frame.t<.14||
    first.flexion-chosen.flexion<5||last.flexion-chosen.flexion<5||
    chosen.position-first.position<.008||chosen.position-last.position<.008)return failed('incomplete-reversal');
 if(Math.abs(chosen.frame.t-barAt)>.35)return failed('bar-and-leg-disagree');
 const p=chosen.frame;
 return {status:'provisional-model-checkpoint',reason:null,checkpoint:{t:+p.t.toFixed(4),hipCentre:p.hip,kneeCentre:p.knee,ankleCentre:p.ankle,projectedKneeAngle:p.flexion,range:[+candidates[0].frame.t.toFixed(4),+candidates.at(-1).frame.t.toFixed(4)],source:'same-side-model-joint-centres'},anatomicalDepthVerified:false,officialJudgment:null};
}
