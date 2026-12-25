import assert from 'node:assert/strict';
import {test} from 'node:test';
import {stepsReviewIngress,ingressSettings} from '../standalone/steps-review-ingress.ts';
const origin='https://doctorcoach-steps-lab.dr-tamireilam.workers.dev';
const sid='12345678-1234-1234-1234-123456789abc'.repeat(2),code='dcstepreview_'+'a'.repeat(64);
const config={enabled:true,isolatedLab:true,origin};
const open={platform:'healthkit',confirmed:true};
function request(path='/api/steps-review/participant/open',body=open,changes={}){
 const headers={'content-type':'application/json',origin,'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty','x-dc-steps-review':'1',cookie:'__Host-dc_session='+sid,...changes.headers};
 return new Request(origin+path,{method:'POST',body:JSON.stringify(body),...changes,headers});
}
function fixture(overrides={}){
 const calls=[],limits=[];
 const handle=stepsReviewIngress({...config,role:'participant',limit:async(s)=>{limits.push(s);},binding:{
  async open(...args){calls.push(args);return {ok:true,receipt:{code,expiresAt:Date.now()+90000}};},
  async cancel(...args){calls.push(args);return {ok:true,receipt:{cancelled:true}};}
 },...overrides});
 return {handle,calls,limits};
}
test('valid same-origin explicit participant request derives sid solely from host cookie',async()=>{
 const {handle,calls,limits}=fixture();
 const response=await handle(request());
 assert.equal(response.status,200);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.equal(response.headers.get('access-control-allow-origin'),null);
 const body=await response.json();assert.equal(body.code,code);assert.ok(body.expiresAt>Date.now());
 assert.deepEqual(calls,[[sid,'healthkit',true]]);assert.deepEqual(limits,[sid]);
});
test('disabled, non-LAB, wrong origin, wrong route and preflight fail closed',async()=>{
 for(const config of [{enabled:false},{isolatedLab:false},{origin:'https://wrong.example'}]){
  const {handle,calls}=fixture(config);assert.equal((await handle(request())).status,404);assert.equal(calls.length,0);
 }
 const {handle,calls}=fixture();
 for(const path of ['/api/steps-review/operator/approve','/api/steps-review/participant/%6fpen','/other'])assert.equal((await handle(request(path))).status,404);
 assert.equal((await handle(new Request(origin+'/api/steps-review/participant/open',{method:'OPTIONS'}))).status,405);
 assert.equal(calls.length,0);
});
test('strict browser CSRF metadata, duplicate/missing cookie and ambient bearer are rejected before RPC or rate limit',async()=>{
 const {handle,calls,limits}=fixture();
 for(const headers of [{origin:'null'},{origin:'https://evil.example'},{'sec-fetch-site':'same-site'},{'sec-fetch-site':'cross-site'},
 {'sec-fetch-mode':'navigate'},{'sec-fetch-dest':'document'},{'x-dc-steps-review':'0'},{authorization:'Bearer test'}])
  assert.equal((await handle(request(undefined,undefined,{headers}))).status,403);
 for(const cookie of ['', '__Host-dc_session=bad','__Host-dc_session='+sid+'; __Host-dc_session='+sid])
  assert.equal((await handle(request(undefined,undefined,{headers:{cookie}}))).status,401);
 assert.equal((await handle(request('/api/steps-review/participant/open?sid=foo'))).status,403);
 assert.deepEqual(calls,[]);assert.deepEqual(limits,[]);
});
test('rejects input selectors, malformed confirmation, oversized and non-JSON payloads',async()=>{
 const {handle,calls}=fixture();
 for(const payload of [{...open,sid},{...open,ownerId:'synthetic'},{...open,confirmed:false},{...open,platform:'sensor'},[],null])
  assert.equal((await handle(request(undefined,payload))).status,400);
 assert.equal((await handle(request(undefined,{padding:'a'.repeat(3000)}))).status,413);
 assert.equal((await handle(request(undefined,open,{headers:{'content-type':'text/plain'}}))).status,415);
 assert.equal((await handle(request(undefined,open,{headers:{'content-encoding':'gzip'}}))).status,415);
 assert.equal(calls.length,0);
});
test('operator route accepts only exact confirmation and observation, cannot invoke participant RPC',async()=>{
 const calls=[],handle=stepsReviewIngress({...config,role:'operator',limit:async()=>{},binding:{async approve(...args){calls.push(args);return {ok:true,receipt:{approved:true,expiresAt:Date.now()+90000,version:2}};}}});
 const observation={platform:'health_connect',handoff:'synthetic',observedFingerprint:'b'.repeat(64),confirmedLive:true};
 const path='/api/steps-review/operator/approve';
 for(const invalid of [{...observation,confirmedLive:false},{...observation,ownerId:'other'},{...observation,observedFingerprint:'bad'}])
  assert.equal((await handle(request(path,{code,observation:invalid}))).status,400);
 assert.equal((await handle(request())).status,404);
 const response=await handle(request(path,{code,observation}));
 assert.equal(response.status,200);assert.equal((await response.json()).approved,true);
 assert.deepEqual(calls,[[sid,code,observation]]);
});
test('private failure or malformed/extra receipt is redacted and never confirmed',async()=>{
 for(const [result,status] of [[{ok:false,status:401},401],[{ok:false,status:429},429],[{ok:false,status:401,sid},503],
  [{ok:true,receipt:{code,expiresAt:Date.now()+50000,sid}},503],[{ok:true,receipt:{code,expiresAt:0}},503]]){
  const {handle}=fixture({binding:{async open(){return result;}}});
  const response=await handle(request());assert.equal(response.status,status);assert.ok(!(await response.text()).includes(sid));
 }
 const {handle}=fixture({binding:{async open(){throw new Error(sid);}}});assert.equal((await handle(request())).status,503);
 const limited=fixture({limit:async()=>{throw new Error('unavailable');}});assert.equal((await limited.handle(request())).status,503);assert.equal(limited.calls.length,0);
});

