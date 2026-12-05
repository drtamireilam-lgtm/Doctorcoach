import {test} from 'node:test';
import assert from 'node:assert/strict';
import {injuryAtlas,injuryRegions,injuryGeometry} from '../lib/sports-injury-atlas.ts';
import d from '../lib/prepared/detailed-model.json' with {type:'json'};
test('30 unique bilingual educational conditions cover all eight body regions and resolve real geometry on both sides',()=>{
 assert.equal(injuryAtlas.length,30);assert.equal(new Set(injuryAtlas.map(x=>x.id)).size,30);
 assert.deepEqual(new Set(injuryAtlas.map(x=>x.region)),new Set(injuryRegions.map(x=>x[0])));
 for(const c of injuryAtlas)for(const side of ['right','left']){
  const g=injuryGeometry(c,side,d.structures);assert.ok(g.focus.length,c.id);assert.ok(g.direct.length||g.context.length,c.id);
  for(const id of [...g.direct,...g.context,...g.focus]){const s=d.structures.find(x=>x.id===id);assert.ok(s,c.id);assert.ok(s.side===side||s.side==='midline',id);}
  assert.ok(g.direct.every(id=>!g.context.includes(id)));
  assert.ok(c.explanation.he&&c.explanation.en&&c.location.he&&c.location.en);assert.match(c.source,/^https:\/\//);
 }
});
test('unmodeled ligaments, menisci and radiculopathy remain context only; no replacement nerve or invented lesion',()=>{
 for(const id of ['acl-injury','mcl-injury','meniscus-injury','lateral-ankle-sprain','lumbar-radiculopathy']){
  const g=injuryGeometry(injuryAtlas.find(x=>x.id===id),'right',d.structures);assert.equal(g.coverage,'context');assert.equal(g.direct.length,0);assert.equal(g.nerve,undefined);assert.equal(g.marker,undefined);
 }
});
test('true muscle heads, actual Achilles geometry, approximate cuff landmark and nerve paths are accurately distinguished',()=>{
 const get=id=>injuryGeometry(injuryAtlas.find(x=>x.id===id),'left',d.structures);
 assert.equal(get('calf-strain').direct.length,3);
 assert.equal(get('quadriceps-strain').direct.length,4);
 assert.deepEqual(get('achilles-tendinopathy').direct,['detail-left-calcaneal-tendon']);
 assert.equal(get('rotator-cuff-tendinopathy').marker,'supraspinatus:left');
 assert.equal(get('carpal-tunnel').nerve,'Median nerve');assert.equal(get('ulnar-neuropathy').nerve,'Ulnar nerve');
 assert.equal(get('lumbar-disc-herniation').direct.length,5);
});
