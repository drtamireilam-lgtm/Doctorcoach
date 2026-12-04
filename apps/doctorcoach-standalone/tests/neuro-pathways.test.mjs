import {test} from 'node:test';
import assert from 'node:assert/strict';
import {modelNerves,modelNerveInfo} from '../lib/neuro-3d-mapping.ts';
import {modelNervePathway,nervePathways} from '../lib/neuro-pathways.ts';
import {readFileSync} from 'node:fs';
test('every 3D peripheral nerve has a distinct bilingual route and plain-language function',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/anatomy/neuro-3d-source-and-license.json',import.meta.url)));
 const geometry=manifest.objects.filter(o=>o.layer==='nerve');
 assert.equal(geometry.length,modelNerves.length*2);
 for(const [region,id,name] of modelNerves){
  assert.equal(modelNerveInfo(name)?.nerve.id,id);
  assert.ok(geometry.some(o=>o.name===name+'.l'));assert.ok(geometry.some(o=>o.name===name+'.r'));
  const entry=modelNervePathway(name);assert.ok(entry,name);
  for(const language of ['he','en']){assert.ok(entry.path[language].length>30,name);assert.ok(entry.function[language].length>30,name);}
 }
 for(const language of ['he','en'])for(const field of ['path','function'])assert.equal(new Set(Object.values(nervePathways).map(p=>p[field][language])).size,modelNerves.length);
 assert.equal(modelNervePathway(''),undefined);
});
test('sensory-only modeled nerves do not imply motor innervation',()=>{
 for(const name of ['Saphenous nerve','Sural nerve','Lateral femoral cutaneous nerve']){
  assert.equal(modelNerveInfo(name).supply.length,0);
  assert.match(modelNervePathway(name).function.en,/only|no motor supply/i);
 }
});
