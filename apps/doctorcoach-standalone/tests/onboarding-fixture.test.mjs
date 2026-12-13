import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {startOnboardingServer} from '../scripts/onboarding-fixture.mjs';

test('concurrent onboarding previews stay isolated when their preferred port is occupied',async t=>{
  let hits=0;
  const busy=createServer((_req,res)=>{hits++;res.end('unrelated');});
  busy.listen(0,'127.0.0.1');
  await once(busy,'listening');
  t.after(()=>busy.close());
  const {port}=busy.address();
  const previews=await Promise.all(['light','dark'].map(async theme=>{
    const root=await mkdtemp(resolve('onboarding-test-'));
    let fixture;
    t.after(async()=>{
      await fixture?.server.close();
      await rm(root,{recursive:true,force:true});
    });
    await writeFile(join(root,'index.html'),'<main>'+theme+'</main>');
    fixture=await startOnboardingServer(root,port);
    // Let Vite finish scanning before teardown removes each temporary cache.
    await fixture.server.environments.client.depsOptimizer?.scanProcessing;
    await fixture.server.waitForRequestsIdle();
    return fixture.origin;
  }));
  assert.equal(new Set([...previews,'http://127.0.0.1:'+port]).size,3);
  for(const [index,origin] of previews.entries()){
    const response=await fetch(new URL('/?lang=he&tour=patient',origin));
    assert.equal(response.status,200);
    assert.ok((await response.text()).includes(index===0?'<main>light</main>':'<main>dark</main>'));
  }
  assert.equal(hits,0);
});
