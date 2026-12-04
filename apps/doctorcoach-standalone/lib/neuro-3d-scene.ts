import {pickNearbyNerve} from './nerve-picking';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {decodeNeuroAsset} from './neuro-3d-asset';
import type {NeuroAnchor} from './neuro-context-card';
import {meshBase,modelMuscleSupply,modelMuscleSlug,modelNerves} from './neuro-3d-mapping';
type Options={selected:string;selectedMuscle:string;side:'both'|'left'|'right';bones:boolean;muscles:boolean;nerves:boolean;origins:boolean;relatedOnly:boolean;xray:boolean;isolate:boolean};
type Layer='nerve'|'origin'|'bone'|'muscle';
export type NeuroScene={update:(o:Options)=>void;view:(v:'front'|'back'|'left')=>void;focus:(pathOnly?:boolean)=>void;reset:()=>void;dispose:()=>void};
export async function createNeuroScene(host:HTMLElement,signal:AbortSignal,onSelect:(name:string,side:'left'|'right')=>void,onAnchor:(anchor:NeuroAnchor)=>void):Promise<NeuroScene>{
 const [r,m]=await Promise.all([fetch('/anatomy/neuro-3d.glb.gz',{signal}),fetch('/anatomy/neuro-3d-source-and-license.json',{signal})]);if(!r.ok||!m.ok)throw Error('Neural asset unavailable');
 const manifest=await m.json() as {objects:{name:string;layer:Layer}[];sha256:string;gzipSha256:string};const layers=new Map(manifest.objects.map(x=>[THREE.PropertyBinding.sanitizeNodeName(x.name),x]));
 const data=await decodeNeuroAsset(await r.arrayBuffer(),manifest,signal);const gltf=await new GLTFLoader().parseAsync(data,'');
 const scene=new THREE.Scene(),root=gltf.scene;scene.add(root);scene.background=new THREE.Color('#10222b');
 const entries:{mesh:THREE.Mesh;name:string;layer:Layer}[]=[];root.traverse(o=>{if(o instanceof THREE.Mesh){const entry=layers.get(o.name);if(!entry)throw Error('Unknown source object '+o.name);entries.push({mesh:o,name:entry.name,layer:entry.layer});}});
 if(entries.length!==manifest.objects.length)throw Error('Incomplete neural asset');
 const disposeModel=()=>{root.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();for(const material of Array.isArray(o.material)?o.material:[o.material])material.dispose();}});};
 if(signal.aborted){disposeModel();throw Error('Aborted');}
 let renderer:THREE.WebGLRenderer;try{renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'low-power'});}catch(e){disposeModel();throw e;}
 const camera=new THREE.PerspectiveCamera(37,1,.005,25),controls=new OrbitControls(camera,renderer.domElement);
 const bound=new THREE.Box3().setFromObject(root),center=bound.getCenter(new THREE.Vector3()),size=bound.getSize(new THREE.Vector3());let last:Options={selected:'',selectedMuscle:'',side:'both',bones:true,muscles:false,nerves:true,origins:true,relatedOnly:false,xray:true,isolate:false};
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));host.appendChild(renderer.domElement);renderer.domElement.style.width='100%';renderer.domElement.style.height='100%';
 scene.add(new THREE.HemisphereLight(0xffffff,0x728699,2.1));const light=new THREE.DirectionalLight(0xffffff,2.2);light.position.set(3,4,5);scene.add(light);
 controls.enableDamping=false;controls.minDistance=.035;controls.maxDistance=8;
 let pickedPoint:THREE.Vector3|null=null,pickedName='',pickedSide:'left'|'right'|'both'='both',lastAnchor='';
 function emitAnchor(){
  const width=host.clientWidth,height=host.clientHeight;if(!width||!height)return;
  const target=pickedPoint&&pickedName===last.selected&&(last.side==='both'||last.side===pickedSide)?pickedPoint:null;
  const entry=last.selected?entries.find(e=>e.layer==='nerve'&&e.mesh.visible&&meshBase(e.name)===last.selected):undefined;
  // Use a real surface point for a list selection rather than the empty
  // centre of a curved nerve's bounding box. A direct click retains its hit.
  function surfacePoint(mesh:THREE.Mesh){const position=mesh.geometry.getAttribute('position'),index=mesh.geometry.index;const count=index?index.count:position.count;const i=Math.max(0,Math.floor(count/6)*3);const p=new THREE.Vector3();for(let k=0;k<3;k++)p.add(new THREE.Vector3().fromBufferAttribute(position,index?index.getX(i+k):i+k));return mesh.localToWorld(p.divideScalar(3));}
  const p=target?.clone()??(entry?surfacePoint(entry.mesh):null);
  const projected=p?.project(camera),x=projected?(projected.x+1)/2:0.5,y=projected?(1-projected.y)/2:0.5;
  const visible=!!projected&&projected.z>=-1&&projected.z<=1&&x>=0&&x<=1&&y>=0&&y<=1;
  const anchor={x:Math.round(x*1000)/1000,y:Math.round(y*1000)/1000,width,height,visible};
  const key=JSON.stringify(anchor);if(key!==lastAnchor){lastAnchor=key;Object.assign(host.dataset,{anchorX:String(anchor.x),anchorY:String(anchor.y),anchorVisible:String(anchor.visible)});onAnchor(anchor);}
 }
 const draw=()=>{renderer.render(scene,camera);emitAnchor();};
 function fit(c:THREE.Vector3,s:THREE.Vector3,dir:THREE.Vector3){const distance=Math.max(s.y,s.x/Math.max(camera.aspect,.6),s.z)*1.65+.04;controls.target.copy(c);camera.position.copy(c).addScaledVector(dir,distance);camera.lookAt(c);controls.update();draw();}
 const view=(v:'front'|'back'|'left')=>fit(center,size,new THREE.Vector3(v==='left'?1:0,0,v==='front'?1:v==='back'?-1:0));
 const resize=()=>{const w=Math.max(host.clientWidth,300),h=Math.max(host.clientHeight,320);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);draw();};
 const ro=new ResizeObserver(resize);ro.observe(host);controls.addEventListener('change',draw);
 // Clone once per mesh because the GLB shares materials by layer.
 const originals=new Set<THREE.Material>();for(const entry of entries){const original=entry.mesh.material as THREE.MeshStandardMaterial;originals.add(original);entry.mesh.material=original.clone();}for(const material of originals)material.dispose();
 function update(o:Options){
  last=o;let visibleNerves=0,visibleOrigins=0,visibleMuscles=0,linkedMuscles=0,partialMuscles=0;
  const nerveNames=new Set(modelNerves.map(n=>n[2] as string));
  for(const e of entries){
   const match=!!o.selected&&meshBase(e.name)===o.selected;
   const side=o.side==='both'||(o.side==='left'?e.name.endsWith('.l'):e.name.endsWith('.r'))||!/[.]([rl])$/.test(e.name);
   const supply=e.layer==='muscle'?modelMuscleSupply(e.name,o.selected):null;
   e.mesh.visible=side&&(e.layer==='origin'?o.origins:e.layer==='nerve'?o.nerves&&(!o.isolate||!o.selected||match):e.layer==='bone'?o.bones:o.muscles&&(!o.relatedOnly||!o.selected||!!supply)&&(!o.selectedMuscle||modelMuscleSlug(e.name)===o.selectedMuscle));
   const mat=e.mesh.material as THREE.MeshStandardMaterial;
   // Context is deliberately translucent in X-ray mode; selected nerve geometry stays opaque.
   const translucent=o.xray&&(e.layer==='bone'||e.layer==='muscle');
   if(mat.transparent!==translucent){mat.transparent=translucent;mat.depthWrite=!translucent;mat.needsUpdate=true;}
   mat.opacity=translucent?(e.layer==='bone'?.22:.42):1;
   if(e.layer==='nerve'){mat.color.set(match||!o.selected?0xffbc49:0x827141);mat.emissive.set(match?0x463000:0x000000);if(e.mesh.visible&&nerveNames.has(meshBase(e.name)))visibleNerves++;}
   if(e.layer==='origin'){mat.color.set(0xffd78a);mat.emissive.set(0x1c1203);if(e.mesh.visible)visibleOrigins++;}
   if(e.layer==='muscle'){mat.color.set(supply==='full'?0x43d6bc:supply==='partial'?0x74a4e5:0x91443c);mat.emissive.set(supply==='full'?0x0b4034:supply==='partial'?0x142845:0);if(e.mesh.visible){visibleMuscles++;if(supply==='full')linkedMuscles++;if(supply==='partial')partialMuscles++;}}
  }
  Object.assign(host.dataset,{visibleNerves:String(visibleNerves),visibleOrigins:String(visibleOrigins),visibleMuscles:String(visibleMuscles),linkedMuscles:String(linkedMuscles),partialMuscles:String(partialMuscles),xray:String(o.xray)});
  draw();
 }
 function focus(pathOnly=false){
  const b=new THREE.Box3();for(const e of entries)if(last.selected&&(pathOnly?(e.layer==='nerve'&&meshBase(e.name)===last.selected&&(last.side==='both'||e.name.endsWith(last.side==='right'?'.r':'.l'))):(e.mesh.visible&&(e.layer==='nerve'&&meshBase(e.name)===last.selected||e.layer==='muscle'&&modelMuscleSupply(e.name,last.selected)))))b.expandByObject(e.mesh);
  if(!b.isEmpty())fit(b.getCenter(new THREE.Vector3()),b.getSize(new THREE.Vector3()),new THREE.Vector3(0,0,1));
 }
 let down:{x:number;y:number;id:number}|null=null;
 const pointerDown=(ev:PointerEvent)=>{if(ev.isPrimary&&ev.button===0)down={x:ev.clientX,y:ev.clientY,id:ev.pointerId};else down=null;};
 const pointerUp=(ev:PointerEvent)=>{const start=down;down=null;if(!start||ev.pointerId!==start.id||Math.hypot(ev.clientX-start.x,ev.clientY-start.y)>6)return;
  const rect=renderer.domElement.getBoundingClientRect();if(!rect.width||!rect.height)return;
  const visible=entries.filter(e=>e.mesh.visible&&(!last.xray||e.layer==='nerve'||e.layer==='origin'));
  const hit=pickNearbyNerve(camera,rect,ev.clientX,ev.clientY,ev.pointerType,ray=>{const h=ray.intersectObjects(visible.map(e=>e.mesh),false)[0];return h&&visible.some(e=>e.mesh===h.object&&e.layer==='nerve')?h:null;},last.xray||!last.bones&&!last.muscles);
  const chosen=entries.find(e=>e.mesh===hit?.object&&e.layer==='nerve');
  if(chosen&&hit&&modelNerves.some(x=>x[2]===meshBase(chosen.name))){pickedPoint=hit.point.clone();pickedName=meshBase(chosen.name);pickedSide=chosen.name.endsWith('.l')?'left':'right';onSelect(pickedName,pickedSide);if(last.selected===pickedName&&last.side===pickedSide)emitAnchor();}
 };
 const cancel=()=>{down=null;};
 renderer.domElement.addEventListener('pointerdown',pointerDown);renderer.domElement.addEventListener('pointerup',pointerUp);renderer.domElement.addEventListener('pointercancel',cancel);
 resize();view('front');update(last);
 return {update,view,focus,reset:()=>view('front'),dispose(){renderer.domElement.removeEventListener('pointerdown',pointerDown);renderer.domElement.removeEventListener('pointerup',pointerUp);renderer.domElement.removeEventListener('pointercancel',cancel);ro.disconnect();controls.removeEventListener('change',draw);controls.dispose();disposeModel();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();}};
}
