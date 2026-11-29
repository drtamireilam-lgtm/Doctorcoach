// Deterministic engineering scenes, not real videos or model-training data.
export const CONTEXT_FIXTURE={width:180,height:320,fps:30};
function crfPixel(x,y,variant){let n=(Math.imul(x+41,73856093)^Math.imul(y+37,19349663)^Math.imul(variant+3,83492791))>>>0;n^=n>>>13;n=Math.imul(n,1274126177)>>>0;return 65+n%165;}
export function contextFrame({x,y,visible=true,duplicates=[],variant=0,w=CONTEXT_FIXTURE.width,h=CONTEXT_FIXTURE.height,illumination=0}={}){
 const a=new Uint8Array(w*h*4);for(let i=0;i<a.length;i+=4){a[i]=a[i+1]=a[i+2]=42;a[i+3]=255;}
 for(const p of [...(visible?[{x,y,variant}]:[]),...duplicates]){
  const cx=Math.round(p.x),cy=Math.round(p.y);
  for(let dy=-14;dy<=14;dy++)for(let dx=-14;dx<=14;dx++){
   if(cx+dx<0||cy+dy<0||cx+dx>=w||cy+dy>=h)continue;
   // The distractor can share the centre while its surrounding hub is different.
   const model=p.sameCentre&&Math.max(Math.abs(dx),Math.abs(dy))<=4?variant:p.variant??variant;
   const v=Math.max(0,Math.min(255,crfPixel(dx,dy,model)+illumination)),i=((cy+dy)*w+cx+dx)*4;a[i]=a[i+1]=a[i+2]=v;a[i+3]=255;
  }
 }return a;
}
export function contextScenario(lift,kind='fast-gap'){
 const dir=lift==='squat'||lift==='bench'?1:-1,baseY=dir===1?102:230,variant=lift==='squat'?11:lift==='bench'?23:37,rows=[];
 for(let i=0;i<43;i++){
  const visible=i<10||i>=24,dist=kind==='slow-gap'?i:kind==='reversal-gap'?(i<15?i*3:45-(i-15)*3):(i<=29?i*3:(29*3-(i-29)*2)),x=86+(lift==='bench'?Math.floor(i*.35):0),y=baseY+dir*dist;
  const duplicates=kind==='identical-distractor'&&i>=24?[{x:x+33,y,variant}]:kind==='centre-lookalike'&&i>=24?[{x:x+33,y,variant:variant+91,sameCentre:true}]:[];
  rows.push({t:i/30,x,y,visible,rgba:contextFrame({x,y,visible,duplicates,variant,illumination:i>=24?12:0})});
 }return rows;
}
