// Compact learned patch ranker. Training uses only generated equipment-like scenes.
// Scores are not calibrated real-world probabilities. Explicit human confirmation is mandatory.
export const BAR_RECOGNITION_SCHEMA='dc-bar-recognition-synthetic-v1';
const recognitionAngles=Array.from({length:16},(_,i)=>[Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)]);
const recognitionBands=[.12,.26,.42,.65,.88,1.08];
export function recognitionFeatures(rgba,w,h,x,y,r,ratio=1){
 const f=[],rings=[];
 for(const band of recognitionBands){
  const ring=[];let valid=0;
  for(const [a,b] of recognitionAngles){
   const px=Math.round(x+a*r*band*ratio),py=Math.round(y+b*r*band);
   if(px<0||py<0||px>=w||py>=h){ring.push(null);continue;}
   const i=4*(py*w+px);ring.push([rgba[i]/255,rgba[i+1]/255,rgba[i+2]/255]);valid++;
  }
  rings.push(ring);f.push(valid/16);
 }
 for(let j=1;j<rings.length;j++){
  const a=rings[j-1],b=rings[j];let sum=0,sq=0,sign=0,n=0,high=0,opposite=0,on=0;
  const delta=[];
  for(let k=0;k<16;k++){
   if(!a[k]||!b[k]){delta.push(null);continue;}
   const d=(Math.abs(a[k][0]-b[k][0])+Math.abs(a[k][1]-b[k][1])+Math.abs(a[k][2]-b[k][2]))/3;
   const s=(a[k][0]+a[k][1]+a[k][2]-b[k][0]-b[k][1]-b[k][2])/3;
   sum+=d;sq+=d*d;sign+=s;n++;if(d>.14)high++;delta.push(d);
  }
  for(let k=0;k<8;k++)if(delta[k]!==null&&delta[k+8]!==null){opposite+=Math.abs(delta[k]-delta[k+8]);on++;}
  f.push(n?sum/n:0,n?Math.sqrt(Math.max(0,sq/n-(sum/n)**2)):0,n?Math.abs(sign)/n:0,high/16,on?1-opposite/on:0);
 }
 return f;
}
export function recognitionScore(features,model){
 if(features.length!==model.mean.length)throw Error('Feature dimensions');
 const z=features.map((v,i)=>(v-model.mean[i])/model.scale[i]);
 const hidden=model.hidden.map((row,i)=>Math.tanh(row.reduce((sum,w,j)=>sum+w*z[j],model.hiddenBias[i])));
 const logit=model.out.reduce((sum,w,i)=>sum+w*hidden[i],model.outBias);
 return 1/(1+Math.exp(-Math.max(-30,Math.min(30,logit))));
}
export function recognizeBarProposals(rgba,w,h,model,{limit=5}={}){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<40||h<40||w>400||h>400||rgba?.length!==w*h*4||!Number.isInteger(limit)||limit<1||limit>8||model?.schema!==BAR_RECOGNITION_SCHEMA)throw Error('Invalid recognition frame/model');
 const raw=[],radii=[9,13,18,25,35,49,65].filter(r=>r<=Math.min(w,h)*.42);
 // Multiscale search independent from the contour proposal generator.
 for(const r of radii)for(const ratio of [1,.67]){
  const step=Math.max(4,Math.round(r*.22));
  for(let y=4;y<h-4;y+=step)for(let x=4;x<w-4;x+=step){
   const f=recognitionFeatures(rgba,w,h,x,y,r,ratio);
   if(f[0]<.75||f[1]<.75||f[5]<.5||Math.max(f[6],f[11],f[16],f[21],f[26])<.035)continue;
   const score=recognitionScore(f,model);if(score>=model.threshold)raw.push({x,y,radius:r,ratio,score,coverage:null,method:'learned-synthetic'});
  }
 }
 raw.sort((a,b)=>b.score-a.score);const out=[];
 for(const p of raw){if(out.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<=Math.max(6,Math.min(p.radius,q.radius)*.35)))continue;out.push({...p,id:out.length+1,score:Math.round(p.score*1000)/1000});if(out.length>=limit)break;}
 return out;
}
/** Local, manually reviewed annotations; no images or personal identity in export. */
export function addBarAnnotation(rows,{session,time,lift,visibility,x=null,y=null}){
 if(!Array.isArray(rows)||rows.length>=5000||typeof session!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(session)||!Number.isFinite(time)||time<0||!['squat','bench','deadlift'].includes(lift)||!['visible','obscured','absent','uncertain'].includes(visibility))throw Error('Invalid annotation');
 if(visibility==='visible'&&(![x,y].every(Number.isFinite)||x<0||x>1||y<0||y>1))throw Error('Visible hub needs a point');
 const row={session,time:Math.round(time*1000)/1000,lift,visibility,x:visibility==='visible'?x:null,y:visibility==='visible'?y:null};
 return [...rows.filter(r=>r.session!==session||Math.abs(r.time-row.time)>.02),row];
}

// Real-data exploratory classifier. The synthetic classifier remains unchanged and available.
export const BAR_REAL_SCHEMA='dc-bar-recognition-real-exploratory-v1';
export function recognizeRealBarProposals(rgba,w,h,model,{limit=5}={}){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<40||h<40||w>400||h>400||rgba?.length!==w*h*4||!Number.isInteger(limit)||limit<1||limit>8||model?.schema!==BAR_REAL_SCHEMA)throw Error('Invalid real recognition frame/model');
 const raw=[],radii=[9,13,18,23,28,34,42,53,65].filter(r=>r<=Math.min(w,h)*.45);
 for(const r of radii)for(const ratio of [1,.75,.5]){
  const step=Math.max(4,Math.round(r*.20));
  for(let y=4;y<h-4;y+=step)for(let x=4;x<w-3;x+=step){
   const f=recognitionFeatures(rgba,w,h,x,y,r,ratio);
   if(f[0]<.75||f[1]<.65||f[5]<.35||Math.max(f[6],f[11],f[16],f[21],f[26])<.035)continue;
   const score=recognitionScore(f,model);if(score>=model.threshold)raw.push({x,y,radius:r,ratio,score,coverage:null,method:'learned-real-exploratory'});
  }
 }
 raw.sort((a,b)=>b.score-a.score);const out=[];
 for(const p of raw){if(out.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<=Math.max(6,Math.min(p.radius,q.radius)*.35)))continue;out.push({...p,id:out.length+1,score:Math.round(p.score*1000)/1000});if(out.length>=limit)break;}
 return out;
}
