// Synthetic-only local crypto / private service contract tests. No credentials or health data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createStepsOperatorSigner,privateStepsOperatorSigner} from '../standalone/steps-operator-signer.ts';
const origin='https://steps-lab.example.test';
const encode=fields=>new TextEncoder().encode(JSON.stringify(fields));
const at=()=>Date.now();
const decision=(overrides={})=>{
 const now=at();
 const fields=['doctorcoach/native-steps/operator-approval/v1',origin,'synthetic-owner','a'.repeat(64),1,
  'steps-background-v1','healthkit','synthetic-connection','synthetic-generation',1,0,'b'.repeat(64),now+900000,now+60000];
 for(const [i,v] of Object.entries(overrides))fields[Number(i)]=v;
 return encode(fields);
};
async function fixture(){
 const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
 const publicKey=await crypto.subtle.exportKey('jwk',key.publicKey);
 const settings={isolatedLab:true,enabled:true,origin,publicKey};
 const service=await privateStepsOperatorSigner({...settings,privateKey:key.privateKey});
 let calls=0;
 const binding={async signApproval(bytes){calls++;return service.signApproval(bytes);}};
 return {key,settings,service,binding,calls:()=>calls,sign:await createStepsOperatorSigner({...settings,binding})};
}
const signal=()=>new AbortController().signal;
const denied={message:'Steps operator signer unavailable'};
test('actual private P-256 service signs one exact canonical decision; duplicates denied',async()=>{
 const f=await fixture(),input=decision();
 assert.equal(f.key.privateKey.extractable,false);
 const signature=await f.sign(input,signal());
 assert.match(signature,/^[a-f0-9]{128}$/);
 assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},f.key.publicKey,Buffer.from(signature,'hex'),input),true);
 await assert.rejects(f.sign(input,signal()),denied);
 assert.equal(f.calls(),2);
 const another=decision({6:'health_connect',2:'synthetic-other'});
 assert.match(await f.sign(another,signal()),/^[a-f0-9]{128}$/);
});
test('both boundaries reject malformed or noncanonical and out-of-scope decisions',async()=>{
 const f=await fixture();
 const valid=decision(),fields=JSON.parse(new TextDecoder().decode(valid));
 const bad=[
  new Uint8Array(0),new Uint8Array(4097),new Uint8Array([255]),new TextEncoder().encode(' '+JSON.stringify(fields)),
  new TextEncoder().encode('\ufeff'+JSON.stringify(fields)),encode([...fields,'extra']),encode(fields.slice(0,-1)),
  decision({0:'arbitrary-signature'}),decision({1:'https://other.example.test'}),decision({2:''}),decision({2:'bad\nowner'}),
  decision({3:'A'.repeat(64)}),decision({4:-1}),decision({4:1.5}),decision({5:'other-consent'}),decision({6:'other'}),
  decision({7:''}),decision({8:'x'.repeat(129)}),decision({9:2147483647}),decision({10:-1}),decision({11:'B'.repeat(64)}),
  decision({12:at()+900001+1000}),decision({13:at()-1}),decision({13:at()+61000}),decision({12:at()+500,13:at()+10000}),
  new TextEncoder().encode(JSON.stringify(fields).replace(',1,0,',',1.0,0,')),
 ];
 for(const input of bad){
  await assert.rejects(f.sign(input,signal()),denied);
  await assert.rejects(f.service.signApproval(input),denied);
 }
 assert.equal(f.calls(),0);
});
test('disabled, non-LAB, malformed trust, extractable key and mixed key fail closed',async()=>{
 const f=await fixture();
 for(const override of [{enabled:false},{isolatedLab:false},{origin:'http://example.test'},{origin:origin+'/'},{publicKey:{...f.settings.publicKey,d:'secret'}}]){
  await assert.rejects(createStepsOperatorSigner({...f.settings,binding:f.binding,...override}),denied);
  await assert.rejects(privateStepsOperatorSigner({...f.settings,privateKey:f.key.privateKey,...override}),denied);
 }
 const other=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
 const exportable=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 await assert.rejects(privateStepsOperatorSigner({...f.settings,privateKey:exportable.privateKey}),denied);
 await assert.rejects(privateStepsOperatorSigner({...f.settings,privateKey:f.key.publicKey}),denied);
 const mismatch=await privateStepsOperatorSigner({...f.settings,privateKey:other.privateKey});
 await assert.rejects(mismatch.signApproval(decision()),denied);
 await assert.rejects(createStepsOperatorSigner({...f.settings}),denied);
});
test('caller refuses forged, malformed, wrong-key and changed-message responses',async()=>{
 const f=await fixture(),other=await fixture();
 for(const signApproval of [
  async()=>({signature:'0'.repeat(128)}),async()=> '0'.repeat(128),async()=> 'A'.repeat(128),
  bytes=>other.service.signApproval(bytes),async bytes=>f.service.signApproval(decision({2:'synthetic-unrelated'})),
  async bytes=>{bytes[0]=0;return '0'.repeat(128);},
  async()=>{throw new Error('sensitive synthetic error');}
 ]){
  const sign=await createStepsOperatorSigner({...f.settings,binding:{signApproval}});
  await assert.rejects(sign(decision(),signal()),denied);
 }
});
test('pre-abort and late response after cancellation/deadline never yields a signature',async()=>{
 const f=await fixture();const ctl=new AbortController();ctl.abort();
 await assert.rejects(f.sign(decision(),ctl.signal),denied);assert.equal(f.calls(),0);
 let release,start;const ready=new Promise(r=>start=r),waiting=new Promise(r=>release=r);
 const sign=await createStepsOperatorSigner({...f.settings,binding:{async signApproval(bytes){start();await waiting;return f.service.signApproval(bytes);}}});
 const live=new AbortController(),pending=sign(decision(),live.signal);
 await ready;live.abort();await assert.rejects(pending,denied);release();
 const late=await createStepsOperatorSigner({...f.settings,binding:{async signApproval(){await new Promise(r=>setTimeout(r,300));return '0'.repeat(128);}}});
 await assert.rejects(late(decision({13:at()+150}),signal()),denied);
});
test('concurrent duplicate decisions permit exactly one signing; input mutation after call cannot change bytes',async()=>{
 const f=await fixture(),input=decision();
 const settled=await Promise.allSettled(Array.from({length:8},()=>f.service.signApproval(input)));
 assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);
 const mutable=decision({2:'synthetic-mutable'}),original=mutable.slice();
 const result=f.sign(mutable,signal());mutable.fill(0);
 const signature=await result;
 assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},f.key.publicKey,Buffer.from(signature,'hex'),original),true);
});
test('bounded private service denies additional distinct decisions rather than evicting live replay guards',async()=>{
 const f=await fixture();
 const results=[];
 for(let i=0;i<64;i++)results.push(await f.service.signApproval(decision({7:'synthetic-'+i})));
 assert.equal(results.length,64);
 await assert.rejects(f.service.signApproval(decision({7:'synthetic-over-limit'})),denied);
});
