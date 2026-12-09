// Same-side lower-limb observation independent of torso after a verified-seeming
// pre-descent body anchor. Model centres are never called surfaces.
import {usableLandmark} from '../src/pose.mjs';
import {trackAthlete,garmentDistance} from './athlete-track.mjs';
const ids={left:[23,25,27],right:[24,26,28]};
const finite=Number.isFinite;
const distance=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
function barAt(trace,t){
 let best=null,d=.11;for(const s of trace??[]){const dt=Math.abs(s.t-t);if(dt<=d){best=s;d=dt;}}
 if(!best?.pair||!finite(best.y))return null;
 const {a,b}=best.pair,span=b.x-a.x;
 if(span<.2||span>.8)return null;
 return {centerX:(a.x+b.x)/2,span,shift:best.pair.y-best.y,segment:best.segment};
}
function leg(obs,side,bar,aspect){
 const [hip,knee,ankle]=ids[side].map(i=>obs.landmarks?.[i]);
 const appearance=obs.legAppearance?.[side];
 if(!bar||!appearance||![hip,knee,ankle].every(p=>usableLandmark(p,.65)))return null;
 const thigh=distance(hip,knee,aspect),shin=distance(knee,ankle,aspect);
 if(thigh<.035||shin<.035||hip.y>ankle.y+.035||knee.y>ankle.y+.04)return null;
 return {hip,knee,ankle,thigh,shin,appearance,view:obs.view,
  foot:{x:(ankle.x-bar.centerX)/bar.span,y:ankle.y-bar.shift},segment:bar.segment};
}
function compare(seed,p){
 if(!p||seed.segment!==p.segment)return null;
 const tr=p.thigh/seed.thigh,sr=p.shin/seed.shin;
 if(tr<.5||tr>1.65||sr<.65||sr>1.45)return null;
 const foot=Math.hypot((p.foot.x-seed.foot.x)*.55,p.foot.y-seed.foot.y);
 const a=garmentDistance(seed.appearance.thigh,p.appearance.thigh),b=garmentDistance(seed.appearance.shin,p.appearance.shin);
 if(foot>.10||a>.52||b>.52)return null;
 return foot*2.4+.4*a+.55*b+.2*Math.abs(Math.log(tr))+.25*Math.abs(Math.log(sr));
}
function sameLeg(a,b,aspect){
 const len=Math.min(a.thigh+a.shin,b.thigh+b.shin);
 return distance(a.hip,b.hip,aspect)<=.16*len&&distance(a.knee,b.knee,aspect)<=.13*len&&distance(a.ankle,b.ankle,aspect)<=.10*len;
}
function motionAngle(a,b,c,aspect){
 const u=[(a.x-b.x)*aspect,a.y-b.y],v=[(c.x-b.x)*aspect,c.y-b.y];
 const n=Math.hypot(...u)*Math.hypot(...v);if(!n)return null;
 return Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/n)))*180/Math.PI;
}
const round=n=>Math.round(n*1000)/1000;
export function trackLowerLimbs(rows,trace,bounds,{width,height}){
 const empty=reason=>({status:'unverified',reason,seedAt:null,sides:{},anatomicalDepthVerified:false,officialJudgment:null});
 if(!Array.isArray(rows)||!rows.length||rows.length>300||!finite(width)||!finite(height)||width<32||height<32)return empty('invalid-input');
 const base=trackAthlete(rows,trace,bounds,{width,height});
 if(base.seedAt===null)return empty('no-pre-descent-body-lock');
 const aspect=width/height,sides={};
 for(const side of Object.keys(ids)){
  const seed=[];
  for(const f of base.observations.filter(x=>x.landmarks&&x.t<=bounds.descentStart+.16&&x.t>=base.seedAt-.001)){
   const row=rows.find(r=>Math.abs(r.t-f.t)<.001),obs=row?.observations.find(o=>o.landmarks===f.landmarks);
   const p=obs&&leg(obs,side,barAt(trace,f.t),aspect);
   if(p&&(!seed.length||compare(seed[0],p)!==null))seed.push(p);
  }
  if(seed.length<2){sides[side]={status:'unverified',reason:'insufficient-leg-anchor',counts:null,observations:[],bottom:null};continue;}
  const observations=[],counts={matched:0,missing:0,ambiguous:0};let last=null,pending=null;
  for(const row of rows){
   if(row.t<base.seedAt-.001){observations.push({t:row.t,status:'missing'});counts.missing++;continue;}
   const bar=barAt(trace,row.t),groups=[];
   for(const obs of row.observations??[]){
    const p=leg(obs,side,bar,aspect);if(!p)continue;
    const scores=seed.map(s=>compare(s,p)).filter(x=>x!==null);
    if(scores.length<2)continue;
    const score=Math.min(...scores),matches=groups.filter(g=>g.members.every(m=>sameLeg(m.p,p,aspect)));
    if(matches.length===1)matches[0].members.push({p,score});else if(!matches.length)groups.push({members:[{p,score}]});
   }
   const candidates=groups.filter(g=>new Set(g.members.map(x=>x.p.view)).size>=2).map(g=>{
    g.members.sort((a,b)=>a.score-b.score);return {...g.members[0],views:new Set(g.members.map(x=>x.p.view)).size};
   }).sort((a,b)=>a.score-b.score);
   const missing=status=>{counts[status]++;observations.push({t:row.t,status});last=null;pending=null;};
   if(!candidates.length){missing('missing');continue;}
   if(candidates.length>1&&candidates[1].score-candidates[0].score<.12){missing('ambiguous');continue;}
   const c=candidates[0],now={t:row.t,p:c.p};
   const continuous=(a,b)=>{const dt=b.t-a.t;if(dt<=0||dt>.25)return false;return distance(a.p.hip,b.p.hip,aspect)<(.035+.3*dt)&&distance(a.p.knee,b.p.knee,aspect)<(.03+.25*dt)&&distance(a.p.ankle,b.p.ankle,aspect)<(.02+.15*dt);};
   if(last&&!continuous(last,now)){last=null;pending=null;}
   if(!last&&row.t>base.seedAt+.01){
    if(!pending||!continuous(pending,now)){pending=now;counts.missing++;observations.push({t:row.t,status:'missing'});continue;}
   }
   last=now;pending=null;counts.matched++;
   const {hip,knee,ankle}=c.p;
   observations.push({t:row.t,status:'candidate',views:c.views,score:round(c.score),hip,knee,ankle,
    flexion:round(motionAngle(hip,knee,ankle,aspect)),projectedHipMinusKnee:round(hip.y-knee.y)});
  }
  const at=observations.reduce((a,b)=>Math.abs(a.t-bounds.bottomAt)<=Math.abs(b.t-bounds.bottomAt)?a:b);
  const bottom=at.status==='candidate'&&Math.abs(at.t-bounds.bottomAt)<=.11?{...at,source:'same-side-model-joint-centres',anatomicalDepthVerified:false}:null;
  sides[side]={status:bottom?'provisional-leg-at-bar-reversal':'unverified',reason:bottom?null:'no-continuous-leg-at-bar-reversal',counts,observations,bottom};
 }
 return {status:'provisional-observation-only',reason:null,seedAt:base.seedAt,sides,anatomicalDepthVerified:false,officialJudgment:null};
}
