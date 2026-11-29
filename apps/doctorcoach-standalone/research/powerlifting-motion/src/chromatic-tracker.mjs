// Experimental manually seeded colored-plate tracker. Color-only observations remain provisional.
import {PatchTracker,grayscale} from './tracker.mjs';
function chHue(r,g,b){
 const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;if(max<55||d<32||d/max<.27)return null;
 const h=max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d;return (h/6+1)%1;
}
const chDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const chHueDistance=(a,b)=>Math.min(Math.abs(a-b),1-Math.abs(a-b));
export class ChromaticHubTracker{
 constructor(rgba,w,h,x,y){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<40||h<40||w>400||h>400||rgba.length!==w*h*4||![x,y].every(Number.isFinite)||x<0||x>=w||y<0||y>=h)throw Error('Invalid seed');
  this.w=w;this.h=h;this.x=x;this.y=y;this.lost=false;this.lastTime=null;this.provisional=0;this.pendingBreak=false;
  const hues=[];for(let j=Math.max(0,Math.round(y)-28);j<Math.min(h,Math.round(y)+29);j++)for(let i=Math.max(0,Math.round(x)-28);i<Math.min(w,Math.round(x)+29);i++){const d=Math.hypot(i-x,j-y);if(d<7||d>28)continue;const k=(j*w+i)*4,hue=chHue(rgba[k],rgba[k+1],rgba[k+2]);if(hue!==null)hues.push(hue);}
  const bins=Array.from({length:24},(_,i)=>({h:i/24,n:hues.filter(v=>chHueDistance(v,i/24)<.055).length})).sort((a,b)=>b.n-a.n);
  if(!bins.length||bins[0].n<65||bins[0].n<hues.length*.60)throw Error('No dominant colored plate');
  this.hue=bins[0].h;const c=this.components(rgba,{x,y}).filter(q=>chDistance(q,{x,y})<=15).sort((a,b)=>chDistance(a,{x,y})-chDistance(b,{x,y}));
  if(c.length!==1)throw Error('Ambiguous colored plate seed');this.seed=c[0];this.offset={x:(x-this.seed.x)/this.seed.width,y:(y-this.seed.y)/this.seed.height};
  this.lastColor=this.seed;this.patches=[];const g=grayscale(rgba,w,h);
  for(const radius of [4,6,9]){try{this.patches.push(new PatchTracker(g,w,h,x,y,{radius,search:8,minScore:.80,minMargin:.025}));}catch{}}
  if(this.patches.length<1)throw Error('No distinctive plate detail');
 }
 components(rgba,p){
  const w=this.w,h=this.h,rad=52,left=Math.max(0,Math.floor(p.x-rad)),top=Math.max(0,Math.floor(p.y-rad)),right=Math.min(w-1,Math.ceil(p.x+rad)),bottom=Math.min(h-1,Math.ceil(p.y+rad)),rw=right-left+1,rh=bottom-top+1;
  const mask=new Uint8Array(rw*rh);
  for(let y=0;y<rh;y++)for(let x=0;x<rw;x++){const k=((top+y)*w+left+x)*4,hue=chHue(rgba[k],rgba[k+1],rgba[k+2]);if(hue!==null&&chHueDistance(hue,this.hue)<.065)mask[y*rw+x]=1;}
  const result=[];
  for(let i=0;i<mask.length;i++)if(mask[i]){
   const q=[i];mask[i]=0;let sumX=0,sumY=0,x0=rw,x1=0,y0=rh,y1=0,touch=false;
   for(let j=0;j<q.length;j++){const k=q[j],x=k%rw,y=Math.floor(k/rw);sumX+=x;sumY+=y;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);if(!x||x===rw-1||!y||y===rh-1)touch=true;for(const n of [x?k-1:-1,x<rw-1?k+1:-1,y?k-rw:-1,y<rh-1?k+rw:-1])if(n>=0&&mask[n]){mask[n]=0;q.push(n);}}
   const width=x1-x0+1,height=y1-y0+1,area=q.length,fill=area/(width*height);
   if(!touch&&area>=65&&width>=9&&height>=9&&fill>=.34&&Math.min(width,height)/Math.max(width,height)>=.27)result.push({x:sumX/area+left,y:sumY/area+top,width,height,area,fill});
  }return result;
 }
 fail(reason){this.lost=true;return {ok:false,reason,metricEligible:false};}
 next(rgba,t){
  if(this.lost)return this.fail('reseed-required');
  if(rgba.length!==this.w*this.h*4||!Number.isFinite(t)||(this.lastTime!==null&&(t<=this.lastTime||t-this.lastTime>.20)))return this.fail('frame-discontinuity');
  const dt=this.lastTime===null?1/30:t-this.lastTime;this.lastTime=t;
  const maxMove=Math.min(24,Math.max(7,dt*180));
  const options=this.components(rgba,this.lastColor).filter(c=>chDistance(c,this.lastColor)<=maxMove&&c.area>=this.seed.area*.55&&c.area<=this.seed.area*1.6&&c.height>=this.seed.height*.68&&c.height<=this.seed.height*1.45&&c.width>=this.seed.width*.55&&c.width<=this.seed.width*1.5);
  if(options.length!==1)return this.fail('colored-plate-missing-or-ambiguous');
  const c=options[0],expected={x:c.x+this.offset.x*c.width,y:c.y+this.offset.y*c.height},gray=grayscale(rgba,this.w,this.h),hits=[];
  for(const p of this.patches){p.x=Math.round(expected.x);p.y=Math.round(expected.y);if(!p.fits(p.x,p.y))continue;const r=p.next(gray);if(r.ok&&chDistance(r,expected)<=7)hits.push(r);}
  const g=hits.filter(a=>hits.every(b=>chDistance(a,b)<=3));let chosen=expected,metricEligible=false;
  if(g.length>=2){chosen={x:g.reduce((s,p)=>s+p.x,0)/g.length,y:g.reduce((s,p)=>s+p.y,0)/g.length};metricEligible=true;}
  else if(g.length===1&&g[0].score>=.92){chosen=g[0];metricEligible=true;}
  if(chDistance(chosen,this)>maxMove+5||chosen.x<0||chosen.x>=this.w||chosen.y<0||chosen.y>=this.h)return this.fail('chromatic-hub-jump');
  this.provisional=metricEligible?0:this.provisional+1;if(this.provisional>5)return this.fail('chromatic-only-limit');
  const breakBefore=metricEligible&&this.pendingBreak;this.pendingBreak=!metricEligible;this.lastColor=c;this.x=chosen.x;this.y=chosen.y;
  return {ok:true,x:this.x,y:this.y,metricEligible,breakBefore,evidence:metricEligible?'color-and-immutable-appearance':'color-only-provisional',score:g.length?Math.min(...g.map(p=>p.score)):null};
 }
}
