import * as THREE from 'three';
/** Try exact geometry before nearby screen-space samples. No invisible mesh,
 * synthetic nerve, or enlarged geometry is added to the anatomical model. */
export function pickNearbyNerve<T>(camera:THREE.Camera,rect:Pick<DOMRect,'left'|'top'|'width'|'height'>,x:number,y:number,pointerType:string,pick:(ray:THREE.Raycaster)=>T|null,allowNearby=true):T|null{
 if(!rect.width||!rect.height)return null;
 const ray=new THREE.Raycaster();
 const sample=(dx:number,dy:number)=>{const px=x+dx-rect.left,py=y+dy-rect.top;if(px<0||py<0||px>rect.width||py>rect.height)return null;ray.setFromCamera(new THREE.Vector2(px/rect.width*2-1,1-py/rect.height*2),camera);return pick(ray);};
 const exact=sample(0,0);if(exact||!allowNearby)return exact;
 for(const radius of pointerType==='touch'?[4,8]:[2,4])for(let i=0;i<8;i++){const angle=i*Math.PI/4;const hit=sample(radius*Math.cos(angle),radius*Math.sin(angle));if(hit)return hit;}
 return null;
}
