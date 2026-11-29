// Colour-independent geometric plate/hub proposals, not a trained object detector.
// The score ranks image evidence only. A human must confirm identity before tracking.
export const BAR_DETECTION_VERSION='dc-bar-proposals-v1';
const BAR_ANGLES=Array.from({length:32},(_,i)=>[Math.cos(i*Math.PI/16),Math.sin(i*Math.PI/16)]);
function barGradient(rgba,w,h){
 const dx=new Float32Array(w*h),dy=new Float32Array(w*h),strength=new Float32Array(w*h);
 // Select strongest RGB gradient to also detect equal-luminance colour boundaries.
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const i=y*w+x;let best=0,gx=0,gy=0;
  for(let c=0;c<3;c++){const a=4*i+c,xx=rgba[a+4]-rgba[a-4],yy=rgba[a+4*w]-rgba[a-4*w],m=xx*xx+yy*yy;if(m>best){best=m;gx=xx;gy=yy;}}
  const m=Math.sqrt(best);if(m>=26){dx[i]=gx/m;dy[i]=gy/m;strength[i]=m;}
 }return {dx,dy,strength};
}
function barRingEvidence(g,w,h,cx,cy,r,ratio){
 let hit=0,quadrants=[0,0,0,0],polarity=0,mag=0;
 for(let i=0;i<BAR_ANGLES.length;i++){
  const [ux,uy]=BAR_ANGLES[i],nx=ux/ratio,ny=uy,norm=Math.hypot(nx,ny);
  let best=0,sign=0;
  for(let d=-2;d<=2;d++){
   const x=Math.round(cx+(r+d)*ratio*ux),y=Math.round(cy+(r+d)*uy);
   if(x<1||x>=w-1||y<1||y>=h-1)continue;
   const k=y*w+x,dot=(g.dx[k]*nx+g.dy[k]*ny)/norm,score=Math.abs(dot)*Math.min(g.strength[k],120);
   if(Math.abs(dot)>=.68&&score>best){best=score;sign=Math.sign(dot);}
  }
  if(best>=22){hit++;quadrants[Math.floor(i/8)]++;polarity+=sign;mag+=best;}
 }
 return {coverage:hit/32,quadrants:quadrants.filter(q=>q>=3).length,coherence:hit?Math.abs(polarity)/hit:0,contrast:hit?mag/hit:0};
}
export function detectBarProposals(rgba,w,h,{limit=5}={}){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<40||h<40||w>400||h>400||rgba?.length!==w*h*4||!Number.isInteger(limit)||limit<1||limit>8)throw Error('Invalid proposal frame');
 const g=barGradient(rgba,w,h),edges=[];
 for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){const k=y*w+x;if(g.strength[k]>=40)edges.push({x,y,k});}
 const maxR=Math.min(76,Math.floor(Math.min(w,h)*.45)),radii=[];
 for(let r=8;r<=maxR;r+=r<20?2:r<40?3:5)radii.push(r);
 const raw=[];
 for(const ratio of [1,.8,.6]){
  for(const r of radii){
   const votes=new Uint16Array(w*h);
   for(const e of edges){
    const nx=g.dx[e.k],ny=g.dy[e.k],den=Math.hypot(ratio*nx,ny);
    // Ellipse normal -> radial offset along the semiaxes.
    const ox=r*ratio*ratio*nx/den,oy=r*ny/den;
    for(const sign of [-1,1]){const x=Math.round(e.x+sign*ox),y=Math.round(e.y+sign*oy);if(x>3&&x<w-4&&y>3&&y<h-4)votes[y*w+x]++;}
   }
   // Vote peaks are only a fast candidate generator. Verify full angular support.
   const peaks=[];
   for(let y=4;y<h-4;y++)for(let x=4;x<w-4;x++){
    const k=y*w+x,n=votes[k];if(n<4||n<votes[k-1]||n<votes[k+1]||n<votes[k-w]||n<votes[k+w])continue;
    const weight=n+votes[k-1]+votes[k+1]+votes[k-w]+votes[k+w];
    peaks.push({x,y,weight});
   }
   peaks.sort((a,b)=>b.weight-a.weight);
   for(const p of peaks.slice(0,18)){
    const ev=barRingEvidence(g,w,h,p.x,p.y,r,ratio);
    if(ev.coverage<.55||ev.quadrants<3||ev.coherence<.32)continue;
    let inner=0;
    for(const ir of [3,5,7,Math.round(r*.35)])if(ir<r*.65){const a=barRingEvidence(g,w,h,p.x,p.y,ir,ratio);inner=Math.max(inner,a.coverage*a.coherence);}
    const score=.54*ev.coverage+.17*ev.coherence+.13*inner+.10*Math.min(1,ev.contrast/80)+.06*Math.min(1,r/22);
    raw.push({x:p.x,y:p.y,radius:r,ratio,score,coverage:ev.coverage,innerEvidence:inner});
   }
  }
 }
 raw.sort((a,b)=>b.score-a.score);const out=[];
 for(const p of raw){
  if(out.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<=Math.max(5,Math.min(q.radius,p.radius)*.35)))continue;
  out.push({...p,id:out.length+1,score:Math.round(p.score*1000)/1000,coverage:Math.round(p.coverage*1000)/1000});if(out.length===limit)break;
 }
 return out;
}
/** Match a proposal and same-video, single-person pose by timestamp. No inference of contact or athlete identity. */
export function barPoseContext(proposal,poseSamples,{time,width,height,sameVideo=false,maxOffset=.12}={}){
 if(!sameVideo||!proposal||![time,width,height,proposal.x,proposal.y].every(Number.isFinite)||width<=0||height<=0||!Array.isArray(poseSamples)||!Number.isFinite(maxOffset)||maxOffset<0||maxOffset>.12)return null;
 const sample=poseSamples.reduce((best,s)=>Number.isFinite(s?.t)&&Math.abs(s.t-time)<Math.abs((best?.t??Infinity)-time)?s:best,null);
 if(!sample||sample.status!=='measured'||Math.abs(sample.t-time)>maxOffset||!Array.isArray(sample.points))return null;
 const distances=[15,16].map(i=>{const p=sample.points[i];return p&&[p.x,p.y].every(Number.isFinite)?Math.round(Math.hypot(p.x*width-proposal.x,p.y*height-proposal.y)/height*1000)/1000:null;});
 return {sampleTime:sample.t,offsetSeconds:Math.round(Math.abs(sample.t-time)*1000)/1000,wristDistanceImageHeights:distances,notContactEvidence:true};
}

