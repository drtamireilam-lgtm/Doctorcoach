export type AnatomyRenderQuality='auto'|'detail'|'economy';
export type AnatomyDevice={nativeRatio:number;coarsePointer:boolean;deviceMemory?:number;viewportWidth:number};
export type AnatomyRenderBudget={ratio:number;maxPixels:number;fps:number;profile:'detail'|'balanced'|'economy'};
const finite=(n:number,fallback:number)=>Number.isFinite(n)&&n>0?n:fallback;
export function anatomyDeviceIsMobile(d:AnatomyDevice){return d.coarsePointer||d.viewportWidth<=600;}
export function anatomyAssetCacheLimit(d:AnatomyDevice){return anatomyDeviceIsMobile(d)||(typeof d.deviceMemory==='number'&&d.deviceMemory<=4)?16*1024*1024:32*1024*1024;}
/** Budget only the framebuffer, not source geometry, topology, materials or picking. */
export function anatomyRenderBudget(mode:AnatomyRenderQuality,width:number,height:number,d:AnatomyDevice):AnatomyRenderBudget{
 const mobile=anatomyDeviceIsMobile(d),low=typeof d.deviceMemory==='number'&&d.deviceMemory>0&&d.deviceMemory<=4;
 const profile=mode==='detail'?'detail':mode==='economy'||low?'economy':mobile?'balanced':'detail';
 const cap=profile==='detail'?1.5:profile==='balanced'?1.25:1;
 const maxPixels=profile==='detail'?1500000:profile==='balanced'?600000:300000;
 const area=finite(width,1)*finite(height,1),native=finite(d.nativeRatio,1);
 const ratio=Math.min(native,cap,Math.sqrt(maxPixels/area));
 return {ratio,maxPixels,fps:profile==='economy'?20:profile==='balanced'?24:30,profile};
}
export function currentAnatomyDevice():AnatomyDevice{
 if(typeof window==='undefined')return {nativeRatio:1,coarsePointer:false,viewportWidth:1024};
 const n=window.navigator as Navigator&{deviceMemory?:number};
 return {nativeRatio:window.devicePixelRatio||1,coarsePointer:window.matchMedia?.('(pointer: coarse)').matches??false,deviceMemory:n.deviceMemory,viewportWidth:window.innerWidth};
}
