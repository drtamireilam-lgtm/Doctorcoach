import assert from 'node:assert/strict';
import {test} from 'node:test';
import router from '../standalone/steps-lab-router.ts';

const origin='https://doctorcoach-steps-lab.dr-tamireilam.workers.dev';
const good={
 DC_DEPLOYMENT_ENV:'isolated-staging',DC_STEPS_LAB_ONLY:'true',DC_AUTH_ORIGIN:origin,
 DC_STEPS_LAB_ROUTER_ENABLED:'true',DC_STEPS_BACKGROUND_API_ENABLED:'true',
 DC_STEPS_OPERATOR_SERVICE_ENABLED:'true',DC_STEPS_REVIEW_INGRESS_ENABLED:'true',DC_STEPS_REVIEW_UI_ENABLED:'true'
};
const p='/api/steps-review/participant/open',o='/api/steps-review/operator/approve';
function fixture(patch={}){
 const calls=[];
 const binding=name=>({async fetch(req){
  calls.push({name,url:req.url,method:req.method,redirect:req.redirect,cookie:req.headers.get('cookie'),body:req.body?await req.text():null});
  return new Response(name,{headers:{'Cache-Control':'private, no-store','X-Synthetic':name}});
 }});
 const env={...good,STEPS_LAB_APP:binding('app'),STEPS_PARTICIPANT_INGRESS:binding('participant'),STEPS_OPERATOR_INGRESS:binding('operator'),...patch};
 const request=(path,init={})=>router.fetch(new Request(path.startsWith('https://')?path:origin+path,init),env);
 return {request,calls};
}
test('exact fixed role paths route to just one private service binding; ordinary/native paths to the app',async()=>{
 const {request,calls}=fixture();
 for(const [path,name] of [[p,'participant'],['/api/steps-review/participant/cancel','participant'],[o,'operator'],
  ['/steps-review/participant/en','participant'],['/steps-review/participant/he','participant'],
  ['/steps-review/operator/en','operator'],['/steps-review/operator/he','operator'],
  ['/api/native-steps/context','app'],['/api/activity','app'],['/dashboard','app']]){
  const r=await request(path,{method:'POST',body:'synthetic',headers:{cookie:'synthetic-cookie'}});
  assert.equal(await r.text(),name);
  assert.deepEqual(calls.at(-1),{name,url:origin+path,method:'POST',redirect:'manual',cookie:'synthetic-cookie',body:'synthetic'});
 }
 assert.equal(calls.length,10);
});
test('wrong origin, target or router opt-in never reaches any binding',async()=>{
 for(const patch of [{DC_STEPS_LAB_ROUTER_ENABLED:undefined},{DC_STEPS_LAB_ONLY:'false'},{DC_DEPLOYMENT_ENV:'production'},
  {DC_AUTH_ORIGIN:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev'}]){
  const f=fixture(patch);
  for(const path of [p,'/api/activity'])assert.equal((await f.request(path)).status,404);
  assert.deepEqual(f.calls,[]);
 }
 const f=fixture();
 for(const url of ['https://alias.example'+p,'https://doctorcoach-steps-lab.dr-tamireilam.workers.dev:8443'+p])assert.equal((await f.request(url)).status,404);
 assert.deepEqual(f.calls,[]);
});
test('disabled review and UI gates reserve their paths rather than falling through to the app',async()=>{
 for(const gate of ['DC_STEPS_BACKGROUND_API_ENABLED','DC_STEPS_OPERATOR_SERVICE_ENABLED','DC_STEPS_REVIEW_INGRESS_ENABLED']){
  const f=fixture({[gate]:'false'});
  for(const path of [p,o,'/steps-review/operator/en'])assert.equal((await f.request(path)).status,404);
  assert.deepEqual(f.calls,[]);
  assert.equal(await (await f.request('/api/activity')).text(),'app');
 }
 const f=fixture({DC_STEPS_REVIEW_UI_ENABLED:'false'});
 assert.equal((await f.request('/steps-review/operator/he')).status,404);
 assert.equal(await (await f.request(o)).text(),'operator');
});
test('unmatched, encoded, case and nested lookalike review routes never fall through to app',async()=>{
 const f=fixture();
 for(const path of ['/api/steps-review','/steps-review','/api/steps-review/operator/open',p+'/',p+'?credential=synthetic',
  '/api/steps-review/participant/%6fpen','/api/%73teps-review/participant/open','/api%2fsteps-review/participant/open',
  '/API/STEPS-REVIEW/operator/approve','/api/%2573teps%252dreview/operator/approve','/nested//steps-review;ignored/x',
  '/api/%zz/steps-review/operator/approve']){
  const r=await f.request(path);assert.equal(r.status,404,path);assert.match(r.headers.get('cache-control'),/no-store/);
 }
 assert.deepEqual(f.calls,[]);
});
test('failed, absent, redirecting or cookie-setting role binding never falls back or confirms',async()=>{
 for(const binding of [undefined,{async fetch(){throw Error('synthetic-private-cookie');}},
  {async fetch(){return new Response('redirect',{status:302,headers:{Location:'https://bad.example'}});}},
  {async fetch(){return new Response('bad',{headers:{'Set-Cookie':'secret=synthetic'}});}}]){
  const f=fixture({STEPS_PARTICIPANT_INGRESS:binding});
  const r=await f.request(p);assert.equal(r.status,503);assert.equal(r.headers.get('location'),null);
  assert.equal(r.headers.get('set-cookie'),null);assert.ok(!(await r.text()).includes('synthetic-private-cookie'));
  assert.deepEqual(f.calls,[]);
  assert.equal(await (await f.request(o)).text(),'operator');
 }
});
