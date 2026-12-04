import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {neuralDetailedRegistration as r,registerNeuralPoint} from '../lib/neural-detailed-registration.ts';
import {linkedNeuralMuscles} from '../lib/neuro-3d-mapping.ts';
const file=n=>readFileSync(new URL('../public/anatomy/'+n,import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
test('registration is pinned to exact assets and all 69 paired source skeletal structures',()=>{
 const source=JSON.parse(file('neuro-3d-source-and-license.json')),target=JSON.parse(file('detailed-source-and-license.json'));
 assert.equal(sha(gunzipSync(file('neuro-3d.glb.gz'))),r.sourceSha256);assert.equal(source.sha256,r.sourceSha256);assert.equal(sha(file('detailed.glb')),r.targetSha256);assert.equal(target.glbSha256,r.targetSha256);
 assert.equal(r.anchors.length,69);assert.equal(new Set(r.anchors.map(a=>a.target)).size,69);assert.equal(new Set(r.anchors.map(a=>a.source)).size,69);
 for(const a of r.anchors){assert.ok(source.objects.some(o=>o.name===a.source&&o.layer==='bone'));assert.ok(target.structures.some(s=>s.id===a.target&&s.layer==='bone'));assert.ok([...a.from,...a.to,...a.weight].every(Number.isFinite));}
});
test('smooth registration improves paired skeletal centers; bounded source deformation and held-out landmark residuals are disclosed',()=>{
 const errors=r.anchors.map(a=>Math.hypot(...registerNeuralPoint(...a.from).map((x,i)=>x-a.to[i])));
 assert.ok(Math.abs(Math.sqrt(errors.reduce((s,x)=>s+x*x,0)/errors.length)-r.metrics.fitRmsM)<1e-7);
 assert.ok(Math.max(...errors)<.012);assert.ok(r.metrics.looRmsM<.006&&r.metrics.looMaxM<.02);assert.ok(r.metrics.minDeterminant>.5&&r.metrics.maxStretch<1.35&&r.metrics.minStretch>.65&&r.metrics.maxDisplacementM<.05);
});
test('integrated muscles are selected by canonical innervation, not geometric proximity',()=>{const a=linkedNeuralMuscles('Axillary nerve'),b=linkedNeuralMuscles('Musculocutaneous nerve');assert.ok(a.has('deltoid'));assert.ok(!a.has('biceps-brachii'));assert.ok(b.has('biceps-brachii'));assert.equal(linkedNeuralMuscles('Saphenous nerve').size,0);});
test('direct muscle-to-nerve choices distinguish documented branch and source mesh',async()=>{const {muscleNerveChoices}=await import('../lib/neuro-3d-mapping.ts');const d=muscleNerveChoices('deltoid'),b=muscleNerveChoices('biceps-brachii');assert.ok(d.some(x=>x.modelName==='Axillary nerve'&&x.exact));assert.ok(b.some(x=>x.modelName==='Musculocutaneous nerve'&&x.exact));assert.ok(!d.some(x=>x.modelName==='Musculocutaneous nerve'));assert.deepEqual(muscleNerveChoices('not-a-muscle'),[]);});
