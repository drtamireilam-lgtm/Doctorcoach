// A manually seeded red plate with independent visible shaft-line evidence.
// Shape alone is provisional; a cut or competing plate requires reselection.
import {BenchAdaptiveTracker} from './bench-adaptive.mjs';
import {grayscale} from './tracker.mjs';
import {makeSceneSignature,compareSceneSignatures} from './athlete-scope.mjs';
const pcDist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function pcScene(g,w,h){const a=new Uint8Array(32*18*4);for(let y=0;y<18;y++)for(let x=0;x<32;x++){const j=(y*32+x)*4,v=g[Math.floor((y+.5)*h/18)*w+Math.floor((x+.5)*w/32)];a[j]=a[j+1]=a[j+2]=v;a[j+3]=255;}return makeSceneSignature(a);}
function pcRed(r,g,b){return r>45&&r>g*1.16&&r>b*1.09&&r-g>=14;}
function pcComponents(rgba,w,h,center,rx,ry){
 const x0=Math.max(0,Math.floor(center.x-rx)),y0=Math.max(0,Math.floor(center.y-ry)),x1=Math.min(w-1,Math.ceil(center.x+rx)),y1=Math.min(h-1,Math.ceil(center.y+ry)),ww=x1-x0+1,hh=y1-y0+1,m=new Uint8Array(ww*hh),out=[];
 for(let y=0;y<hh;y++)for(let x=0;x<ww;x++){const i=((y+y0)*w+x+x0)*4;if(pcRed(rgba[i],rgba[i+1],rgba[i+2]))m[y*ww+x]=1;}
 for(let i=0;i<m.length;i++)if(m[i]){
  const q=[i];m[i]=0;let sx=0,sy=0,left=ww,right=0,top=hh,bottom=0,touch=false;
  for(let j=0;j<q.length;j++){const k=q[j],x=k%ww,y=Math.floor(k/ww);sx+=x;sy+=y;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);if(x===0||x===ww-1||y===0||y===hh-1)touch=true;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){if(!dx&&!dy||Math.abs(dx)+Math.abs(dy)>2||x+dx<0||x+dx>=ww||y+dy<0||y+dy>=hh)continue;const z=k+dy*ww+dx;if(m[z]){m[z]=0;q.push(z);}}}
  if(!touch&&q.length>=20)out.push({x:sx/q.length+x0,y:sy/q.length+y0,area:q.length,width:right-left+1,height:bottom-top+1});
 }return out;
}
function pcCore(rgba,w,h,at,seed){
 const rx=seed.width*.72+4,ry=seed.height*.64+4,pts=[];
 for(let y=Math.max(0,Math.floor(at.y-ry));y<=Math.min(h-1,Math.ceil(at.y+ry));y++)for(let x=Math.max(0,Math.floor(at.x-rx));x<=Math.min(w-1,Math.ceil(at.x+rx));x++){const i=(y*w+x)*4;if(pcRed(rgba[i],rgba[i+1],rgba[i+2]))pts.push({x,y});}
 if(pts.length<seed.area*.55||pts.length>seed.area*1.65)return null;
 const quant=(a,q)=>a[Math.round((a.length-1)*q)],xs=pts.map(p=>p.x).sort((a,b)=>a-b),ys=pts.map(p=>p.y).sort((a,b)=>a-b),x0=quant(xs,.03),x1=quant(xs,.97),y0=quant(ys,.03),y1=quant(ys,.97),core=pts.filter(p=>p.x>=x0&&p.x<=x1&&p.y>=y0&&p.y<=y1);
 if(core.length<seed.area*.48)return null;
 return {x:core.reduce((n,p)=>n+p.x,0)/core.length,y:core.reduce((n,p)=>n+p.y,0)/core.length,area:pts.length,width:x1-x0+1,height:y1-y0+1,fragmented:true};
}
function pcLine(g,w,h,x,y,side,scale){
 let best=null;
 const from=Math.max(3,Math.round(4*scale)),to=Math.max(from+5,Math.round(15*scale)),s=Math.max(2,Math.round(2*scale));
 for(const slope of [-.25,-.125,0,.125,.25])for(let dy=-Math.ceil(2*scale);dy<=Math.ceil(2*scale);dy++){
  let total=0,good=0,n=0;
  for(let j=from;j<=to;j++){const xx=Math.round(x)+j*side,yy=Math.round(y+dy+j*slope*side);if(xx<0||xx>=w||yy-s<0||yy+s>=h)continue;const p=g[yy*w+xx],up=g[(yy-s)*w+xx],down=g[(yy+s)*w+xx],score=Math.min(p-up,p-down);total+=Math.max(-20,Math.min(65,score));if(score>=5)good++;n++;}
  if(n<to-from+1||good/n<.55)continue;const score=total/n;if(!best||score>best.score)best={score,dy,side,slope};
 }return best;
}
export class PlateContourTracker{
 constructor(rgba,w,h,x,y){
  if(![w,h].every(Number.isInteger)||Math.min(w,h)<60||w*h*4!==rgba?.length||![x,y].every(Number.isFinite))throw Error('Invalid plate seed');
  this.w=w;this.h=h;this.scale=Math.max(w,h)/320;const s=this.scale;
  this.rx=28*s;this.ry=36*s;
  const c=pcComponents(rgba,w,h,{x,y},this.rx,this.ry).filter(q=>pcDist(q,{x,y})<=9*s&&q.area>=80*s*s&&q.height>=14*s&&q.width>=8*s&&q.area/(q.height*q.width)>.35).sort((a,b)=>b.area-a.area);
  if(!c.length||c[1]?.area>=c[0].area*.35)throw Error('No unique red plate silhouette');this.seed=c[0];this.last=c[0];this.offset={x:(x-c[0].x)/c[0].width,y:(y-c[0].y)/c[0].height};
  if(Math.abs(this.offset.x)>.3||Math.abs(this.offset.y)>.2)throw Error('Select the visible plate hub, not its edge');
  const g=grayscale(rgba,w,h);this.signature=pcScene(g,w,h);const line=[pcLine(g,w,h,x,y,-1,s),pcLine(g,w,h,x,y,1,s)].filter(Boolean).sort((a,b)=>b.score-a.score)[0];
  if(!line||line.score<6)throw Error('Visible metal shaft witness required');this.side=line.side;this.lineScore=line.score;this.appearance=new BenchAdaptiveTracker(rgba,w,h,x,y);this.lastTime=null;this.pendingBreak=false;this.lost=false;this.provisionalAt=null;
 }
 next(rgba,t){
  const fail=reason=>{this.lost=true;return {ok:false,metricEligible:false,reason};};
  if(this.lost)return fail('contour-reseed-required');
  if(rgba?.length!==this.w*this.h*4||!Number.isFinite(t)||t<0||this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.16))return fail('contour-time-discontinuity');
  const dt=this.lastTime===null?1/30:t-this.lastTime;this.lastTime=t;
  const g=grayscale(rgba,this.w,this.h),sig=pcScene(g,this.w,this.h);if(compareSceneSignatures(this.signature,sig).cut)return fail('contour-scene-discontinuity');this.signature=sig;
  const s=this.scale,max=Math.max(7,dt*150)*s,seed=this.seed;
  const cs=pcComponents(rgba,this.w,this.h,this.last,this.rx,this.ry).filter(q=>pcDist(q,this.last)<=max&&q.area>=seed.area*.52&&q.area<=seed.area*1.7&&q.height>=seed.height*.72&&q.height<=seed.height*1.32&&q.width>=seed.width*.6&&q.width<=seed.width*1.5&&q.area/(q.width*q.height)>.35).sort((a,b)=>b.area-a.area);
  if(cs.length>1)return fail('contour-competing-plate');
  const core=cs.length?null:pcCore(rgba,this.w,this.h,this.last,seed);
  if(!cs.length&&(!core||pcDist(core,this.last)>max||core.height<seed.height*.68||core.height>seed.height*1.32||core.width<seed.width*.6||core.width>seed.width*1.5))return fail('contour-plate-unavailable');
  const c=cs[0]??core,x=c.x+this.offset.x*c.width,y=c.y+this.offset.y*c.height,line=pcLine(g,this.w,this.h,x,y,this.side,s);
  // A shape centroid may drift under occlusion. No measurement without a visible
  // line in the same image, and the actual shaft line can correct the estimate only inside the small fixed search band.
  const p=this.appearance.lost?null:this.appearance.next(rgba,t),agree=p?.ok&&p.metricEligible===true&&pcDist(p,{x,y})<=3*s,shaft=!!line&&line.score>=Math.max(10,this.lineScore*(c.fragmented?.85:.65))&&Math.abs(line.dy)<=Math.max(1,(c.fragmented?1:2)*s);
  const eligible=!!(agree||shaft);
  this.last=c;this.provisionalAt=eligible?null:this.provisionalAt??t;if(this.provisionalAt!==null&&t-this.provisionalAt>2)return fail('contour-shaft-unavailable');
  const breakBefore=eligible&&this.pendingBreak;this.pendingBreak=!eligible;
  return {ok:true,x:agree?p.x:x,y:agree?p.y:shaft?y+line.dy:y,metricEligible:eligible,breakBefore:breakBefore||agree&&p.breakBefore===true,recovered:agree&&p.recovered===true,score:agree?p.score:shaft?Math.min(1,line.score/this.lineScore):null,evidence:agree?'red-silhouette-and-observed-texture':shaft?'red-silhouette-and-visible-shaft':'red-silhouette-provisional'};
 }
}