/** Image-only ring evidence at a supplied point; not a calibrated probability. */
export function localBarContourEvidence(rgba,w,h,x,y,radius,ratio){
 if(![x,y,radius,ratio].every(Number.isFinite)||radius<6||radius>76||ratio<.35||ratio>1||rgba.length!==w*h*4)return null;
 const g=barGradient(rgba,w,h);let best=null;
 for(const scale of [.85,1,1.15]){
  const r=Math.max(6,Math.min(76,radius*scale)),e=barRingEvidence(g,w,h,x,y,r,ratio);
  const score=e.coverage*.7+e.coherence*.3;
  if(!best||score>best.score)best={...e,score};
 }
 return best;
}

/** Seed-relative plate contour prior. The selected hub remains the measured point;
 * fitting an ellipse does not permit moving it to an unobserved plate center. */
export function makeSeededPlateReference(rgba,w,h,x,y){
 if(![x,y].every(Number.isFinite)||rgba?.length!==w*h*4||w<40||h<40)return null;const g=barGradient(rgba,w,h),candidates=[];
 const maxR=Math.min(42,Math.floor(Math.min(w,h)*.24));for(let r=12;r<=maxR;r+=2)for(const ratio of [.6,.8,1])for(let dy=-5;dy<=5;dy+=2)for(let dx=-9;dx<=9;dx+=2){const cx=x+dx,cy=y+dy,e=barRingEvidence(g,w,h,cx,cy,r,ratio);if(e.coverage<.60||e.quadrants<3||e.coherence<.50)continue;const score=.68*e.coverage+.22*e.coherence+.10*Math.min(1,r/24);candidates.push({dx,dy,radius:r,ratio,score});}
 candidates.sort((a,b)=>b.score-a.score);const best=candidates[0];if(!best)return null;return {dx:best.dx,dy:best.dy,radius:best.radius,ratio:best.ratio};
}
export function checkSeededPlateCandidates(rgba,w,h,candidates,prior){
 if(!prior||!Array.isArray(candidates)||rgba?.length!==w*h*4)return [];const g=barGradient(rgba,w,h),out=[];for(const p of candidates){let best=null;for(const scale of [.85,1,1.15])for(const ratio of [prior.ratio,Math.max(.5,prior.ratio-.2),Math.min(1,prior.ratio+.2)])for(const dx of [-2,0,2])for(const dy of [-2,0,2]){const e=barRingEvidence(g,w,h,p.x+prior.dx*scale+dx,p.y+prior.dy*scale+dy,prior.radius*scale,ratio);if(e.coverage<.55||e.quadrants<3||e.coherence<.42)continue;const score=.7*e.coverage+.3*e.coherence;if(!best||score>best.score)best={score,coverage:e.coverage,coherence:e.coherence};}if(best&&p.score>=.83)out.push({...p,plateConfidence:best.score,combined:.75*p.score+.25*best.score});}return out.sort((a,b)=>b.combined-a.combined);
}
