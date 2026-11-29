// Generated, smooth asymmetric texture with known image-plane transform. Not real bars.
export const AFFINE_FIXTURE={width:180,height:320,fps:30};
function arfTexture(x,y,variant){
 const r=Math.hypot(x,y),theta=Math.atan2(y,x),phase=variant*.31;if(r>18)return 38;
 const base=r<4?165:r<7?80:r<10?185:r<13?95:r<16?156:62;
 // Deliberately asymmetric smooth spokes and localized textured patches.
 const wave=22*Math.sin(3*theta+phase)+17*Math.cos(5*theta-phase*.6)+12*Math.sin(x*.65+y*.21+phase)+14*Math.cos(y*.62-x*.32-phase);
 const blob=42*Math.exp(-((x-5)**2+(y+4)**2)/12)-30*Math.exp(-((x+7)**2+(y-3)**2)/16);
 return Math.max(0,Math.min(255,Math.round(base+wave+blob)));
}
export function affineFrame({x,y,angle=0,sx=1,sy=1,variant=1,visible=true,duplicates=[],illumination=0}={}){
 const {width:w,height:h}=AFFINE_FIXTURE,a=new Uint8Array(w*h*4);for(let i=0;i<a.length;i+=4){a[i]=a[i+1]=a[i+2]=38;a[i+3]=255;}
 for(const p of [...(visible?[{x,y,angle,sx,sy,variant}]:[]),...duplicates]){const c=Math.cos(p.angle*Math.PI/180),s=Math.sin(p.angle*Math.PI/180);for(let dy=-23;dy<=23;dy++)for(let dx=-23;dx<=23;dx++){const px=Math.round(p.x)+dx,py=Math.round(p.y)+dy;if(px<0||py<0||px>=w||py>=h)continue;const u=dx/p.sx,v=dy/p.sy,ox=c*u+s*v,oy=-s*u+c*v;if(Math.hypot(ox,oy)>18)continue;const n=Math.max(0,Math.min(255,arfTexture(ox,oy,p.variant)+illumination)),i=(py*w+px)*4;a[i]=a[i+1]=a[i+2]=n;}}
 return a;
}
export function affineScenario(lift,kind='rotation'){
 const dir=lift==='deadlift'?-1:1,base=dir===1?104:224,variant=lift==='squat'?1:lift==='bench'?7:13,rows=[];
 for(let i=0;i<32;i++){
  const gap=kind!=='rotation'&&kind!=='squeeze',visible=!gap||i<9||i>=18,move=i<24?i*2:48-(i-24)*2,x=83+(lift==='bench'?Math.floor(i*.3):0),y=base+dir*move;
  const angle=kind==='squeeze'?0:gap&&i>=18?90+(i-18)*4:i*5,sx=kind==='squeeze'?Math.max(.8,1-i*.015):kind==='rotation'?1:i>=18?.8:1,sy=kind==='squeeze'?1.0:kind==='rotation'?1:i>=18?1:1;
  const duplicates=kind==='duplicate'&&i>=18?[{x:x+39,y,angle,sx,sy,variant}]:[];
  rows.push({t:i/30,x,y,angle,sx,sy,visible,rgba:affineFrame({x,y,angle,sx,sy,visible,variant,duplicates,illumination:i>=18?9:0})});
 }return rows;
}
