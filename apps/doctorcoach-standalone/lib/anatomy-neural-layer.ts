import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {decodeNeuroAsset} from './neuro-3d-asset';
import {registerNeuralPoint,neuralDetailedRegistration} from './neural-detailed-registration';
import {meshBase,modelNerves} from './neuro-3d-mapping';
export type NeuralLayerOptions={enabled:boolean;selected:string;side:'both'|'left'|'right';origins:boolean;nerves:boolean;isolate:boolean;xray:boolean;context:'all'|'bones'|'related'|'none';selectedMuscle:string};
type Entry={name:string;layer:'nerve'|'origin';mesh:THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>};
const matchesSide=(name:string,side:NeuralLayerOptions['side'])=>side==='both'||!/[.][rl]$/.test(name)||name.endsWith(side==='right'?'.r':'.l');
export async function loadAnatomyNeuralLayer(center:THREE.Vector3,targetSha:string,signal:AbortSignal){
 if(targetSha!==neuralDetailedRegistration.targetSha256)throw Error('Detailed anatomy registration version mismatch');
 const [r,m]=await Promise.all([fetch('/anatomy/neuro-3d.glb.gz',{signal}),fetch('/anatomy/neuro-3d-source-and-license.json',{signal})]);if(!r.ok||!m.ok)throw Error('Neural source unavailable');
 const manifest=await m.json() as {objects:{name:string;layer:string}[];sha256:string;gzipSha256:string};
 if(manifest.sha256!==neuralDetailedRegistration.sourceSha256)throw Error('Neural registration source version mismatch');
 const bytes=await decodeNeuroAsset(await r.arrayBuffer(),manifest,signal);const gltf=await new GLTFLoader().parseAsync(bytes,'');
 const source=gltf.scene,group=new THREE.Group();source.updateMatrixWorld(true);
 const sourceByName=new Map(manifest.objects.map(o=>[THREE.PropertyBinding.sanitizeNodeName(o.name),o]));const wanted=manifest.objects.filter(o=>o.layer==='nerve'||o.layer==='origin');
 const entries:Entry[]=[];let disposed=false;
 const releaseSource=()=>{const g=new Set<THREE.BufferGeometry>(),m=new Set<THREE.Material>();source.traverse(o=>{if(o instanceof THREE.Mesh){g.add(o.geometry);for(const mat of Array.isArray(o.material)?o.material:[o.material])m.add(mat);}});for(const v of g)v.dispose();for(const v of m)v.dispose();};
 const dispose=()=>{if(disposed)return;disposed=true;for(const e of entries){e.mesh.geometry.dispose();e.mesh.material.dispose();}group.removeFromParent();};
 try{
  if(signal.aborted)throw Error('Aborted');
  source.traverse(o=>{if(!(o instanceof THREE.Mesh))return;const item=sourceByName.get(o.name);if(!item)throw Error('Unknown neural source mesh');if(item.layer!=='nerve'&&item.layer!=='origin')return;
   const g=o.geometry.clone();g.applyMatrix4(o.matrixWorld);const a=g.getAttribute('position');const out=[0,0,0];
   for(let i=0;i<a.count;i++){registerNeuralPoint(a.getX(i),a.getY(i),a.getZ(i),out);a.setXYZ(i,out[0]-center.x,out[1]-center.y,out[2]-center.z);}
   a.needsUpdate=true;g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
   const mat=new THREE.MeshStandardMaterial({color:item.layer==='nerve'?0xffbc49:0xffd78a,roughness:.8,emissive:0x211400,emissiveIntensity:.4});
   const mesh=new THREE.Mesh(g,mat);mesh.name=item.name;mesh.visible=false;group.add(mesh);entries.push({mesh,name:item.name,layer:item.layer});
  });
  if(entries.length!==wanted.length||signal.aborted)throw Error('Incomplete neural layer');
 }catch(e){dispose();throw e;}finally{releaseSource();}
 function update(o:NeuralLayerOptions){for(const e of entries){const selected=meshBase(e.name)===o.selected;e.mesh.visible=o.enabled&&matchesSide(e.name,o.side)&&(e.layer==='origin'?o.origins:o.nerves&&(!o.isolate||!o.selected||selected));e.mesh.material.color.set(e.layer==='origin'?0xffd78a:selected||!o.selected?0xffbc49:0x9d803f);e.mesh.material.emissive.set(selected?0x6b4400:0x211400);}}
 function meshFor(name:string,side:NeuralLayerOptions['side'],includeHidden=false){return entries.find(e=>e.layer==='nerve'&&(includeHidden||e.mesh.visible)&&meshBase(e.name)===name&&matchesSide(e.name,side))?.mesh;}
 function surfacePoint(mesh:THREE.Mesh){const a=mesh.geometry.getAttribute('position'),idx=mesh.geometry.index;const count=idx?idx.count:a.count,i=Math.max(0,Math.floor(count/6)*3);const p=new THREE.Vector3();for(let k=0;k<3;k++)p.add(new THREE.Vector3().fromBufferAttribute(a,idx?idx.getX(i+k):i+k));return mesh.localToWorld(p.divideScalar(3));}
 function pick(ray:THREE.Raycaster){const hit=ray.intersectObjects(entries.filter(e=>e.mesh.visible&&e.layer==='nerve'&&modelNerves.some(n=>n[2]===meshBase(e.name))).map(e=>e.mesh),false)[0];if(!hit)return null;return {name:meshBase(hit.object.name),side:hit.object.name.endsWith('.l')?'left' as const:'right' as const,point:hit.point.clone()};}
 return {group,entries,update,meshFor,surfacePoint,pick,dispose,counts:()=>({nerves:entries.filter(e=>e.layer==='nerve'&&e.mesh.visible).length,roots:entries.filter(e=>e.layer==='origin'&&e.mesh.visible).length})};
}
