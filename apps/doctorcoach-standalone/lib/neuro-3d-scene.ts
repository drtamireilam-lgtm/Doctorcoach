import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {gunzipSync} from 'fflate';
type Options={selected:string;side:'both'|'left'|'right';bones:boolean;muscles:boolean;nerves:boolean;isolate:boolean};
type Layer='nerve'|'bone'|'muscle';
export type NeuroScene={update:(o:Options)=>void;view:(v:'front'|'back'|'left')=>void;focus:()=>void;reset:()=>void;dispose:()=>void};
export async function createNeuroScene(host:HTMLElement,signal:AbortSignal):Promise<NeuroScene>{
 const [r,m]=await Promise.all([fetch('/anatomy/neuro-3d.glb.gz',{signal}),fetch('/anatomy/neuro-3d-source-and-license.json',{signal})]);if(!r.ok||!m.ok)throw Error('Neural asset unavailable');
 const manifest=await m.json() as {objects:{name:string;layer:Layer}[]};const layers=new Map(manifest.objects.map(x=>[THREE.PropertyBinding.sanitizeNodeName(x.name),x]));
 const data=gunzipSync(new Uint8Array(await r.arrayBuffer()));const gltf=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength) as ArrayBuffer,'');
 const scene=new THREE.Scene(),root=gltf.scene;scene.add(root);scene.background=new THREE.Color('#10222b');
 const entries:{mesh:THREE.Mesh;name:string;layer:Layer}[]=[];root.traverse(o=>{if(o instanceof THREE.Mesh){const entry=layers.get(o.name);if(!entry)throw Error('Unknown source object '+o.name);entries.push({mesh:o,name:entry.name,layer:entry.layer});}});
 if(entries.length!==manifest.objects.length)throw Error('Incomplete neural asset');
 const disposeModel=()=>{root.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();for(const material of Array.isArray(o.material)?o.material:[o.material])material.dispose();}});};
 if(signal.aborted){disposeModel();throw Error('Aborted');}
 let renderer:THREE.WebGLRenderer;try{renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'low-power'});}catch(e){disposeModel();throw e;}
 const camera=new THREE.PerspectiveCamera(37,1,.005,25),controls=new OrbitControls(camera,renderer.domElement);
 const bound=new THREE.Box3().setFromObject(root),center=bound.getCenter(new THREE.Vector3()),size=bound.getSize(new THREE.Vector3());let last:Options={selected:'',side:'both',bones:true,muscles:false,nerves:true,isolate:false};
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));host.appendChild(renderer.domElement);renderer.domElement.style.width='100%';renderer.domElement.style.height='100%';
 scene.add(new THREE.HemisphereLight(0xffffff,0x728699,2.1));const light=new THREE.DirectionalLight(0xffffff,2.2);light.position.set(3,4,5);scene.add(light);
 controls.enableDamping=false;controls.minDistance=.035;controls.maxDistance=8;
 const draw=()=>renderer.render(scene,camera);
 function fit(c:THREE.Vector3,s:THREE.Vector3,dir:THREE.Vector3){const distance=Math.max(s.y,s.x/Math.max(camera.aspect,.6),s.z)*1.65+.04;controls.target.copy(c);camera.position.copy(c).addScaledVector(dir,distance);camera.lookAt(c);controls.update();draw();}
 const view=(v:'front'|'back'|'left')=>fit(center,size,new THREE.Vector3(v==='left'?1:0,0,v==='front'?1:v==='back'?-1:0));
 const resize=()=>{const w=Math.max(host.clientWidth,300),h=Math.max(host.clientHeight,320);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);draw();};
 const ro=new ResizeObserver(resize);ro.observe(host);controls.addEventListener('change',draw);
 function update(o:Options){last=o;for(const e of entries){const match=!o.selected||e.name===o.selected+'.r'||e.name===o.selected+'.l';const side=o.side==='both'||(o.side==='left'?e.name.endsWith('.l'):e.name.endsWith('.r'))||!/[.]([rl])$/.test(e.name);e.mesh.visible=side&&(e.layer==='nerve'?o.nerves&&(!o.isolate||match):e.layer==='bone'?o.bones:o.muscles);if(e.layer==='nerve'){if(!e.mesh.userData.ownMaterial){e.mesh.material=(e.mesh.material as THREE.Material).clone();e.mesh.userData.ownMaterial=true;}const mat=e.mesh.material as THREE.MeshStandardMaterial;mat.color.set(match?0xffbc49:0x827141);mat.emissive.set(match?0x463000:0x000000);}}draw();}
 function focus(){const b=new THREE.Box3();for(const e of entries)if(e.layer==='nerve'&&e.mesh.visible&&last.selected&&e.name.startsWith(last.selected+'.'))b.expandByObject(e.mesh);if(!b.isEmpty())fit(b.getCenter(new THREE.Vector3()),b.getSize(new THREE.Vector3()),new THREE.Vector3(0,0,1));}
 resize();view('front');update(last);
 return {update,view,focus,reset:()=>view('front'),dispose(){ro.disconnect();controls.removeEventListener('change',draw);controls.dispose();disposeModel();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();}};
}
