// Synthetic local workerd fixture, never deployed. The two distinct Workers
// exercise a real private RPC service binding with disjoint key configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {Miniflare}=createRequire(require.resolve('wrangler/package.json'))('miniflare');
const moduleCode=stripTypeScriptTypes(readFileSync(new URL('../standalone/steps-operator-signer.ts',import.meta.url),'utf8'));
const origin='https://synthetic-lab.example.test';
const moduleFile={type:'ESModule',path:'steps-signer.js',contents:moduleCode};
const signerCode=`
import {WorkerEntrypoint} from 'cloudflare:workers';
import {privateStepsOperatorSigner} from './steps-signer.js';
let service;
export class SyntheticSigner extends WorkerEntrypoint {
 async signApproval(bytes){
  // Test-only ephemeral JWK injected by the fixture; imported non-extractably.
  // A real independently administered signer needs separate protected key provisioning.
  if(!service)service=(async()=>privateStepsOperatorSigner({
   isolatedLab:true,enabled:true,origin:this.env.AUDIENCE,publicKey:this.env.VERIFY_KEY,
   privateKey:await crypto.subtle.importKey('jwk',this.env.SYNTHETIC_PRIVATE_KEY,{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
  }))();
  return (await service).signApproval(bytes);
 }
}
export default {fetch(){return new Response('Not found',{status:404})}};
`;
const callerCode=`
import {createStepsOperatorSigner} from './steps-signer.js';
export default {async fetch(request,env){
 try{
  const config={isolatedLab:true,enabled:true,origin:env.AUDIENCE,publicKey:env.VERIFY_KEY,binding:env.SIGNER};
  const sign=await createStepsOperatorSigner(config);
  const bytes=new Uint8Array(await request.arrayBuffer());
  if(new URL(request.url).pathname==='/cancel'){
   const abort=new AbortController();abort.abort();await sign(bytes,abort.signal);
  }
  return new Response(await sign(bytes,new AbortController().signal));
 }catch{return new Response('Rejected',{status:401})}
}};
`;
test('real local private workerd RPC: canonical signature, wrong audience, cancellation, and no signer HTTP ingress',async()=>{
 // Test key never persisted or exposed to caller. No real credentials.
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const pub=await crypto.subtle.exportKey('jwk',pair.publicKey),priv=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const options={compatibilityDate:'2026-05-01'};
 const mf=new Miniflare({workers:[
  {...options,name:'synthetic-review',modules:[{type:'ESModule',path:'review.js',contents:callerCode},moduleFile],
   bindings:{AUDIENCE:origin,VERIFY_KEY:pub},serviceBindings:{SIGNER:{name:'synthetic-private-signer',entrypoint:'SyntheticSigner'}}},
  {...options,name:'synthetic-private-signer',modules:[{type:'ESModule',path:'signer.js',contents:signerCode},moduleFile],
   bindings:{AUDIENCE:origin,VERIFY_KEY:pub,SYNTHETIC_PRIVATE_KEY:priv}}
 ]});
 try{
  const now=Date.now(),make=(audience=origin,owner='synthetic-owner')=>new TextEncoder().encode(JSON.stringify(
   ['doctorcoach/native-steps/operator-approval/v1',audience,owner,'a'.repeat(64),1,'steps-background-v1','healthkit',
    'synthetic-connection','synthetic-generation',1,0,'b'.repeat(64),now+900000,now+60000]));
  const input=make();
  const call=(body,path='/')=>mf.dispatchFetch('http://synthetic.test'+path,{method:'POST',body});
  const wrong=await call(make('https://wrong.example.test'));assert.equal(wrong.status,401);
  const cancelled=await call(input,'/cancel');assert.equal(cancelled.status,401);
  const results=await Promise.all([call(input),call(input)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,401]);
  const receipt=await results.find(r=>r.status===200).text();
  assert.match(receipt,/^[a-f0-9]{128}$/);
  assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pair.publicKey,Buffer.from(receipt,'hex'),input),true);
  // No public signer fetch endpoint even locally; only the named RPC binding.
  const signer=await mf.getWorker('synthetic-private-signer');
  assert.equal((await signer.fetch('http://synthetic.test/',{method:'POST',body:make(origin,'unrelated')})).status,404);
 }finally{await mf.dispose();}
});
