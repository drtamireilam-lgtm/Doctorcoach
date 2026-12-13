import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer as http} from 'node:http';
import {once} from 'node:events';
import {createServer} from 'vite';
import {fixtureSocket,listenFixture} from '../scripts/training-fixture-server.mjs';

test('occupied training port falls back to the actual fixture, never the existing listener',async t=>{
  let stray=0;
  const occupied=http((_req,res)=>{stray++;res.end('unrelated');});
  occupied.listen(0,'127.0.0.1');
  await once(occupied,'listening');
  t.after(()=>occupied.close());
  const {port}=occupied.address();
  const server=await createServer({
    configFile:false, logLevel:'silent', appType:'custom', optimizeDeps:{noDiscovery:true},
    server:{...fixtureSocket(port),watch:null,hmr:false},
    plugins:[{name:'fixture-check',configureServer(vite){
      vite.middlewares.use('/probe',(_req,res)=>res.end('training'));
    }}],
  });
  t.after(()=>server.close());
  const origin=await listenFixture(server);
  assert.notEqual(origin,'http://127.0.0.1:'+port);
  assert.equal(await (await fetch(origin+'/probe')).text(),'training');
  assert.equal(stray,0);
});

test('reject non-loopback or missing fixture addresses before navigating',async()=>{
  for(const address of [null,'path',{address:'0.0.0.0',port:37888},{address:'127.0.0.1',port:0}]){
    await assert.rejects(listenFixture({listen(){},httpServer:{address:()=>address}}),/loopback/);
  }
});
