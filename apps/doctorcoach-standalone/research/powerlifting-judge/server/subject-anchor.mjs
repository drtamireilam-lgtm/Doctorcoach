// A bar-anchored observation is an anonymous candidate, never proof of rider
// identity. Spotters may move with the bar; conflicting observations abstain.
import {usableLandmark} from '../src/pose.mjs';
const finite=Number.isFinite;
const point=(p,i)=>usableLandmark(p?.[i],.65)?p[i]:null;
const avg=(p,q)=>p&&q?{x:(p.x+q.x)/2,y:(p.y+q.y)/2}:null;
const norm=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
export function barAnchorAt(trace,t,maxGap=.11){
 let best=null,d=maxGap;
 for(const s of trace??[]){if(!s||!finite(s.t))continue;const dt=Math.abs(s.t-t);if(dt<=d){d=dt;best=s;}}
 if(!best?.pair)return null;
 const {a,b}=best.pair;
 if(![a?.x,a?.y,b?.x,b?.y].every(finite)||b.x-a.x<.2)return null;
 return {a,b,center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};
}
export function torsoAgreement(a,b,aspect){
 const aa=a?.landmarks,bb=b?.landmarks;
 const ids=[11,12,23,24,25,26],pairs=ids.map(i=>[point(aa,i),point(bb,i)]).filter(([p,q])=>p&&q);
 if(pairs.length<4)return false;
 const sh=avg(point(aa,11),point(aa,12)),hip=avg(point(aa,23),point(aa,24));
 if(!sh||!hip)return false;
 const size=norm(sh,hip,aspect);if(size<.035)return false;
 // Independent crop agreement must include a leg to avoid merging overlapping torsos.
 if(![25,26].some(i=>point(aa,i)&&point(bb,i)&&norm(aa[i],bb[i],aspect)<=.25*size))return false;
 return pairs.reduce((sum,[p,q])=>sum+norm(p,q,aspect),0)/pairs.length<=.18*size;
}
export function supportScore(points,bar,aspect){
 const s=avg(point(points,11),point(points,12)),h=avg(point(points,23),point(points,24));
 if(!s||!h||!bar)return null;
 const size=norm(s,h,aspect),span=bar.b.x-bar.a.x;
 if(size<.035||span<.2||s.x<bar.a.x+.08*span||s.x>bar.b.x-.08*span)return null;
 const yAt=x=>bar.a.y+(bar.b.y-bar.a.y)*(x-bar.a.x)/span;
 const dy=(s.y-yAt(s.x))/size;
 // A bar at shoulder height, not far below the spotter's shoulders.
 if(dy<-.24||dy>.44)return null;
 const wrists=[point(points,15),point(points,16)].filter(Boolean);
 const elbows=[point(points,13),point(points,14)].filter(Boolean);
 if(!wrists.length||!elbows.length)return null;
 const wrist= Math.min(...wrists.map(p=>Math.abs(p.y-yAt(p.x))/size));
 if(wrist>.45)return null;
 const body=Math.abs(s.x-bar.center.x)/span;
 return Math.abs(dy-.10)*.65+wrist*.45+body*.30;
}
export function chooseAnchoredObservations(observations,bar,aspect){
 const groups=[];
 // Do not combine points: keep the entire best observed pose from a crop.
 for(const obs of observations??[]){
  if(!obs||typeof obs.view!=='string'||!Array.isArray(obs.landmarks)||obs.landmarks.length!==33)continue;
  const matches=groups.filter(g=>g.members.every(x=>torsoAgreement(x,obs,aspect)));
  if(matches.length===1)matches[0].members.push(obs);
  else if(!matches.length)groups.push({members:[obs]});
 }
 const candidates=[];
 for(const g of groups){
  if(new Set(g.members.map(x=>x.view)).size<2)continue;
  const scored=g.members.map(x=>({x,score:supportScore(x.landmarks,bar,aspect)})).filter(x=>x.score!==null).sort((a,b)=>a.score-b.score);
  if(scored.length<2||new Set(scored.map(x=>x.x.view)).size<2)continue;
  candidates.push({landmarks:scored[0].x.landmarks,score:scored[0].score,views:new Set(scored.map(x=>x.x.view)).size});
 }
 candidates.sort((a,b)=>a.score-b.score);
 if(!candidates.length)return {status:'missing',people:[]};
 if(candidates.length>1&&candidates[1].score-candidates[0].score<.24)return {status:'ambiguous',people:[]};
 return {status:'candidate',people:[candidates[0].landmarks],views:candidates[0].views};
}