test('review pages need their own opt-in, correct fixed role/origin and host cookie; no GET performs RPC',async()=>{
 const page=origin+'/steps-review/participant/he';
 const get=(url=page,headers={})=>new Request(url,{headers:{cookie:'__Host-dc_session='+sid,...headers}});
 const off=fixture();assert.equal((await off.handle(get())).status,404);
 const {handle,calls,limits}=fixture({uiEnabled:true});
 for(const url of [page+'?code='+code,origin+'/steps-review/operator/he',origin+'/steps-review/participant/xx',origin+'/steps-review/participant/%68e','https://other.example/steps-review/participant/he'])
  assert.equal((await handle(get(url))).status,404);
 assert.equal((await handle(get(page,{cookie:''}))).status,401);
 assert.equal((await handle(new Request(page,{method:'POST'}))).status,405);
 const response=await handle(get());
 assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/^text\/html/);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 assert.match(response.headers.get('content-security-policy'),/form-action 'none'/);
 const html=await response.text();
 assert.match(html,/<html lang="he" dir="rtl">/);
 assert.ok(!html.includes(sid)&&!html.includes(code));
 assert.ok(!html.includes('id="handoff"'));
 assert.deepEqual(calls,[]);assert.deepEqual(limits,[]);
});

test('shared isolated staging and unmarked dedicated host cannot reach either review role even with every flag on',async()=>{
 const db={prepare(){throw Error('no database call');}};
 const env={DC_DEPLOYMENT_ENV:'isolated-staging',DC_AUTH_ORIGIN:origin,DC_STEPS_LAB_ONLY:'true',
  DC_STEPS_BACKGROUND_API_ENABLED:'true',DC_STEPS_OPERATOR_SERVICE_ENABLED:'true',DC_STEPS_REVIEW_INGRESS_ENABLED:'true',
  DC_STEPS_REVIEW_UI_ENABLED:'true',STEPS_REVIEW_RATE_DB:db};
 assert.equal(ingressSettings(env,'participant').isolatedLab,true);
 for(const patch of [{DC_STEPS_LAB_ONLY:undefined},{DC_DEPLOYMENT_ENV:'production'},{DC_AUTH_ORIGIN:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev'}]){
  for(const role of ['participant','operator']){
   const settings=ingressSettings({...env,...patch},role);
   assert.equal(settings.isolatedLab,false);
   const binding={open(){throw Error('not permitted');},approve(){throw Error('not permitted');}};
   const handle=stepsReviewIngress({...settings,role,binding});
   const path='/api/steps-review/'+role+'/'+(role==='participant'?'open':'approve');
   assert.equal((await handle(request(path))).status,404);
   if(patch.DC_AUTH_ORIGIN){
    const oldHostRequest=new Request(patch.DC_AUTH_ORIGIN+path,{method:'POST',headers:{'content-type':'application/json',origin:patch.DC_AUTH_ORIGIN},body:JSON.stringify(open)});
    assert.equal((await handle(oldHostRequest)).status,404);
   }
  }
 }
});
