// Anonymous motion tracking: bar-relative geometry + clothing colour evidence.
// No face recognition, identity assertion, anatomical interpolation, or pass/fail.
import {usableLandmark} from '../src/pose.mjs';
import {supportScore,torsoAgreement} from './subject-anchor.mjs';
const finite=Number.isFinite;
const pt=(p,i)=>usableLandmark(p?.[i],.65)?p[i]:null;
const mid=(a,b)=>a&&b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2}:null;
const dist=(a,b,aspect)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
export function garmentDistance(a,b){
 if(!Array.isArray(a)||!Array.isArray(b)||a.length!==64||b.length!==64||[...a,...b].some(x=>!finite(x)||x<0))return Infinity;
 const sa=a.reduce((x,y)=>x+y,0),sb=b.reduce((x,y)=>x+y,0);
 if(sa<.9||sb<.9||sa>1.1||sb>1.1)return Infinity;
 return Math.sqrt(Math.max(0,1-a.reduce((s,x,i)=>s+Math.sqrt(x*b[i]/(sa*sb)),0)));
}
function nearestTrace(trace,t){
 let best=null,d=.11;for(const s of trace){const x=Math.abs(s.t-t);if(x<=d){d=x;best=s;}}
 if(!best?.pair||!finite(best.y))return null;
 const {a,b}=best.pair,span=b.x-a.x;if(span<.2||span>.8)return null;
 const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
 return {a,b,center,span,shift:best.pair.y-best.y,segment:best.segment};
}
// A bilateral grip wider than the shoulders is an additional observed
// clue during the standing setup, not a proof of bar contact or identity.
function gripEvidence(p,bar,size){
 const shoulders=[pt(p,11),pt(p,12)],wrists=[pt(p,15),pt(p,16)];
 if([...shoulders,...wrists].some(x=>!x)||!bar||size<=0)return false;
 const sx=shoulders.map(p=>p.x).sort((a,b)=>a-b),wx=wrists.map(p=>p.x).sort((a,b)=>a-b),sw=sx[1]-sx[0];
 if(sw<.035||wx[1]-wx[0]<1.25*sw||wx[0]>sx[0]-.03*sw||wx[1]<sx[1]+.03*sw)return false;
 const yAt=x=>bar.a.y+(bar.b.y-bar.a.y)*(x-bar.a.x)/bar.span;
 return wrists.every(p=>p.x>=bar.a.x-.04&&p.x<=bar.b.x+.04&&Math.abs(p.y-yAt(p.x))<=.45*size);
}
function feature(obs,bar,aspect){
 const p=obs?.landmarks,s=mid(pt(p,11),pt(p,12)),h=mid(pt(p,23),pt(p,24));
 if(!s||!h||!bar||!obs.garment)return null;
 const size=dist(s,h,aspect);if(size<.035)return null;
 const yAt=x=>bar.a.y+(bar.b.y-bar.a.y)*(x-bar.a.x)/bar.span;
 const feet=[27,28].map(i=>{const a=pt(p,i);return a?{x:(a.x-bar.center.x)/bar.span,y:a.y-bar.shift}:null;});
 if(!feet.some(Boolean)||s.x<bar.a.x+.04*bar.span||s.x>bar.b.x-.04*bar.span)return null;
 return {obs,s,h,size,relX:(s.x-bar.center.x)/bar.span,relY:(s.y-yAt(s.x))/size,feet,segment:bar.segment,grip:gripEvidence(p,bar,size),barScore:supportScore(p,bar,aspect)};
}
function groupsFor(row,bar,aspect){
 const groups=[];
 for(const obs of row.observations??[]){
  if(!obs||!Array.isArray(obs.landmarks)||obs.landmarks.length!==33)continue;
  const f=feature(obs,bar,aspect);if(!f)continue;
  const matches=groups.filter(g=>g.members.every(m=>torsoAgreement(m.obs,obs,aspect)));
  if(matches.length===1)matches[0].members.push(f);else if(!matches.length)groups.push({members:[f]});
 }
 return groups;
}
function compare(seed,f){
 if(f.segment!==seed.segment)return null;
 const ratio=f.size/seed.size;
 const x=Math.abs(f.relX-seed.relX),y=Math.abs(f.relY-seed.relY),a=garmentDistance(seed.obs.garment,f.obs.garment);
 if(ratio<.55||ratio>1.5||x>.20||y>.48||a>.46)return null;
 const common=seed.feet.map((p,i)=>p&&f.feet[i]?[p,f.feet[i]]:null).filter(Boolean);
 if(!common.length)return null;
 const foot=Math.max(...common.map(([p,q])=>Math.hypot((p.x-q.x)*.55,p.y-q.y)));
 if(foot>.12)return null;
 return x*.9+y*.30+a*.85+foot*2+Math.abs(Math.log(ratio))*.25;
}
function seedChoices(groups){
 const out=[];
 for(const g of groups){
  const choices=g.members.filter(f=>f.barScore!==null&&f.barScore<=.35&&f.feet.some(Boolean)).sort((a,b)=>a.barScore-b.barScore);
  if(!choices.length)continue;
  const full=choices.find(f=>f.obs.view==='full');
  const distinct=new Set(choices.map(f=>f.obs.view)).size;
  if(!full&&distinct<2)continue;
  const gripViews=new Set(choices.filter(f=>f.grip).map(f=>f.obs.view)).size;
  out.push({...((full??choices[0])),gripViews});
 }
 return out.sort((a,b)=>a.barScore-b.barScore);
}
const round=n=>Math.round(n*1000)/1000;
export function trackAthlete(rows,trace,bounds,{width,height}){
 const empty=reason=>({status:'unverified',reason,seedAt:null,observations:[],counts:{matched:0,missing:Array.isArray(rows)?rows.length:0,ambiguous:0},bottom:null,subjectVerified:false});
 if(!Array.isArray(rows)||!rows.length||rows.length>300||!finite(width)||!finite(height)||height<32||width<32||!finite(bounds?.descentStart)||!finite(bounds?.bottomAt))return empty('invalid-input');
 if(rows.some((r,i)=>!finite(r.t)||(i&&r.t<=rows[i-1].t)))return empty('invalid-timing');
 const aspect=width/height;
 const series=rows.map(row=>{const bar=nearestTrace(trace,row.t);return {t:row.t,groups:bar?groupsFor(row,bar,aspect):[]};});
 // Seed only before appreciable descent; require three supporting observations
 // of a single candidate on consecutive measured frames (allow one sparse miss).
 const pre=series.filter(x=>x.t<=bounds.descentStart+.16&&x.t>=bounds.descentStart-.9);
 let run=[],seed=null,seedAt=null;
 for(const f of pre){
  const c=seedChoices(f.groups);
  const gripping=c.filter(x=>x.gripViews>=2);
  if(!c.length||(gripping.length!==1&&c.length>1&&c[1].barScore-c[0].barScore<.12)){run=[];continue;}
  const best=gripping.length===1?gripping[0]:c[0];
  if(run.length&&(f.t-run.at(-1).t>.42||compare(run[0].f,best)===null))run=[];
  run.push({t:f.t,f:best});
  if(run.length>=3){seed=run[0].f;seedAt=run[0].t;break;}
 }
 if(!seed)return empty('no-stable-pre-descent-anchor');
 const obs=[],counts={matched:0,missing:0,ambiguous:0};
 let last=null,pending=null;
 for(const f of series){
  if(f.t<seedAt){obs.push({t:f.t,status:'missing'});counts.missing++;continue;}
  const candidates=[];
  for(const g of f.groups){
   const scores=g.members.map(m=>({m,score:compare(seed,m)})).filter(x=>x.score!==null).sort((a,b)=>a.score-b.score);
   if(!scores.length)continue;
   // Multi-view agreement improves certainty but never averages body parts.
   const distinct=new Set(scores.map(x=>x.m.obs.view)).size;
   const chosen=scores[0];candidates.push({...chosen,views:distinct});
  }
  candidates.sort((a,b)=>a.score-b.score);
  if(!candidates.length){counts.missing++;obs.push({t:f.t,status:'missing'});last=null;pending=null;continue;}
  if(candidates.length>1&&candidates[1].score-candidates[0].score<.14){counts.ambiguous++;obs.push({t:f.t,status:'ambiguous'});last=null;pending=null;continue;}
  const c=candidates[0];
  // Never join a discontinuity or a newly detected spotter into the track.
  const continuous=(a,b)=>b.t-a.t<=.25&&dist(a.m.s,b.m.s,aspect)<=Math.max(.035,.45*seed.size)&&dist(a.m.h,b.m.h,aspect)<=Math.max(.045,.55*seed.size);
  const now={t:f.t,m:c.m};
  if(last&&!continuous(last,now)){last=null;pending=null;}
  if(!last&&f.t>seedAt+.01){
   if(!pending||!continuous(pending,now)){pending=now;counts.missing++;obs.push({t:f.t,status:'missing'});continue;}
  }
  pending=null;last=now;counts.matched++;
  obs.push({t:f.t,status:'candidate',views:c.views,score:round(c.score),landmarks:c.m.obs.landmarks});
 }
 const at=obs.reduce((best,x)=>Math.abs(x.t-bounds.bottomAt)<Math.abs(best.t-bounds.bottomAt)?x:best);
 const bottom=at.status==='candidate'&&Math.abs(at.t-bounds.bottomAt)<=.11?{t:round(at.t),views:at.views,score:at.score,source:'observed-provisional-body',anatomicalDepthVerified:false}:null;
 return {status:bottom?'provisional-bottom':'unverified',reason:bottom?null:'bottom-unobserved-or-ambiguous',seedAt:round(seedAt),counts,observations:obs,bottom,subjectVerified:false};
}
