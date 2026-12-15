import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {startOnboardingServer} from '../scripts/onboarding-fixture.mjs';

// A rejected after hook can prevent the next hook from closing its server.
async function closePreviews(previews,remove=rm){
  const results=await Promise.allSettled(previews.map(async({root,server})=>{
    try{await server?.close();}
    finally{await remove(root,{recursive:true,force:true,maxRetries:3});}
  }));
  const errors=results.filter(r=>r.status==='rejected').map(r=>r.reason);
  if(errors.length)throw new AggregateError(errors,'Onboarding preview cleanup failed');
}

test('concurrent onboarding previews stay isolated when their preferred port is occupied',async t=>{
  let hits=0;
  const busy=createServer((_req,res)=>{hits++;res.end('unrelated');});
  busy.listen(0,'127.0.0.1');
  await once(busy,'listening');
  t.after(()=>busy.close());
  const {port}=busy.address();
  const resources=[];
  t.after(()=>closePreviews(resources));
  // Wait for both starts even if one rejects, so cleanup owns every listener.
  const starts=await Promise.allSettled(['light','dark'].map(async theme=>{
    const root=await mkdtemp(resolve('onboarding-test-'));
    const resource={root};
    resources.push(resource);
    await writeFile(join(root,'index.html'),'<main>'+theme+'</main>');
    const fixture=await startOnboardingServer(root,port);
    resource.server=fixture.server;
    // Vite can still write React bundles after scanning and HTTP activity end.
    const optimizer=fixture.server.environments.client.depsOptimizer;
    await optimizer?.scanProcessing;
    await fixture.server.waitForRequestsIdle();
    const discovered=()=>Object.values(optimizer?.metadata.discovered??{});
    await Promise.all(discovered().map(dep=>dep.processing));
    assert.ok(!discovered().some(dep=>dep.processing),'dependency writes still pending');
    return fixture.origin;
  }));
  const previews=starts.map(result=>{
    if(result.status==='rejected')throw result.reason;
    return result.value;
  });
  assert.equal(new Set([...previews,'http://127.0.0.1:'+port]).size,3);
  for(const [index,origin] of previews.entries()){
    const response=await fetch(new URL('/?lang=he&tour=patient',origin));
    assert.equal(response.status,200);
    assert.ok((await response.text()).includes(index===0?'<main>light</main>':'<main>dark</main>'));
  }
  assert.equal(hits,0);
});

test('a failed onboarding cleanup reports the error after releasing both previews',async()=>{
  const closed=[],removed=[];
  const failure=new Error('cache still busy');
  const previews=['light','dark'].map(root=>({root,server:{async close(){closed.push(root);}}}));
  await assert.rejects(closePreviews(previews,async(root,options)=>{
    removed.push(root);
    assert.ok(closed.includes(root));
    if(root==='light')throw failure;
    assert.ok(options.maxRetries>0);
  }),error=>error instanceof AggregateError&&error.errors.length===1&&error.errors[0]===failure);
  assert.deepEqual(closed.sort(),['dark','light']);
  assert.deepEqual(removed.sort(),['dark','light']);
});
