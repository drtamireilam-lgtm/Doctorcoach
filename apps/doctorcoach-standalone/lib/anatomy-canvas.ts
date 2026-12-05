import {anatomyRenderBudget,anatomyAssetCacheLimit,currentAnatomyDevice,type AnatomyRenderQuality} from './anatomy-render-budget';
import {createVerifiedAnatomyCache} from './verified-anatomy-cache';
import {pickNearbyNerve} from './nerve-picking';
import {AnatomyRendererUnavailableError} from './anatomy-load-status';
import {exerciseMaterialRole} from './anatomy-training';
import type {PainPoint} from './anatomy-pain';
import type {AnatomyExerciseRole} from './anatomy-exercises';
import * as THREE from 'three';
import {prepareAnatomyMaterials,anatomyColor,lightAnatomyScene} from './anatomy-presentation';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {anatomyModels,decodeAnatomyAsset,validateAnatomyAsset,visibleStructureIds,readCameraState,type AnatomyModel,type AtlasLayer,type CameraState} from './anatomy-models';
import {createExerciseRig} from './anatomy-motion-rig';
import type {ExerciseMotionProfile,MotionMode} from './anatomy-exercise-motion';
import {createJointRig} from './anatomy-joint-rig';
import type {JointMovement,JointSide} from './anatomy-joint-movements';
import type {JointScope} from './anatomy-joint-context';
import type {JointRoleFilter} from './joint-muscle-roles';
import {tendonTargets,tendonTarget,type TendonSide} from './sport-tendons';
import type {NeuralLayerOptions,loadAnatomyNeuralLayer} from './anatomy-neural-layer';
const publicAnatomyCache=createVerifiedAnatomyCache<AnatomyModel>(anatomyAssetCacheLimit(currentAnatomyDevice()));
export type AnatomyCamera='front'|'back'|'left'|'right';
/** A single owned scene. Render only on changes; stop listeners and free all GPU resources. */
export async function createAnatomyCanvas(host:HTMLElement,onSelect:(id:string|null)=>void,signal:AbortSignal,options:{model?:AnatomyModel;onTendonPick?:(id:string|null)=>void;onNervePick?:(name:string,side:'left'|'right')=>void;onNerveAnchor?:(point:{x:number;y:number;width:number;height:number;visible:boolean})=>void;onPainPick?:(point:PainPoint,placement:'surface'|'centre',view:AnatomyCamera)=>void;camera?:CameraState|null;onCameraChange?:(state:CameraState)=>void;onAnchor?:(point:{x:number;y:number;width:number;height:number;obscured:boolean}|null)=>void;onHover?:(id:string|null)=>void;motion?:ExerciseMotionProfile;jointMotion?:{movement:JointMovement;side:JointSide}}={}){
 const modelSpec=options.model??anatomyModels[1];
 const assetStart=performance.now();
 // Only registered, bundled specs are eligible. Custom callers still pass the full validation gate.
 const produce=async()=>{const response=await fetch(modelSpec.src,{signal});
  if(!response.ok)throw new Error('Model request failed');
  const bytes=await decodeAnatomyAsset(await response.arrayBuffer(),modelSpec,signal);
  await validateAnatomyAsset(bytes,modelSpec);return bytes;};
 const {bytes,hit}=anatomyModels.includes(modelSpec)?await publicAnatomyCache.load(modelSpec,signal,produce):{bytes:await produce(),hit:false};
 const assetMs=Math.round(performance.now()-assetStart);
 const structureById=new Map(modelSpec.structures.map(s=>[s.id,s]));
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 const gltf=await new GLTFLoader().parseAsync(bytes,'');
 const model=gltf.scene;const meshes:THREE.Mesh[]=[];
 model.traverse(object=>{if(object instanceof THREE.Mesh)meshes.push(object);});
 const releaseModel=()=>{for(const mesh of meshes){mesh.geometry.dispose();for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])material.dispose();}};
 if(signal.aborted){releaseModel();throw new DOMException('Aborted','AbortError');}
 prepareAnatomyMaterials(meshes,new Map(modelSpec.structures.map(s=>[s.id,s.layer])));
 let rig:ReturnType<typeof createExerciseRig>|undefined;
 let jointRig:ReturnType<typeof createJointRig>|undefined;
 try{if(options.motion&&options.jointMotion)throw new Error('Only one motion adapter per scene');if(options.motion)rig=createExerciseRig(model,meshes,modelSpec,options.motion);if(options.jointMotion){jointRig=createJointRig(model,meshes,modelSpec);jointRig.configure(options.jointMotion.movement,options.jointMotion.side);}}catch(cause){jointRig?.dispose();releaseModel();throw cause;}
 let renderer:THREE.WebGLRenderer;
 try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});}catch(cause){rig?.dispose();jointRig?.dispose();releaseModel();throw new AnatomyRendererUnavailableError(cause);}
 let quality:AnatomyRenderQuality='auto',budget=anatomyRenderBudget(quality,Math.max(host.clientWidth,1),Math.max(host.clientHeight,1),currentAnatomyDevice());
 renderer.setPixelRatio(budget.ratio);renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;
 const scene=new THREE.Scene();scene.add(model);
 const box=new THREE.Box3().setFromObject(model),center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
 model.position.sub(center);model.updateMatrixWorld(true);const radius=Math.max(size.x,size.y,size.z)*1.8;
 lightAnatomyScene(scene,new THREE.Vector3(),size);
 const modelBounds=new THREE.Box3().setFromObject(model),modelSize=modelBounds.getSize(new THREE.Vector3());
 // Separate, optional landmark layer. Existing asset inventory and validation are untouched.
 const tendonMarkers=new Map<string,THREE.Mesh<THREE.SphereGeometry,THREE.MeshBasicMaterial>>();
 const targets=tendonTargets(),targetById=new Map(targets.map(t=>[t.id,t]));
 let tendonMode=false,tendonSelection:string|null=null,injuryMarker=false;
 if(modelSpec.id==='detailed'&&options.onTendonPick){
  const radius=Math.max(size.y*.006,.005),geometry=new THREE.SphereGeometry(radius,14,10);
  for(const t of targets){
   const bone=meshes.find(m=>m.name===t.bone);if(!bone)continue;
   const bounds=new THREE.Box3().setFromObject(bone),v=bounds.getSize(new THREE.Vector3()).multiply(new THREE.Vector3(...t.point)).add(bounds.min);
   // Snap the approximate landmark to a real source-surface vertex.
   const positions=bone.geometry.getAttribute('position'),closest=new THREE.Vector3(),sample=new THREE.Vector3();let dist=Infinity;
   bone.updateWorldMatrix(true,false);
   for(let i=0;i<positions.count;i++){sample.fromBufferAttribute(positions,i).applyMatrix4(bone.matrixWorld);const d=sample.distanceToSquared(v);if(d<dist){dist=d;closest.copy(sample);}}
   const pin=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:0xffd166,depthTest:false}));pin.name=t.id;pin.position.copy(closest);pin.visible=false;pin.renderOrder=30;scene.add(pin);tendonMarkers.set(t.id,pin);
  }
  if(!tendonMarkers.size)geometry.dispose();
 }
 const marker=new THREE.Mesh(new THREE.SphereGeometry(Math.max(size.y*.006,.003),12,8),new THREE.MeshBasicMaterial({color:'#ffd166',depthTest:false}));marker.visible=false;marker.renderOrder=20;scene.add(marker);
 const painView=():AnatomyCamera=>{const d=camera.position.clone().sub(controls.target);return Math.abs(d.x)>Math.abs(d.z)?d.x>0?'left':'right':d.z>0?'front':'back';};
 const normalizedPoint=(id:string,point:THREE.Vector3):PainPoint=>{const p=point.clone().sub(modelBounds.min).divide(modelSize);return {structureId:id,x:THREE.MathUtils.clamp(p.x,0,1),y:THREE.MathUtils.clamp(p.y,0,1),z:THREE.MathUtils.clamp(p.z,0,1)};};
 const aspect=Math.max(host.clientWidth,1)/Math.max(host.clientHeight,1);
 const camera=new THREE.PerspectiveCamera(35,aspect,.001,Math.max(10,radius*10));
 const presetTarget=new THREE.Vector3();let presetDistance=radius;
 const framing=modelSpec.initialFocus,anchor=framing&&meshes.find(m=>m.name===framing.structure);
 if(anchor&&framing&&Number.isFinite(framing.scale)&&framing.scale>0){
  const bounds=new THREE.Box3().setFromObject(anchor);bounds.getCenter(presetTarget);
  const halfFov=Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)*Math.min(aspect,1));
  presetDistance=bounds.getSize(new THREE.Vector3()).length()/2*framing.scale/Math.sin(halfFov);
 }
 const initialPositions={front:[0,0,presetDistance],back:[0,0,-presetDistance],left:[presetDistance,0,0],right:[-presetDistance,0,0]};
 camera.position.fromArray(initialPositions[modelSpec.initialView??'front']).add(presetTarget);const controls=new OrbitControls(camera,renderer.domElement);
 controls.target.copy(presetTarget);controls.update();
 controls.enablePan=false;controls.enableDamping=false;controls.minDistance=radius*(modelSpec.overview ? .3 : .03);controls.maxDistance=radius*3;
 // OrbitControls owns pinch/wheel; one-finger vertical movement remains page scrolling.
 renderer.domElement.style.touchAction='pan-y';
 renderer.domElement.setAttribute('aria-label',modelSpec.en);renderer.domElement.setAttribute('role','img');
 host.appendChild(renderer.domElement);Object.assign(host.dataset,{anatomyAssetCache:hit?'hit':'miss',anatomyAssetLoadMs:String(assetMs)});let disposed=false;
 let selectedId:string|null=null,hoverId:string|null=null;
 let neural:Awaited<ReturnType<typeof loadAnatomyNeuralLayer>>|null=null,neuralLoading:Promise<void>|null=null,neuralOptions:NeuralLayerOptions|null=null;
 let neuralHit:{name:string;side:'left'|'right';point:THREE.Vector3}|null=null,lastNerveAnchor='';
 const materialState=new Map<THREE.Material,{opacity:number;transparent:boolean;depthWrite:boolean}>();
 for(const mesh of meshes)for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])materialState.set(mat,{opacity:mat.opacity,transparent:mat.transparent,depthWrite:mat.depthWrite});
 function restoreNeuralMaterials(){for(const [mat,original] of materialState){if(mat.transparent!==original.transparent)mat.needsUpdate=true;mat.opacity=original.opacity;mat.transparent=original.transparent;mat.depthWrite=original.depthWrite;}}
 function nerveAnchor(){
  if(!options.onNerveAnchor||!neuralOptions?.enabled||!neural)return;
  const o=neuralOptions,mesh=neural.meshFor(o.selected,o.side),p=mesh?(neuralHit&&neuralHit.name===o.selected&&(o.side==='both'||neuralHit.side===o.side)?neuralHit.point.clone():neural.surfacePoint(mesh)):null;
  const projected=p?.project(camera),width=host.clientWidth,height=host.clientHeight,x=projected?(projected.x+1)/2:.5,y=projected?(1-projected.y)/2:.5;
  const anchor={x:Math.round(x*1000)/1000,y:Math.round(y*1000)/1000,width,height,visible:!!projected&&projected.z>=-1&&projected.z<=1&&x>=0&&x<=1&&y>=0&&y<=1};
  const key=JSON.stringify(anchor);if(key!==lastNerveAnchor){lastNerveAnchor=key;Object.assign(host.dataset,{neuralAnchorX:String(anchor.x),neuralAnchorY:String(anchor.y),neuralAnchorVisible:String(anchor.visible)});options.onNerveAnchor(anchor);}
 }

 let pickedAnchor:{id:string;point:THREE.Vector3}|null=null;
 function projectAnchor(){
  if(!options.onAnchor)return;
  const mesh=tendonMode?(tendonSelection?tendonMarkers.get(tendonSelection):undefined):meshes.find(m=>m.name===(selectedId??hoverId)&&m.visible);
  if(!mesh){options.onAnchor?.(null);return;}
  const world=!tendonMode&&pickedAnchor?.id===mesh.name?pickedAnchor.point.clone():new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
  const projected=world.clone().project(camera),width=host.clientWidth,height=host.clientHeight;
  const direction=world.clone().sub(camera.position),distance=direction.length();
  const probe=new THREE.Raycaster(camera.position,direction.normalize());
  const hit=probe.intersectObjects(meshes.filter(m=>m.visible),false)[0];
  options.onAnchor?.({x:(projected.x+1)*width/2,y:(1-projected.y)*height/2,width,height,obscured:projected.z<-1||projected.z>1||!tendonMode&&!!hit&&hit.object!==mesh&&hit.distance<distance});
 }
 let cameraFrame=0;
 const render=()=>{if(cameraFrame){cancelAnimationFrame(cameraFrame);cameraFrame=0;}if(!disposed){renderer.render(scene,camera);projectAnchor();nerveAnchor();if(jointRig)renderer.domElement.dataset.jointTriangles=String(renderer.info.render.triangles);}};
 const scheduleCameraRender=()=>{if(!disposed&&!cameraFrame)cameraFrame=requestAnimationFrame(()=>{cameraFrame=0;render();});};
 controls.addEventListener('change',scheduleCameraRender);
 const snapshot=():CameraState=>({position:camera.position.toArray() as [number,number,number],target:controls.target.toArray() as [number,number,number]});
 const remember=()=>options.onCameraChange?.(snapshot());controls.addEventListener('end',remember);
 const restored=readCameraState(options.camera);if(restored){camera.position.fromArray(restored.position);controls.target.fromArray(restored.target);controls.update();}
 let lastWidth=0,lastHeight=0,lastRatio=0;
 const resize=()=>{if(disposed)return;const width=Math.max(host.clientWidth,1),height=Math.max(host.clientHeight,1);budget=anatomyRenderBudget(quality,width,height,currentAnatomyDevice());
  const changed=width!==lastWidth||height!==lastHeight||budget.ratio!==lastRatio;
  Object.assign(host.dataset,{anatomyQuality:quality,anatomyQualityProfile:budget.profile,anatomyPixelRatio:budget.ratio.toFixed(3),anatomyAnimationFps:String(budget.fps)});
  if(!changed)return;lastWidth=width;lastHeight=height;lastRatio=budget.ratio;
  if(renderer.getPixelRatio()!==budget.ratio)renderer.setPixelRatio(budget.ratio);renderer.setSize(width,height);
  host.dataset.anatomyRenderPixels=String(renderer.domElement.width*renderer.domElement.height);
  camera.aspect=width/height;camera.updateProjectionMatrix();render();
 };
 const observer=new ResizeObserver(resize);observer.observe(host);resize();host.dataset.anatomySceneReadyMs=String(Math.round(performance.now()-assetStart));
 let down:{x:number;y:number}|null=null;const pointers=new Set<number>();let gesture=false;
 const pointerDown=(event:PointerEvent)=>{pointers.add(event.pointerId);if(pointers.size>1){gesture=true;down=null;}else {gesture=false;down={x:event.clientX,y:event.clientY};}};
 const raycaster=new THREE.Raycaster();
 if(options.motion||options.jointMotion)raycaster.layers.enable(1);
 const pointerUp=(event:PointerEvent)=>{pointers.delete(event.pointerId);const point=down;down=null;if(gesture||!point||Math.hypot(event.clientX-point.x,event.clientY-point.y)>6)return;const bounds=renderer.domElement.getBoundingClientRect();raycaster.setFromCamera(new THREE.Vector2((event.clientX-bounds.left)/bounds.width*2-1,-(event.clientY-bounds.top)/bounds.height*2+1),camera);if(tendonMode||injuryMarker){const pin=raycaster.intersectObjects([...tendonMarkers.values()].filter(m=>m.visible),false)[0];if(pin){options.onTendonPick?.(pin.object.name);return;}}
 const hit=raycaster.intersectObjects(meshes.filter(m=>m.visible),false)[0];
 if(neuralOptions?.enabled&&neural){const picked=pickNearbyNerve(camera,bounds,event.clientX,event.clientY,event.pointerType,ray=>{const candidate=neural!.pick(ray);if(!candidate)return null;const body=neuralOptions!.xray?null:ray.intersectObjects(meshes.filter(m=>m.visible),false)[0];return !body||candidate.point.distanceTo(ray.ray.origin)<=body.distance+.0001?candidate:null;},neuralOptions.context==='none'||neuralOptions.xray&&!hit);if(picked){neuralHit=picked;options.onNervePick?.(picked.name,picked.side);return;}}
 if(tendonMode){const target=targets.find(t=>t.geometry===hit?.object.name);if(target)options.onTendonPick?.(target.id);return;}pickedAnchor=hit?{id:hit.object.name,point:hit.point.clone()}:null;onSelect(hit?.object.name??null);if(hit)options.onPainPick?.(normalizedPoint(hit.object.name,hit.point),'surface',painView());};
 const cancel=(event:PointerEvent)=>{pointers.delete(event.pointerId);down=null;};
 let hoverAt=0;
 const hover=(event:PointerEvent)=>{if(tendonMode||neuralOptions?.enabled||event.pointerType!=='mouse'||pointers.size||!options.onHover||event.timeStamp-hoverAt<80)return;hoverAt=event.timeStamp;const bounds=renderer.domElement.getBoundingClientRect();raycaster.setFromCamera(new THREE.Vector2((event.clientX-bounds.left)/bounds.width*2-1,-(event.clientY-bounds.top)/bounds.height*2+1),camera);const id=raycaster.intersectObjects(meshes.filter(m=>m.visible),false)[0]?.object.name??null;if(id&&id!==hoverId){hoverId=id;options.onHover(id);projectAnchor();}};
 const leave=(event:PointerEvent)=>{if(event.relatedTarget instanceof Element&&event.relatedTarget.closest('.anatomy-annotation-card'))return;hoverId=null;options.onHover?.(null);projectAnchor();};
 const canvas=renderer.domElement;canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointerup',pointerUp);canvas.addEventListener('pointercancel',cancel);canvas.addEventListener('pointermove',hover);canvas.addEventListener('pointerleave',leave);
 function dispose(){if(disposed)return;disposed=true;if(cameraFrame)cancelAnimationFrame(cameraFrame);observer.disconnect();controls.removeEventListener('change',scheduleCameraRender);controls.removeEventListener('end',remember);controls.dispose();canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointerup',pointerUp);canvas.removeEventListener('pointercancel',cancel);canvas.removeEventListener('pointermove',hover);canvas.removeEventListener('pointerleave',leave);rig?.dispose();jointRig?.dispose();marker.geometry.dispose();marker.material.dispose();const pins=[...tendonMarkers.values()];pins[0]?.geometry.dispose();for(const pin of pins)pin.material.dispose();neural?.dispose();neural=null;releaseModel();renderer.dispose();renderer.forceContextLoss();canvas.remove();signal.removeEventListener('abort',dispose);}
 signal.addEventListener('abort',dispose,{once:true});
 function focusIds(ids:readonly string[],visibleOnly=true){
  const wanted=new Set(ids),targets=meshes.filter(m=>wanted.has(m.name)&&(!visibleOnly||m.visible));if(!targets.length)return;
  model.updateMatrixWorld(true);const bounds=new THREE.Box3();for(const mesh of targets)bounds.expandByObject(mesh);const target=bounds.getCenter(new THREE.Vector3()),extent=bounds.getSize(new THREE.Vector3());
  const direction=camera.position.clone().sub(controls.target).normalize();
  const halfFov=Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)*Math.min(camera.aspect,1));
  const distance=Math.max(extent.length()/2/Math.sin(halfFov)*1.1,controls.minDistance*1.1);
  controls.target.copy(target);camera.position.copy(target).addScaledVector(direction,distance);controls.update();render();remember();
 }
 return {dispose,snapshot,setRenderQuality(value:AnatomyRenderQuality){if(value!==quality){quality=value;resize();}},getAnimationFps(){return budget.fps;},
 async loadNeuralLayer(){if(neural)return;if(!options.onNervePick||modelSpec.id!=='detailed')throw Error('Neural layer unavailable');if(neuralLoading)return neuralLoading;
  neuralLoading=import('./anatomy-neural-layer').then(async m=>{const layer=await m.loadAnatomyNeuralLayer(center,modelSpec.asset.glbSha256,signal);if(disposed||signal.aborted){layer.dispose();throw Error('Aborted');}neural=layer;scene.add(layer.group);host.dataset.neuralLoaded='true';render();}).finally(()=>{neuralLoading=null;});return neuralLoading;
 },
 updateNeuralLayer(o:NeuralLayerOptions,linked:ReadonlyMap<string,'full'|'partial'>){
  neuralOptions=o;restoreNeuralMaterials();if(!neural)return;neural.update(o);
  if(o.enabled){for(const mesh of meshes){const spec=structureById.get(mesh.name);if(!spec)continue;const sideMatches=o.side==='both'||spec.side===o.side||spec.side==='midline';const supply=spec.layer==='muscle'?linked.get(spec.learningId??spec.id):undefined;
   if(o.context==='none')mesh.visible=false;
   else if(o.context==='bones')mesh.visible=sideMatches&&spec.layer==='bone';
   else if(o.context==='related')mesh.visible=sideMatches&&!!supply&&(!o.selectedMuscle||spec.learningId===o.selectedMuscle);
   else mesh.visible=mesh.visible&&sideMatches;
   for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(mat instanceof THREE.MeshStandardMaterial){
    if(supply&&mesh.visible){mat.emissive.set(supply==='full'?0x176d62:0x314d88);mat.emissiveIntensity=.6;}
    if(o.xray&&mesh.visible){const transparent=true;if(mat.transparent!==transparent)mat.needsUpdate=true;mat.transparent=true;mat.depthWrite=false;mat.opacity=supply?.65:spec.layer==='bone'?.18:.28;}
   }
  }}
  const c=neural.counts();Object.assign(host.dataset,{neuralEnabled:String(o.enabled),neuralNerves:String(c.nerves),neuralRoots:String(c.roots),neuralSelection:o.selected,neuralContext:o.context,neuralXray:String(o.xray),neuralLinkedMuscles:String(meshes.filter(m=>m.visible&&!!linked.get(structureById.get(m.name)?.learningId??'')).length),neuralBodyMeshes:String(meshes.filter(m=>m.visible).length)});render();
 },
 focusNeural(fullPath=false){if(!neural||!neuralOptions)return;const mesh=neural.meshFor(neuralOptions.selected,neuralOptions.side,fullPath);if(!mesh)return;const bounds=new THREE.Box3().setFromObject(mesh);if(fullPath&&neuralOptions.side==='both')for(const entry of neural.entries)if(entry.layer==='nerve'&&entry.name.replace(/\.[rl]$/,'')===neuralOptions.selected)bounds.expandByObject(entry.mesh);const p=fullPath?bounds.getCenter(new THREE.Vector3()):neural.surfacePoint(mesh),dir=camera.position.clone().sub(controls.target).normalize();const halfFov=Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)*Math.min(camera.aspect,1));const distance=fullPath?bounds.getSize(new THREE.Vector3()).length()/2/Math.sin(halfFov)*1.15:size.y*.30;neuralHit=null;controls.target.copy(p);camera.position.copy(p).addScaledVector(dir,Math.max(controls.minDistance*1.1,distance));controls.update();render();remember();},
 /** Educational healthy-tissue highlight; no simulated damage or diagnostic inference. */
 updateInjury(g:{direct:readonly string[];context:readonly string[];marker?:string;nerve?:string},side:'left'|'right',showContext:boolean){
  restoreNeuralMaterials();tendonMode=false;tendonSelection=null;injuryMarker=!!g.marker;selectedId=null;hoverId=null;pickedAnchor=null;
  const direct=new Set(g.direct),context=new Set(g.context);
  for(const [key,pin] of tendonMarkers){pin.visible=key===g.marker;pin.material.color.set(0xffbc49);pin.scale.setScalar(1.5);}
  for(const mesh of meshes){const target=direct.has(mesh.name),related=context.has(mesh.name);mesh.visible=target||related&&(showContext||!direct.size&&!g.marker&&!g.nerve);
   for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(mat instanceof THREE.MeshStandardMaterial){
    mat.color.set(target?0xffb347:0xb1c8cf);mat.emissive.set(target?0xb35d00:0x153c46);mat.emissiveIntensity=target?.75:.35;
    const translucent=!target&&(!!direct.size||!!g.marker||!!g.nerve);if(mat.transparent!==translucent)mat.needsUpdate=true;mat.transparent=translucent;mat.depthWrite=!translucent;mat.opacity=translucent?.32:1;
   }
  }
  neuralOptions={enabled:!!g.nerve,selected:g.nerve??'',side,origins:false,nerves:true,isolate:true,xray:true,context:'all',selectedMuscle:''};neural?.update(neuralOptions);
  Object.assign(host.dataset,{injuryDirect:String(meshes.filter(m=>m.visible&&direct.has(m.name)).length),injuryContext:String(meshes.filter(m=>m.visible&&context.has(m.name)).length),injuryMarker:g.marker??'',injuryNerve:g.nerve??'',injuryNerveMeshes:String(neural?.counts().nerves??0)});render();
 },
 updateTendonMode(id:string|null,side:'both'|TendonSide,showMuscles:boolean){
  restoreNeuralMaterials();tendonMode=true;tendonSelection=id;const target=tendonTarget(id);const related=new Set(target?.related??[]);
  for(const [key,pin] of tendonMarkers){const t=targetById.get(key)!;pin.visible=side==='both'||t.side===side;pin.material.color.set(key===id?0x42e3c1:0xffd166);pin.scale.setScalar(key===id?1.4:1);}
  for(const mesh of meshes){const structure=structureById.get(mesh.name);if(!structure)continue;const sideMatches=side==='both'||structure.side===side||structure.side==='midline';const real=targets.some(t=>t.geometry===mesh.name);mesh.visible=sideMatches&&(structure.layer==='bone'||real||showMuscles&&related.has(mesh.name));
   for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(material instanceof THREE.MeshStandardMaterial){material.color.set('#ffffff');material.emissive.set(real?0x377b77:related.has(mesh.name)&&showMuscles?0x176d62:0);material.emissiveIntensity=real?0.65:related.has(mesh.name)&&showMuscles?.45:0;}
  }
  host.dataset.tendonMode='true';host.dataset.tendonMarkers=String([...tendonMarkers.values()].filter(p=>p.visible).length);host.dataset.tendonSelection=id??'';host.dataset.tendonGeometry=target?.geometry??'';render();
 },
 focusTendon(id:string){const target=tendonTarget(id),pin=tendonMarkers.get(id);if(!target||!pin)return;const p=pin.position.clone();const dir=new THREE.Vector3(0,0,target.tendon.view==='back'?-1:1);const distance=Math.max(controls.minDistance*1.1,size.y*.30);controls.target.copy(p);camera.position.copy(p).addScaledVector(dir,distance);controls.update();render();remember();},
 /** Capture the real, static, colour-coded source pose using the same renderer.
  * A separate camera frames reference anatomy; restore the live bone pose in the
  * same event turn. No second WebGL scene, geometry deformation or activity estimate. */
 captureJointRoleReference(movement:JointMovement,side:JointSide,filter:JointRoleFilter,orientation:'front'|'back',phase:number,bones:boolean,reference:boolean,muscles:boolean){
  if(!jointRig||movement.status!=='prototype'||disposed)return null;
  const ids=jointRig.roleIds(filter);if(!ids.length)return null;
  const priorScope=jointRig.getScope(),priorFilter=jointRig.getRoleFilter();
  try{
   jointRig.setScope('joint');jointRig.setRoleFilter(filter);jointRig.neutral(true,true,movement,side);
   model.updateMatrixWorld(true);
   const box=new THREE.Box3();for(const mesh of meshes)if(ids.includes(mesh.name)&&mesh.visible)box.expandByObject(mesh);
   if(box.isEmpty())return null;
   const target=box.getCenter(new THREE.Vector3()),extent=box.getSize(new THREE.Vector3()),preview=camera.clone();
   const halfFov=Math.atan(Math.tan(THREE.MathUtils.degToRad(preview.fov)/2)*Math.min(preview.aspect,1));
   const distance=Math.max(extent.length()/2/Math.sin(halfFov)*1.25,controls.minDistance*1.1);
   preview.position.copy(target).add(new THREE.Vector3(0,0,orientation==='back'?-distance:distance));preview.lookAt(target);preview.updateMatrixWorld(true);
   renderer.render(scene,preview);const src=renderer.domElement.toDataURL('image/png');
   return src.startsWith('data:image/png;base64,')?src:null;
  }finally{
   jointRig.setScope(priorScope);jointRig.setRoleFilter(priorFilter);
   if(reference)jointRig.neutral(bones,muscles,movement,side);else jointRig.pose(phase,false,bones,false);
   render();
  }
 },
 setJointRoleFilter(value:JointRoleFilter|null){if(jointRig){jointRig.setRoleFilter(value);const c=jointRig.roleCounts();Object.assign(host.dataset,{jointRolePrimary:String(c.primary),jointRoleAssist:String(c.assist),jointRoleStabilize:String(c.stabilize)});render();}},
 setPainMarker(point:PainPoint|null){marker.visible=!!point;renderer.domElement.dataset.painMarker=point?'visible':'hidden';if(point)marker.position.set(point.x,point.y,point.z).multiply(modelSize).add(modelBounds.min);render();},placePainAtStructure(id:string){const mesh=meshes.find(m=>m.name===id&&m.visible);if(mesh)options.onPainPick?.(normalizedPoint(id,new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3())),'centre',painView());},setJointMovement(movement:JointMovement,side:JointSide){jointRig?.configure(movement,side);render();},setJointScope(scope:JointScope){if(jointRig?.setScope(scope))render();},focusJointContext(){if(jointRig)focusIds(jointRig.contextIds(),false);},setJointPose(phase:number,reference=false,bones=true,muscles=false){jointRig?.pose(phase,reference,bones,muscles);if(jointRig&&!reference)Object.assign(host.dataset,{jointRolePrimary:'0',jointRoleAssist:'0',jointRoleStabilize:'0'});render();},setJointNeutral(bones=true,muscles=false,movement?:JointMovement,side:JointSide='both'){jointRig?.neutral(bones,muscles,movement,side);if(jointRig){const c=jointRig.roleCounts();Object.assign(host.dataset,{jointRolePrimary:String(c.primary),jointRoleAssist:String(c.assist),jointRoleStabilize:String(c.stabilize)});}render();},setExercisePose(degrees:number,mode:MotionMode,bones=true,muscles=true){rig?.pose(degrees,mode,bones,muscles);render();},focus(id:string){focusIds([id]);},focusStructures(ids:readonly string[]){focusIds(ids,false);},pan(horizontal:number,vertical:number){
  const distance=-camera.position.distanceTo(controls.target)*.12;
  const offset=new THREE.Vector3().setFromMatrixColumn(camera.matrix,0).multiplyScalar(horizontal*distance)
   .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix,1),vertical*distance);
  camera.position.add(offset);controls.target.add(offset);controls.update();render();remember();
 },zoom(factor:number){if(!Number.isFinite(factor)||factor<=0)return;const offset=camera.position.clone().sub(controls.target);offset.setLength(THREE.MathUtils.clamp(offset.length()*factor,controls.minDistance,controls.maxDistance));camera.position.copy(controls.target).add(offset);controls.update();render();remember();},setView(view:AnatomyCamera,preserveFrame=false){const local=preserveFrame||jointRig?.getScope()==='joint',distance=local?camera.position.distanceTo(controls.target):presetDistance,target=local?controls.target.clone():presetTarget;const positions={front:[0,0,distance],back:[0,0,-distance],left:[distance,0,0],right:[-distance,0,0]};camera.position.fromArray(positions[view]).add(target);controls.target.copy(target);controls.update();render();remember();},update(selected:string|null,visible:ReadonlySet<AtlasLayer>,isolated:string|null=null,hidden:ReadonlySet<string>=new Set(),roles:ReadonlyMap<string,AnatomyExerciseRole>=new Map()){
  restoreNeuralMaterials();tendonMode=false;tendonSelection=null;for(const pin of tendonMarkers.values())pin.visible=false;delete host.dataset.tendonMode;delete host.dataset.tendonMarkers;delete host.dataset.tendonSelection;delete host.dataset.tendonGeometry;selectedId=selected;
  if(!selected){hoverId=null;pickedAnchor=null;}
  const shown=new Set(visibleStructureIds(modelSpec,visible,isolated,hidden));
  for(const mesh of meshes){const structure=structureById.get(mesh.name);if(!structure)continue;mesh.visible=shown.has(structure.id);
   const paint=exerciseMaterialRole(roles.get(structure.id),structure.id===selected),color=anatomyColor(structure.layer,paint.selectedBase);
   for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(material instanceof THREE.MeshStandardMaterial){material.color.set(modelSpec.id==='detailed'?'#ffffff':color);material.emissive.set(paint.emissive);material.emissiveIntensity=paint.intensity;}
  }Object.assign(host.dataset,{baseVisibleMuscles:String(modelSpec.structures.filter(s=>s.layer==='muscle'&&shown.has(s.id)).length),baseVisibleBones:String(modelSpec.structures.filter(s=>s.layer==='bone'&&shown.has(s.id)).length)});render();}};
}
