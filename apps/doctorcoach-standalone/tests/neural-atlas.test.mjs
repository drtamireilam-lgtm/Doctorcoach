import test from 'node:test';
import assert from 'node:assert/strict';
import {neuralRegions,neuralRegion,nervesForMuscle,nerveAtlasHref,readNeuralHash,descendants} from '../lib/neural-atlas.ts';
import {neuralGraph,traceNeuralGraph,nerveMuscles,branchAnchor} from '../lib/neural-atlas-graph.ts';
import {muscles} from '../lib/anatomy-catalog.ts';
const ids=slug=>nervesForMuscle(slug).map(x=>x.nerve.id);
test('five distinct regions, valid canonical muscles, sources, nerve IDs and parent chains',()=>{
 assert.deepEqual(neuralRegions.map(r=>r.id),['cervical','brachial','thoracic','lumbar','sacral']);
 const catalog=new Set(muscles.map(m=>m.slug));
 for(const r of neuralRegions){
  assert.ok(r.sources.length>=2);assert.ok(r.sources.every(s=>s.url.startsWith('https://')));
  assert.equal(new Set(r.nerves.map(n=>n.id)).size,r.nerves.length);
  for(const n of r.nerves){assert.ok(n.name.he&&n.name.en&&n.description.he&&n.description.en);assert.ok(n.roots.every(x=>/^[CTLS]\d+$/.test(x)));assert.ok(n.muscles.every(m=>catalog.has(m.slug)));if(n.kind==='sensory')assert.equal(n.muscles.length,0);
   if(n.parent){assert.ok(r.nerves.some(x=>x.id===n.parent));assert.notEqual(branchAnchor(r,n).id,n.id);assert.ok(!descendants(r,n.id).some(x=>x.id===n.id));}
  }
  const g=neuralGraph(r),nodeIds=new Set(g.nodes.map(x=>x.id));assert.equal(nodeIds.size,g.nodes.length);assert.ok(g.edges.every(e=>nodeIds.has(e.from)&&nodeIds.has(e.to)));
 }
 assert.ok(muscles.every(m=>nervesForMuscle(m.slug).length),'every current catalog muscle has a structured link');
});
test('distinct brachial architecture, root-to-branch path and subbranch destinations',()=>{
 const b=neuralRegion('brachial'),g=neuralGraph(b),edges=new Set(g.edges.map(e=>e.from+'>'+e.to));
 for(const e of ['root-C5>upper','root-C6>upper','root-C7>middle','root-C8>lower','root-T1>lower','upper>ua','upper>up','ua>lateral','ma>lateral','up>posterior','mp>posterior','lp>posterior','la>medial','lateral>median','medial>median','posterior>radial','posterior>axillary','medial>ulnar'])assert.ok(edges.has(e),e);
 assert.equal(g.columns,5);
 const ax=traceNeuralGraph(b,'axillary','');assert.ok(ax.has('root-C5>upper'));assert.ok(ax.has('root-C6>upper'));assert.ok(!ax.has('root-T1>lower'));assert.ok(!ax.has('medial>ulnar'));
 const pin=traceNeuralGraph(b,'posterior-interosseous','');assert.ok(pin.has('posterior>radial'));assert.ok(!pin.has('posterior>axillary'));
 assert.ok(nerveMuscles(b,b.nerves.find(n=>n.id==='radial')).some(x=>x.supply.slug==='extensor-digitorum'));
});
test('muscle distinctions, spinal levels vs peripheral supply and thoracic segmentation',()=>{
 assert.deepEqual(ids('diaphragm'),['phrenic']);
 assert.ok(ids('sternocleidomastoid').includes('accessory'));assert.ok(neuralRegion('cervical').nerves.find(n=>n.id==='accessory').outside);
 assert.deepEqual(ids('biceps-brachii'),['musculocutaneous']);assert.deepEqual(ids('deltoid'),['axillary']);
 assert.ok(ids('flexor-digitorum-profundus').includes('anterior-interosseous'));assert.ok(ids('flexor-digitorum-profundus').includes('ulnar'));
 assert.ok(ids('adductor-magnus').includes('obturator'));assert.ok(ids('adductor-magnus').includes('tibial-division'));
 assert.deepEqual(ids('tibialis-anterior'),['deep-fibular']);assert.deepEqual(ids('gastrocnemius'),['tibial']);
 const t=neuralRegion('thoracic');assert.equal(t.roots.length,12);assert.ok(t.nerves.some(n=>n.id==='subcostal'&&n.roots[0]==='T12'));assert.equal(t.nerves.filter(n=>n.id.startsWith('intercostal-')).length,11);
 assert.ok(ids('rectus-abdominis').includes('subcostal'));assert.ok(!ids('rectus-abdominis').includes('intercostal-2'));
 const s=neuralRegion('sacral');assert.ok(nerveMuscles(s,s.nerves.find(n=>n.id==='sciatic')).some(x=>x.supply.slug==='gastrocnemius'));
});
test('safe deep links and side context',()=>{
 const href=nerveAtlasHref('brachial','axillary','deltoid','right');assert.deepEqual(readNeuralHash(href),{open:true,region:'brachial',nerve:'axillary',muscle:'deltoid',side:'right'});
 assert.deepEqual(readNeuralHash('#learn?neural=1&plexus=unknown&nerve=bad&side=bad'),{open:true,region:'cervical',nerve:'',muscle:'',side:'both'});
 assert.equal(readNeuralHash('#learn?region=shoulder').open,false);
});
