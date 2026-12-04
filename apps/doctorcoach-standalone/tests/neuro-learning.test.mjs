import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {PropertyBinding,Box3,Vector3} from 'three';
import {neuroTabs,neuroHref,neuroTab,sensoryPoints,peripheralSensory,myotomes,reflexes,pathologyCases,relatedMovementNerves} from '../lib/neuro-learning.ts';
import {neuralRegions,readNeuralHash,nervesForMuscle} from '../lib/neural-atlas.ts';
import {jointMovements} from '../lib/anatomy-joint-movements.ts';
import {muscles} from '../lib/anatomy-catalog.ts';
import {decodeNeuroAsset} from '../lib/neuro-3d-asset.ts';
test('five deep-linkable modules and the existing atlas remain independent',()=>{
 assert.deepEqual(neuroTabs.map(x=>x[0]),['atlas','3d','sensory','exam','pathology','motion']);
 for(const tab of neuroTabs.map(x=>x[0])){assert.equal(neuroTab(neuroHref(tab)),tab);assert.equal(readNeuralHash(neuroHref(tab)).open,true);assert.equal(readNeuralHash(neuroHref(tab)).module??'atlas',tab);}
 assert.equal(readNeuralHash('#learn?neural=1&module=unknown').module,undefined);
});
test('sensory and motor mappings are distinct, valid source-linked facts and existing atlas paths',()=>{
 assert.equal(sensoryPoints.length,28);assert.equal(new Set(sensoryPoints.map(p=>p[0])).size,28);
 assert.ok(sensoryPoints.every(p=>p[5]==='text'||(p[3]>0&&p[3]<200&&p[4]>0&&p[4]<392)));
 for(const [r,n] of peripheralSensory)assert.ok(neuralRegions.find(p=>p.id===r)?.nerves.find(p=>p.id===n));
 for(const [root,,,slug,id] of myotomes){assert.ok(muscles.some(m=>m.slug===slug));assert.ok(nervesForMuscle(slug).some(p=>p.nerve.roots.includes(root)));if(id)assert.ok(jointMovements.some(m=>m.id===id&&m.status==='prototype'));}
 for(const [,,,r,n] of reflexes)assert.ok(neuralRegions.find(p=>p.id===r)?.nerves.find(p=>p.id===n));
 for(const p of pathologyCases){assert.ok(p.source.startsWith('https://'));if(p.region)assert.ok(neuralRegions.find(r=>r.id===p.region)?.nerves.find(n=>n.id===p.nerve));}
 for(const m of jointMovements.filter(m=>m.status==='prototype'))assert.ok(relatedMovementNerves(m.id).length,m.id);
});
test('source-geometry nerve layer load, name uniqueness, attribution and bilateral source bounds',async()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/anatomy/neuro-3d-source-and-license.json',import.meta.url)));
 const gzip=readFileSync(new URL('../public/anatomy/neuro-3d.glb.gz',import.meta.url)),raw=gunzipSync(gzip);
 assert.equal(createHash('sha256').update(gzip).digest('hex'),manifest.gzipSha256);
 assert.equal(createHash('sha256').update(raw).digest('hex'),manifest.sha256);
 assert.equal(manifest.license,'CC BY-SA 4.0');assert.equal(manifest.objects.filter(x=>x.layer==='nerve').length,36);
 const map=new Map(manifest.objects.map(x=>[PropertyBinding.sanitizeNodeName(x.name),x]));
 const {scene}=await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),'');
 let count=0;scene.updateMatrixWorld(true);scene.traverse(o=>{if(!o.isMesh)return;count++;const x=map.get(o.name);assert.ok(x,o.name);const b=new Box3().setFromObject(o);assert.ok(!b.isEmpty());const c=b.getCenter(new Vector3());assert.ok(c.y>0&&c.y<1.7);if(x.layer==='nerve'){assert.ok(x.name.endsWith('.r')?c.x<0:c.x>0,x.name);assert.ok(o.geometry.attributes.position.count>20,x.name);}});
 assert.equal(count,map.size);assert.equal(count,121);
});

test('neural asset accepts raw GLB after transparent HTTP decompression and verified gzip; rejects corrupted bytes',async()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/anatomy/neuro-3d-source-and-license.json',import.meta.url)));
 const gzip=readFileSync(new URL('../public/anatomy/neuro-3d.glb.gz',import.meta.url)),raw=gunzipSync(gzip);
 const buffer=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
 assert.deepEqual(Buffer.from(await decodeNeuroAsset(buffer(gzip),manifest)),raw);
 assert.deepEqual(Buffer.from(await decodeNeuroAsset(buffer(raw),manifest)),raw);
 const invalid=Buffer.from(raw);invalid[invalid.length-1]^=1;await assert.rejects(decodeNeuroAsset(buffer(invalid),manifest),/checksum/);
 const badGzip=Buffer.from(gzip);badGzip[badGzip.length-1]^=1;await assert.rejects(decodeNeuroAsset(buffer(badGzip),manifest),/checksum/);
});
