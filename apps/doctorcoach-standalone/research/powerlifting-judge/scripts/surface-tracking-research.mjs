// Research-only visual patch tracking seeded by two manually placed surface marks.
// A tracked patch is NOT anatomical ground truth and NEVER issues a depth verdict.
import fs from 'node:fs';
import {PatchTracker} from '../src/tracker.mjs';
import {validatePoseTrace} from '../src/pose.mjs';
import {simpleNearestPose} from '../src/simple-review.mjs';
const point=(p)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
const dist=(a,b,w,h)=>Math.hypot((a.x-b.x)*w,(a.y-b.y)*h);
function centers(sample,side){
 if(sample?.status!=='measured'||sample.personCount!==1)return null;
 const hip=sample.points?.[side==='left'?23:24],knee=sample.points?.[side==='left'?25:26];
 return point(hip)&&point(knee)&&hip.visibility>=.65&&knee.visibility>=.65?{hip,knee}:null;
}
function trackPoint(prev,next,w,h,p,config){
 try{
  const a=new PatchTracker(prev,w,h,p.x*w,p.y*h,config).next(next);
  if(!a.ok)return {ok:false,reason:'forward-'+a.reason};
  const b=new PatchTracker(next,w,h,a.x,a.y,config).next(prev);
  if(!b.ok)return {ok:false,reason:'reverse-'+b.reason};
  if(Math.hypot(b.x-p.x*w,b.y-p.y*h)>2.5)return {ok:false,reason:'round-trip'};
  return {ok:true,p:{x:a.x/w,y:a.y/h},score:Math.min(a.score,b.score)};
 }catch(e){return {ok:false,reason:'low-texture-or-border'};}
}
export function trackSurfaceSequence(frames,seed,{width:w,height:h,side,maxSeconds=4}={}){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<20||h<20||!['left','right'].includes(side)||!point(seed?.hip)||!point(seed?.knee)||!Array.isArray(frames)||!frames.length||!Number.isFinite(maxSeconds)||maxSeconds<=0||maxSeconds>6)throw Error('Invalid tracking input');
 const first=frames[0],start=centers(first.pose,side),config={radius:5,search:12,minScore:.80,minMargin:.025};
 if(!start)return {rows:frames.map(f=>({t:f.t,status:'withheld',reason:'seed-pose-unavailable'})),officialJudgment:null};
 const span=dist(start.hip,start.knee,w,h);
 if(span<Math.min(w,h)*.04||['hip','knee'].some(k=>dist(seed[k],start[k],w,h)>Math.max(12,span*.55)))return {rows:frames.map(f=>({t:f.t,status:'withheld',reason:'seed-not-near-expected-joint'})),officialJudgment:null};
 const origin={hip:{...seed.hip},knee:{...seed.knee}},rows=[{t:first.t,status:'manual-seed',marks:origin,officialJudgment:null}];
 let marks=origin,prior=first,loss=null;
 for(const f of frames.slice(1)){
  let row={t:f.t,status:'withheld',officialJudgment:null};
  if(loss)row.reason='requires-new-manual-seed';
  else if(f.t<=prior.t||f.t-prior.t>.25||f.t-first.t>maxSeconds){row.reason='gap-or-window-limit';loss=row.reason;}
  else{
   const c=centers(f.pose,side);
   if(!c){row.reason='pose-unavailable-or-ambiguous';loss=row.reason;}
   else {
    const a=trackPoint(prior.gray,f.gray,w,h,marks.hip,config),b=trackPoint(prior.gray,f.gray,w,h,marks.knee,config);
    if(!a.ok||!b.ok){row.reason='patch-lost:'+(!a.ok?a.reason:b.reason);loss=row.reason;}
    else{
     const next={hip:a.p,knee:b.p};
     const limit=Math.max(5,span*.28);
     const drift=['hip','knee'].some(k=>{
       const off={x:next[k].x-c[k].x,y:next[k].y-c[k].y},baseline={x:origin[k].x-start[k].x,y:origin[k].y-start[k].y};
       return dist(off,baseline,w,h)>limit||dist(next[k],c[k],w,h)>Math.max(12,span*.60);
     });
     if(drift){row.reason='surface-patch-disagrees-with-joint-motion';loss=row.reason;}
     else{marks=next;row={t:f.t,status:'estimated-track',marks,score:Math.min(a.score,b.score),officialJudgment:null};prior=f;}
    }
   }
  }
  rows.push(row);
 }
 return {schema:'dc-surface-tracking-research-v1',side,rows,officialJudgment:null};
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const [input,output]=process.argv.slice(2);const data=JSON.parse(fs.readFileSync(input,'utf8'));
 const trace=validatePoseTrace(JSON.parse(fs.readFileSync(data.trace,'utf8')));
 const bytes=fs.readFileSync(data.framesRaw);
 const count=data.times.length,w=data.width,h=data.height,stride=w*h;
 if(bytes.length!==count*stride)throw Error('Invalid frame count');
 const frames=data.times.map((t,i)=>({t,gray:bytes.subarray(i*stride,(i+1)*stride),pose:simpleNearestPose(trace.samples,t,.025)}));
 const result=trackSurfaceSequence(frames,data.seed,{width:w,height:h,side:data.side,maxSeconds:4});
 fs.writeFileSync(output,JSON.stringify(result,null,2));console.log({seed:result.rows.filter(x=>x.status==='manual-seed').length,estimated:result.rows.filter(x=>x.status==='estimated-track').length,withheld:result.rows.filter(x=>x.status==='withheld').length,firstLoss:result.rows.find(x=>x.status==='withheld')?.reason});
}
