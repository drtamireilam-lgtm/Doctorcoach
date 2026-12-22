import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeActivityObservation,nativeActivityRequest} from '../lib/native-activity-client.ts';

function surface(){const events=new EventTarget(),messages=[];return {events,messages,transport:{request(p){messages.push(p);}},reply(p){events.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:p}));}};}
test('native request rejects an unavailable bridge instead of fabricating steps',async()=>{
 await assert.rejects(nativeActivityRequest({command:'sync',accountScope:'a'},undefined,new EventTarget()),/native/i);
});
test('native callbacks require matching request and account, ignoring a switched account',async()=>{
 const f=surface(),p=nativeActivityRequest({command:'sync',accountScope:'a'},f.transport,f.events,1000);
 const request=f.messages[0];f.reply({...request,accountScope:'b',status:'ok',days:[{steps:999}]});
 f.reply({...request,status:'no-readable-data',platform:'healthkit',days:[]});
 const result=await p;assert.equal(result.status,'no-readable-data');assert.deepEqual(result.days,[]);
});
test('native request can abort and a late reply cannot resolve it',async()=>{
 const f=surface(),controller=new AbortController(),p=nativeActivityRequest({command:'sync',accountScope:'a'},f.transport,f.events,1000,controller.signal);
 controller.abort();await assert.rejects(p,/abort/i);f.reply({...f.messages[0],status:'ok'});
});
test('native request times out without manufacturing a successful observation',async()=>{
 const f=surface();await assert.rejects(nativeActivityRequest({command:'sync',accountScope:'a'},f.transport,f.events,5),/timed out/i);
});
test('native client preserves actionable provider-required result',async()=>{
 const f=surface(),p=nativeActivityRequest({command:'connect',accountScope:'a'},f.transport,f.events,1000);
 f.reply({...f.messages[0],status:'provider-required',platform:'health_connect'});
 assert.equal((await p).status,'provider-required');
});

// Synthetic native windows from the captured OS zone. The host/browser's
// own zone may have changed before the health query completed.
const osDay=(platform='healthkit',steps=0)=>({date:'2026-10-25',timezone:'Asia/Jerusalem',startAt:'2026-10-24T21:00:00.000Z',endAt:'2026-10-25T22:00:00.000Z',observedAt:'2026-10-26T00:00:00.000Z',steps,partial:false,method:platform==='healthkit'?'healthkit_cumulative':'health_connect_aggregate',provenance:[platform==='healthkit'?'healthkit:platform-aggregate':'health-connect:platform-aggregate']});
const nativeResult=(platform='healthkit',days=[osDay(platform)],status='ok')=>({requestId:'synthetic',accountScope:'synthetic',platform,status,days});
test('native observation takes reporting zone from its windows, not browser timezone; zero stays zero',async()=>{
 for(const platform of ['healthkit','health_connect']){
  const observation=nativeActivityObservation(nativeResult(platform),platform);
  assert.equal(observation.timezone,'Asia/Jerusalem');assert.equal(observation.days[0].steps,0);assert.equal(observation.platform,platform);
 }
 const unreadable=nativeActivityObservation(nativeResult('healthkit',[osDay('healthkit',null)],'no-readable-data'));
 assert.equal(unreadable.timezone,'Asia/Jerusalem');assert.equal(unreadable.days[0].steps,null);
});
test('native observation fails closed for mixed zones, wrong platform, inconsistent status or empty windows',async()=>{
 const utc={...osDay(),date:'2026-10-24',timezone:'UTC',startAt:'2026-10-24T00:00:00.000Z',endAt:'2026-10-25T00:00:00.000Z'};
 assert.throws(()=>nativeActivityObservation(nativeResult('healthkit',[osDay(),utc])));
 assert.throws(()=>nativeActivityObservation(nativeResult('health_connect'),'healthkit'));
 assert.throws(()=>nativeActivityObservation(nativeResult('healthkit',[osDay('healthkit',null)])));
 assert.throws(()=>nativeActivityObservation(nativeResult('healthkit',[osDay()],'no-readable-data')));
 assert.throws(()=>nativeActivityObservation(nativeResult('healthkit',[])));
 assert.throws(()=>nativeActivityObservation(nativeResult('healthkit',[{...osDay(),provenance:['synthetic-wrong-source']}])));
 assert.throws(()=>nativeActivityObservation({...nativeResult(),platform:undefined}));
});
test('native read-status cannot be sent for a different connected platform; status-only has no observation',async()=>{
 const result={...nativeResult('health_connect',[],'permission-required'),days:undefined};
 assert.throws(()=>nativeActivityObservation(result,'healthkit'));
 assert.equal(nativeActivityObservation(result,'health_connect'),null);
 assert.throws(()=>nativeActivityObservation({...result,platform:'healthkit'},'healthkit'));
});
