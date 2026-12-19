import test from 'node:test';
import assert from 'node:assert/strict';
import {careRequest,CareRequestError} from '../lib/care-request.ts';
import {emptyResource,failedResource} from '../lib/care-resource-state.ts';
const url='/api/dashboard';
for(const status of [401,403,404])for(const [action,path,body] of [
 ['history','/api/anatomy-pain'],['catalog','/api/anatomy-pain?catalog=1'],
 ['save','/api/anatomy-pain',{id:'synthetic',ownerId:'owner-a'}]
]){
 test('pain '+action+' releases private data on '+status+' before reading the body',async()=>{
  let requests=0,reads=0;
  const fetcher=async()=>{
   requests++;
   return {ok:false,status,json:async()=>{reads++;await new Promise(r=>setTimeout(r,40));return {error:'synthetic'};}};
  };
  await assert.rejects(careRequest(path,body,'POST',{timeoutMs:10,fetcher}),e=>{
   assert.ok(e instanceof CareRequestError);
   assert.equal(e.status,status);
   assert.equal(failedResource({...emptyResource(path),data:{ownerId:'owner-a'}},path,e.message,e.status).data,null);
   return true;
  });
  assert.deepEqual([requests,reads],[1,0]);
 });
}
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
test('successful private GET retains no-store and returns real data',async()=>{
 let request;
 const data=await careRequest(url,undefined,'POST',{timeoutMs:100,fetcher:async(_,init)=>{request=init;return json({clients:[]});}});
 assert.deepEqual(data,{clients:[]});assert.equal(request.method,'GET');assert.equal(request.cache,'no-store');assert.equal(request.signal.aborted,false);
});
test('hung GET settles as timeout and aborts transport',async()=>{
 let signal;
 await assert.rejects(careRequest(url,undefined,'POST',{timeoutMs:10,fetcher:(_,init)=>{signal=init.signal;return new Promise(()=>{});}}),e=>e instanceof CareRequestError&&e.status===408);
 assert.equal(signal.aborted,true);
});
test('hung JSON body is covered by same deadline and retry can succeed',async()=>{
 let signal;
 await assert.rejects(careRequest(url,undefined,'POST',{timeoutMs:10,fetcher:async(_,init)=>{signal=init.signal;return {ok:true,status:200,json:()=>new Promise(()=>{})};}}),e=>e.status===408);
 assert.equal(signal.aborted,true);
 assert.deepEqual(await careRequest(url,undefined,'POST',{timeoutMs:100,fetcher:async()=>json({clients:[]})}),{clients:[]});
});
test('authentication and authorization errors remain distinct and clear private data',async()=>{
 const current={...emptyResource(url),data:{clients:[{id:'synthetic'}]},loading:false};
 for(const status of [401,403]){
  await assert.rejects(careRequest(url,undefined,'POST',{timeoutMs:100,fetcher:async()=>json({error:'Denied'},status)}),e=>e.status===status);
  assert.equal(failedResource(current,url,'Denied',status).data,null);
 }
 const failure=failedResource(current,url,'Timed out',408);
 assert.equal(failure.loading,false);assert.equal(failure.data,null);
});
test('writes are not aborted or retried by the read deadline',async()=>{
 let calls=0;
 const result=await careRequest(url,{id:'synthetic'},'POST',{timeoutMs:1,fetcher:async(_,init)=>{calls++;assert.equal(init.method,'POST');assert.equal(init.signal,undefined);await new Promise(r=>setTimeout(r,20));return json({ok:true});}});
 assert.deepEqual(result,{ok:true});assert.equal(calls,1);
});
test('non-JSON success and network failure are not mistaken for empty data',async()=>{
 await assert.rejects(careRequest(url,undefined,'POST',{timeoutMs:100,fetcher:async()=>new Response('<html>error</html>')}),e=>e.status===502);
 await assert.rejects(careRequest(url,undefined,'POST',{timeoutMs:100,fetcher:async()=>{throw new Error('offline');}}),e=>e.status===0);
});
for(const status of [401,403])for(const method of ['GET','POST']){
 test('wellness '+method+' recognizes '+status+' before parsing a stalled denial',async()=>{
  let reads=0,requests=0;
  const body=method==='POST'?{expectedViewerId:'synthetic'}:undefined;
  const resource=body?'/api/wellness':'/api/wellness?client=synthetic';
  const fetcher=async()=>{
   requests++;
   return {ok:false,status,json:async()=>{reads++;await new Promise(r=>setTimeout(r,40));return {error:'Private detail'};}};
  };
  await assert.rejects(careRequest(resource,body,method,{timeoutMs:10,fetcher}),
   e=>e instanceof CareRequestError&&e.status===status&&!e.message.includes('Private detail'));
  assert.equal(requests,1);
  assert.equal(reads,0);
 });
}
for(const path of ['/api/care','/api/care/team','/api/care/team?client=synthetic','/api/passport?expectedOwnerId=synthetic'])for(const status of [401,403]){
 test(path+' clears the private view on '+status+' even if the body never arrives',async()=>{
  const current={...emptyResource(path),data:{private:'synthetic'},loading:false};
  const fetcher=async()=>({ok:false,status,json:()=>new Promise(()=>{})});
  await assert.rejects(careRequest(path,undefined,'GET',{timeoutMs:20,fetcher}),e=>{
   assert.equal(e.status,status);
   assert.equal(failedResource(current,path,e.message,e.status).data,null);
   return true;
  });
 });
}
for(const action of ['note','reviewCheckin','checkin','previewInvite','acceptInvite','revoke'])for(const status of [401,403])test(action+' denial '+status+' closes the file without waiting on the error body',async()=>{
 let parsed=false;
 const fetcher=async()=>({ok:false,status,json:async()=>{parsed=true;return {error:'synthetic detail'};}});
 await assert.rejects(careRequest(action==='note'||action==='reviewCheckin'?'/api/care/team':'/api/care',{action},'POST',{fetcher}),e=>e.status===status);
 assert.equal(parsed,false);
});
for(const status of [401,403])test('intake save handles '+status+' before reading the error body',async()=>{
 let parsed=false;
 const fetcher=async()=>({ok:false,status,json:async()=>{parsed=true;return {error:'synthetic detail'};}});
 await assert.rejects(careRequest('/api/onboarding',{answers:{},expectedOwnerId:'synthetic'},'POST',{fetcher}),e=>e.status===status);
 assert.equal(parsed,false);
});

for(const status of [401,403])for(const [operation,path,body] of [
 ['lab results','/api/medical-labs?client=synthetic'],
 ['lab save','/api/medical-labs',{action:'create'}],
 ['active','/api/appointments?manage=1&view=active&search=1'],
 ['history','/api/appointments?manage=1&view=history'],
 ['trainee','/api/appointments'],
 ['feedback','/api/appointments',{action:'submitFeedback'}],
 ['calendar','/api/appointments',{action:'retryCalendar'}],
]){
 test(operation+' discards stale data on '+status+' with a stalled error body',async()=>{
  let requests=0,reads=0,cancels=0;
  const fetcher=async()=>{
   requests++;
   return {ok:false,status,body:{cancel:async()=>{cancels++;}},
    json:async()=>{reads++;await new Promise(r=>setTimeout(r,50));return {error:'synthetic'};}};
  };
  const page={...emptyResource(path),data:{items:[{id:'synthetic'}]}};
  await assert.rejects(careRequest(path,body,'POST',{timeoutMs:10,fetcher}),error=>{
   assert.equal(error.status,status);
   assert.equal(failedResource(page,path,error.message,error.status).data,null);
   return true;
  });
  assert.deepEqual([requests,reads,cancels],[1,0,1]);
 });
}
