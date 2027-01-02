import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {authPage,oauthCompletion} from '../standalone/page.ts';
import {legacyLinkPage} from '../standalone/legacy-link-page.ts';
const script=html=>html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
const flush=async()=>{for(let n=0;n<4;n++)await new Promise(resolve=>setImmediate(resolve));};
async function ui({historyState=null,hash='',incoming='',search='',responses={},isolatedStaging=false,globals={},signout=false,logoutContext='',english=false}={}){
 const response=authPage({signout,logoutContext,returnTo:'/#program',english,isolatedStaging}),html=await response.text(),nodes=new Map(),calls=[],redirects=[];
 for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{hidden: new RegExp('id="'+m[1]+'" hidden').test(html),disabled:false,value:'',textContent:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;},focus(){this.focused=true;},scrollIntoView(){this.scrolled=true;}});
 for(const id of ['email-form','code-form','new-form','link-form']){const node=nodes.get(id);if(!node)continue;const fields={email:{value:'',focus(){}},code:{value:'123456',focus(){}},confirmed:{checked:false}};node.fields=fields;node.elements={namedItem:name=>fields[name]};node.querySelector=selector=>selector.includes('code')?fields.code:selector.includes('email')?fields.email:{disabled:false};}
 if(nodes.has('signin-language'))nodes.get('signin-language').href='https://test.local/auth/signin?lang='+(english?'he':'en');
 const location={hash:incoming?'#legacy_proof='+encodeURIComponent(incoming):hash,pathname:'/auth/signin',search,assign:url=>redirects.push(url),replace:url=>redirects.push(url)};
 const history={state:historyState,replaceState(state,title,url){this.state=state;if(url===undefined)return;location.hash='';location.search=new URL(url,'https://test.local').search;}};
 const context={AbortController,setTimeout,clearTimeout,URL,URLSearchParams,Date,Error,Object,encodeURIComponent,location,history,setInterval(){},...globals,document:{getElementById:id=>nodes.get(id)||null,querySelectorAll:()=>[...nodes.values()]},fetch:async(path,init)=>{calls.push([path,JSON.parse(init.body)]);const value=responses[path]??(path==='/auth/status'?{status:401}:path==='/auth/pending'?{pending:false}:{});if(typeof value==='function')return value(init);return {ok:!value.status||value.status<400,status:value.status||200,json:async()=>value};}};
 new vm.Script(script(html)).runInNewContext(context);await flush();
 return {nodes,calls,redirects,location,history,async event(id,event='click'){
  // Keep the address blank during startup, as in the actual page.
  if(id==='email-form'&&event==='submit')nodes.get(id).fields.email.value||='new@example.test';
  nodes.get(id).listeners[event]({preventDefault(){},target:nodes.get(id)});await flush();}};
}
test('HE/EN sign-in and old-runtime pages have valid scripts, explicit confirmation and strict CSP',async()=>{
 for(const english of [true,false])for(const signout of [true,false]){
  const response=authPage({signout,returnTo:'/?x="</script><script>alert(1)</script>',english}),html=await response.text();
  assert.match(html,new RegExp('dir="'+(english?'ltr':'rtl')+'"'));assert.equal((html.match(/<script /g)||[]).length,1);new vm.Script(script(html));
  assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);assert.equal(response.headers.get('Cache-Control'),'no-store');
  if(!signout){assert.match(html,/name="confirmed" required/);assert.ok(!html.includes('external-proof'));assert.match(html,/prefers-color-scheme:light/);}
 }
 for(const english of [true,false]){const r=legacyLinkPage('https://staging.example.test',english);new vm.Script(script(await r.text()));assert.equal(r.headers.get('Referrer-Policy'),'no-referrer');}
});
test('unlinked user is guided to existing account and cannot silently register or use an unconfigured bridge',async()=>{
 const f=await ui({responses:{'/auth/status':{authenticated:true,linked:false,email:'new@example.test',canRegister:false,linkingReady:false}}});
 assert.equal(f.nodes.get('account').hidden,false);assert.equal(f.nodes.get('not-ready').hidden,false);assert.equal(f.nodes.get('start').disabled,true);assert.equal(f.nodes.get('new-form').hidden,true);
 assert.ok(!f.calls.some(([p])=>p==='/auth/register'));assert.equal(f.nodes.get('account-title').focused,true);
});
test('new account requires a separate unchecked confirmation before posting',async()=>{
 const f=await ui({responses:{'/auth/status':{authenticated:true,linked:false,canRegister:true,email:'new@example.test',registrationContext:'current-session',linkingReady:false},'/auth/register':{linked:true}}});
 await f.event('new-form','submit');assert.ok(!f.calls.some(([p])=>p==='/auth/register'));
 f.nodes.get('new-form').fields.confirmed.checked=true;await f.event('new-form','submit');assert.ok(f.calls.some(([p,b])=>p==='/auth/register'&&b.confirmed));assert.deepEqual(f.redirects,['/#program']);
});
test('returned proof is cleared from address bar, inspected and never linked before user confirmation',async()=>{
 const f=await ui({incoming:'signed-proof',responses:{'/auth/status':{authenticated:true,linked:false,canRegister:true,email:'new@example.test',registrationContext:'current-session',linkingReady:true},'/auth/link/inspect':{existingEmail:'old@example.test',signInEmail:'new@example.test'},'/auth/link':{linked:true}}});
 assert.equal(f.location.hash,'');assert.equal(f.nodes.get('review').hidden,false);assert.equal(f.nodes.get('existing-email').textContent,'old@example.test');assert.ok(!f.calls.some(([p])=>p==='/auth/link'));
 await f.event('link-form','submit');assert.ok(!f.calls.some(([p])=>p==='/auth/link'));
 f.nodes.get('link-form').fields.confirmed.checked=true;await f.event('link-form','submit');assert.ok(f.calls.some(([p,b])=>p==='/auth/link'&&b.proof==='signed-proof'&&b.confirmed));
});
test('wrong code and repeated immediate resend show feedback without duplicate send requests',async()=>{
 const f=await ui({responses:{'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':{status:401}}});await f.event('email-form','submit');assert.equal(f.nodes.get('resend').disabled,true);
 await f.event('resend');assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,1);
 await f.event('code-form','submit');assert.match(f.nodes.get('code-message').textContent,/הקוד שגוי/);assert.ok(!f.calls.some(([p])=>p==='/auth/register'));
 assert.equal(f.nodes.get('code-message').scrolled,true);
});

test('switch email restores entry and sends the replacement address',async()=>{
 const f=await ui({responses:{'/auth/send':{sent:true,challengeContext:'test-form'}}});
 await f.event('email-form','submit');
 assert.equal(f.nodes.get('code-form').hidden,false);
 f.nodes.get('code-form').fields.code.value='123456';
 // Exercise restoration even when an earlier account response hid the form.
 f.nodes.get('email-form').hidden=true;
 await f.event('switch-email');
 assert.equal(f.nodes.get('email-form').hidden,false);
 assert.equal(f.nodes.get('code-form').hidden,true);
 assert.equal(f.nodes.get('code-form').fields.code.value,'');
 assert.equal(f.nodes.get('message').textContent,'');
 assert.equal(f.nodes.get('code-message').textContent,'');
 f.nodes.get('email-form').fields.email.value='replacement@example.test';
 await f.event('email-form','submit');
 assert.equal(f.calls.filter(([p])=>p==='/auth/send').at(-1)[1].email,'replacement@example.test');
 assert.equal(f.nodes.get('code-form').hidden,false);
});

test('isolated staging offers a separate test account without legacy links or proof requests',async()=>{
 for(const english of [false,true]){
  const html=await authPage({signout:false,returnTo:'/',english,isolatedStaging:true}).text();
  assert.ok(!html.includes('https://doctorcoach.dr-tamireilam.chatgpt.site/'));
  assert.ok(!html.includes('id="start"'));assert.match(html,/<details open>/);
  new vm.Script(script(html));
 }
 const f=await ui({isolatedStaging:true,incoming:'old-proof',responses:{'/auth/status':{authenticated:true,linked:false,canRegister:true,email:'new@example.test',registrationContext:'current-session',linkingReady:false},'/auth/register':{linked:true}}});
 assert.equal(f.nodes.get('account').hidden,false);assert.equal(f.nodes.get('new-form').hidden,false);
 assert.ok(!f.calls.some(([p])=>p.startsWith('/auth/link')));
 await f.event('new-form','submit');assert.ok(!f.calls.some(([p])=>p==='/auth/register'));
 f.nodes.get('new-form').fields.confirmed.checked=true;await f.event('new-form','submit');
 assert.deepEqual(f.redirects,['/#program']);
});

test('refresh restores code entry from the server challenge and does not send another email',async()=>{
 const f=await ui({responses:{'/auth/pending':{pending:true,challengeContext:'test-form',email:'resume@example.test',resendAt:Date.now()+30000}}});
 assert.equal(f.nodes.get('code-form').hidden,false);
 assert.equal(f.nodes.get('email-form').hidden,true);
 assert.equal(f.nodes.get('resend').disabled,true);
 assert.ok(!f.calls.some(([p])=>p==='/auth/send'));
 assert.equal(f.nodes.get('code-form').fields.code.value,'');
});

test('HE/EN sign-in offers Google, Apple and email with one submit per method',async()=>{
 for(const english of [true,false]){
  const html=await authPage({signout:false,returnTo:'/?lang='+ (english?'en':'he')+'#plan',english,isolatedStaging:true}).text();
  for(const label of english?['Continue with Google','Continue with Apple','Continue with Email']:['המשך עם Google','המשך עם Apple','המשך עם דוא"ל'])assert.ok(html.includes(label),label);
  assert.equal((html.match(/id="oauth-google"/g)||[]).length,1);assert.equal((html.match(/id="oauth-apple"/g)||[]).length,1);
  assert.equal((html.match(/id="email-form"/g)||[]).length,1);
 }
});

for(const mode of ['confirmed','rejected','unconfirmed','fallback','blocked'])test('other tabs receive only confirmed, anonymous sign-out: '+mode,async()=>{
 const signals=[];
 const globals={
  BroadcastChannel:class{
   constructor(key){if(mode==='fallback'||mode==='blocked')throw Error('disabled');this.key=key;}
   postMessage(value){signals.push([this.key,value]);}
   close(){signals.push('closed');}
  },
  localStorage:{
   setItem(key,value){if(mode==='blocked')throw Error('disabled');signals.push([key,value]);},
   removeItem(key){signals.push(['removed',key]);}
  }
 };
 const response=mode==='rejected'?{status:503}:{signedOut:mode!=='unconfirmed'};
 const f=await ui({globals,responses:{'/auth/status':{authenticated:true,linked:false,email:'new@example.test',registrationContext:'current'},'/auth/logout':response}});
 assert.deepEqual(signals,[]);
 await f.event('account-signout');
 const event=['dc-session-v1','signed-out'];
 assert.deepEqual(signals,mode==='confirmed'?[event,'closed']:mode==='fallback'?[event,['removed',event[0]]]:[]);
 assert.equal(f.redirects.length,['rejected','unconfirmed'].includes(mode)?0:1);
 assert.equal(f.calls.filter(([path])=>path==='/auth/logout').length,1);
});

for(const mode of ['verified','unlinked','rejected','unconfirmed','registration','link','status','blocked'])test('session replacement signal: '+mode,async()=>{
 const events=[];
 const globals={BroadcastChannel:class{
  constructor(key){if(mode==='blocked')throw Error('disabled');this.key=key;}
  postMessage(data){events.push([this.key,data]);}
  close(){}
 }};
 const verify=mode==='rejected'?{status:401}:{authenticated:mode!=='unconfirmed',linked:mode!=='unlinked'};
 const responses={'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':verify};
 if(mode==='status')responses['/auth/status']={authenticated:true,linked:true,email:'new@example.test'};
 if(mode==='registration'||mode==='link'){
  responses['/auth/status']={authenticated:true,linked:false,canRegister:true,email:'new@example.test',registrationContext:'current-session',linkingReady:true};
  responses['/auth/register']=responses['/auth/link']={linked:true};
  responses['/auth/link/inspect']={existingEmail:'old@example.test',signInEmail:'new@example.test'};
 }
 const f=await ui({globals,responses,incoming:mode==='link'?'fixture-proof':''});
 assert.deepEqual(events,[],'reading status or inspecting a link cannot reset another tab');
 if(mode==='registration'||mode==='link'){
  const form=mode==='link'?'link-form':'new-form';
  f.nodes.get(form).fields.confirmed.checked=true;
  await f.event(form,'submit');
 }else if(mode!=='status'){
  await f.event('email-form','submit');
  assert.deepEqual(events,[]);
  await f.event('code-form','submit');
 }
 const signal=['dc-session-v1','session-changed'];
 assert.deepEqual(events,['verified','unlinked','registration','link'].includes(mode)?[signal]:[]);
 assert.deepEqual(f.redirects,['verified','registration','link','status','blocked'].includes(mode)?['/#program']:[]);
});

for(const english of [false,true]){
 const language=english?'EN':'HE';
 const email='mobile@example.test';
 function expectRecheck(f){
  assert.deepEqual(f.redirects,[]);
  for(const id of ['account','code-form'])assert.equal(f.nodes.get(id).hidden,true,id);
  const retry=f.nodes.get('retry-signin');
  assert.equal(retry.hidden,false);
  assert.equal(retry.disabled,false);
 }
 test(language+' incomplete startup session waits for a confirmed status before navigating',async()=>{
  for(const status of [{},{authenticated:true,email},{authenticated:false,linked:true,email},
    {authenticated:true,linked:'false',email},{authenticated:true,linked:true,email:'  '}]){
   const responses={'/auth/status':status};
   const f=await ui({responses,isolatedStaging:true,english});
   expectRecheck(f);
   await f.event('retry-signin');
   expectRecheck(f);
   responses['/auth/status']={authenticated:true,linked:true,email};
   await f.event('retry-signin');
   assert.deepEqual(f.redirects,['/#program']);
   assert.ok(f.calls.every(([p])=>['/auth/providers','/auth/status'].includes(p)));
  }
 });
 test(language+' incomplete pending code waits for the address, challenge and resend deadline',async()=>{
  const ready={pending:true,email,challengeContext:'test-form',resendAt:Date.now()+60000};
  for(const pending of [{},{...ready,pending:'true'},{...ready,email:null},{...ready,email:' '},
    {...ready,challengeContext:' '},{...ready,resendAt:undefined},{...ready,resendAt:'soon'}]){
   const responses={'/auth/pending':pending};
   const f=await ui({responses,isolatedStaging:true,english});
   expectRecheck(f);
   responses['/auth/pending']=ready;
   await f.event('retry-signin');
   assert.equal(f.nodes.get('retry-signin').hidden,true);
   assert.equal(f.nodes.get('code-form').hidden,false);
   assert.equal(f.nodes.get('resend').disabled,true);
   assert.ok(f.calls.every(([p])=>['/auth/providers','/auth/status','/auth/pending'].includes(p)));
  }
 });
}
for(const stalled of ['/auth/status','/auth/pending'])test('stalled '+stalled+' unlocks sign-in and allows one manual recheck without sending email',async()=>{
 const timers=new Map();
 const globals={
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},
  clearTimeout(fn){timers.delete(fn);}
 };
 const responses={'/auth/providers':{google:true},'/auth/pending':{pending:true,challengeContext:'test-form',email:'mobile@example.test',resendAt:Date.now()+60000}};
 let signal;
 responses[stalled]=init=>{
  signal=init.signal;
  const wait=()=>new Promise((_,reject)=>signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
  // Exercise both an unanswered request and a stalled response body.
  return stalled==='/auth/status'?wait():{ok:true,json:wait};
 };
 const f=await ui({responses,globals,isolatedStaging:true});
 assert.equal(f.nodes.get('oauth-google').disabled,false);
 assert.equal(f.nodes.get('oauth-apple').disabled,true);
 assert.equal(timers.size,1);
 const [[expire,ms]]=timers;
 assert.ok(ms>0&&ms<=20000);
 expire();await flush();
 assert.equal(signal.aborted,true);
 assert.equal(timers.size,0);
 assert.equal(f.nodes.get('oauth-google').disabled,false);
 assert.equal(f.nodes.get('oauth-apple').disabled,true);
 assert.equal(f.nodes.get('retry-signin').hidden,false);
 assert.equal(f.calls.filter(([p])=>p===stalled).length,1);
 assert.deepEqual(f.redirects,[]);
 assert.equal(f.nodes.get('account').hidden,true);
 responses[stalled]=stalled==='/auth/status'?{status:401}:{pending:true,challengeContext:'test-form',email:'mobile@example.test',resendAt:Date.now()+60000};
 await Promise.all([f.event('retry-signin'),f.event('retry-signin')]);
 assert.equal(f.nodes.get('retry-signin').hidden,true);
 assert.equal(f.nodes.get('code-form').hidden,false);
 assert.equal(f.nodes.get('resend').disabled,true);
 assert.equal(timers.size,0);
 assert.equal(f.calls.filter(([p])=>p===stalled).length,2);
 assert.ok(f.calls.every(([p])=>['/auth/providers','/auth/status','/auth/pending'].includes(p)));
});

test('retrying an unavailable session check returns an existing linked session to the original destination',async()=>{
 const responses={'/auth/status':{status:503}};
 const f=await ui({responses,isolatedStaging:true});
 assert.equal(f.nodes.get('retry-signin').hidden,false);
 assert.deepEqual(f.redirects,[]);
 responses['/auth/status']={authenticated:true,linked:true,email:'new@example.test'};
 await f.event('retry-signin');
 assert.deepEqual(f.redirects,['/#program']);
 assert.ok(!f.calls.some(([path])=>path==='/auth/pending'));
});

for(const action of ['send','resend','verify'])test('interrupted '+action+' releases controls and checks state only on demand',async()=>{
 const timers=new Map(),events=[];
 const globals={
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},
  clearTimeout(fn){timers.delete(fn);},
  BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}
 };
 const responses={'/auth/providers':{google:true},'/auth/send':{sent:true,challengeContext:'test-form'}};
 if(action==='resend')responses['/auth/pending']={pending:true,challengeContext:'test-form',email:'new@example.test',resendAt:0};
 const f=await ui({responses,globals,isolatedStaging:true});
 const node=id=>f.nodes.get(id);
 if(action==='verify')await f.event('email-form','submit');
 const code=node('code-form').fields.code;
 code.value='123456';
 let signal;
 responses[action==='verify'?'/auth/verify':'/auth/send']=init=>{
  signal=init.signal;
  const wait=()=>new Promise((_,reject)=>signal?.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  return action==='send'?wait():{ok:true,json:wait};
 };
 const submit=()=>action==='resend'?f.event('resend'):f.event(action==='verify'?'code-form':'email-form','submit');
 await Promise.all([submit(),submit()]);
 assert.equal(node('oauth-google').disabled,true);
 assert.equal(timers.size,1);
 const [[expire,ms]]=timers;
 assert.ok(ms>0&&ms<=30000);
 expire();await flush();
 assert.equal(signal.aborted,true);
 assert.equal(timers.size,0);
 assert.equal(node('oauth-google').disabled,false);
 assert.equal(node('retry-signin').hidden,false);
 assert.equal(node('retry-signin').scrolled,true);
 assert.equal(node('code-form').hidden,true);
 assert.equal(node('email-form').hidden,true);
 assert.equal(code.value,'');
 assert.equal(f.calls.filter(([p])=>p==='/auth/status').length,1);
 assert.deepEqual(events,[]);
 assert.deepEqual(f.redirects,[]);
 if(action==='verify'){
  responses['/auth/status']={status:503};
  await f.event('retry-signin');
  assert.equal(node('retry-signin').hidden,false);
  assert.deepEqual(events,[]);
  responses['/auth/status']={authenticated:true,linked:true,email:'new@example.test'};
 }else responses['/auth/pending']={pending:true,challengeContext:'test-form',email:'new@example.test',resendAt:Date.now()+55000};
 await Promise.all([f.event('retry-signin'),f.event('retry-signin')]);
 assert.equal(node('retry-signin').hidden,true);
 assert.equal(timers.size,0);
 assert.equal(f.calls.filter(([p])=>p==='/auth/status').length,action==='verify'?3:1);
 if(action!=='verify')assert.deepEqual(f.calls.at(-1),['/auth/pending',{email:'new@example.test'}]);
 assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,1);
 assert.equal(f.calls.filter(([p])=>p==='/auth/verify').length,action==='verify'?1:0);
 assert.deepEqual(events,action==='verify'?['session-changed']:[]);
 assert.deepEqual(f.redirects,action==='verify'?['/#program']:[]);
 if(action!=='verify'){
  assert.equal(node('code-form').hidden,false);
  assert.equal(node('resend').disabled,true);
  assert.doesNotMatch(node('code-message').textContent,/הקוד נשלח/);
 }
});

test('missing send confirmation never resumes an unrelated challenge or silently retries',async()=>{
 for(const pending of [{pending:false},{pending:true,challengeContext:'test-form',email:'other@example.test',resendAt:0}]){
  const responses={'/auth/send':{sent:false}};
  const f=await ui({responses,isolatedStaging:true});
  await f.event('email-form','submit');
  assert.equal(f.nodes.get('retry-signin').hidden,false);
  responses['/auth/pending']=pending;
  await f.event('retry-signin');
  assert.equal(f.nodes.get('code-form').hidden,true);
  assert.equal(f.nodes.get('email-form').hidden,false);
  assert.equal(f.nodes.get('email-form').fields.email.value,'new@example.test');
  assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,1);
 }
});

test('rechecking after a lost verification response cannot accept another tab’s account',async()=>{
 const events=[];
 const globals={BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}};
 const responses={'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':()=>{throw Error('offline');}};
 const f=await ui({responses,globals,isolatedStaging:true});
 await f.event('email-form','submit');
 f.nodes.get('code-form').fields.code.value='123456';
 await f.event('code-form','submit');
 responses['/auth/status']={authenticated:true,linked:true,email:'other@example.test'};
 await f.event('retry-signin');
 assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
 assert.deepEqual(f.redirects,[]);
 assert.deepEqual(events,[]);
 assert.equal(f.nodes.get('account').hidden,true);
 assert.equal(f.nodes.get('return-signin').hidden,false);
 assert.equal(f.nodes.get('restart').hidden,true);
 assert.ok(!f.calls.some(([p])=>p==='/auth/logout'));
});

for(const stage of ['discovery','google','apple'])test('stalled social sign-in keeps email available without replay: '+stage,async()=>{
 const timers=new Map();
 const globals={
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},
  clearTimeout(fn){timers.delete(fn);}
 };
 const responses={'/auth/providers':{google:true,apple:true},'/auth/send':{sent:true,challengeContext:'test-form'}};
 const discovery=stage==='discovery',path=discovery?'/auth/providers':'/auth/oauth/start';
 let signal;
 responses[path]=init=>{
  signal=init.signal;
  const wait=()=>new Promise((_,reject)=>signal?.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  return stage==='google'?wait():{ok:true,json:wait};
 };
 if(stage==='apple')responses['/auth/pending']={pending:true,challengeContext:'test-form',email:'new@example.test',resendAt:Date.now()+60000};
 const f=await ui({globals,responses,isolatedStaging:true});
 const node=id=>f.nodes.get(id);
 if(!discovery){
  if(stage==='apple')node('code-form').fields.code.value='123456';
  await Promise.all([f.event('oauth-'+stage),f.event('oauth-'+stage)]);
  assert.equal(node('oauth-google').disabled,true);
 }
 assert.equal(timers.size,1);
 const [[expire,ms]]=timers;
 assert.ok(ms>0&&ms<=20000);
 expire();await flush();
 assert.equal(signal.aborted,true);
 assert.equal(timers.size,0);
 assert.equal(node('retry-providers').hidden,!discovery);
 assert.equal(node('oauth-google').disabled,discovery);
 assert.equal(node('oauth-apple').disabled,discovery);
 assert.match(node('oauth-status').textContent,/קוד/);
 assert.equal(f.calls.filter(([p])=>p===path).length,1);
 assert.ok(!f.calls.some(([p])=>p==='/auth/send'||p==='/auth/verify'));
 assert.deepEqual(f.redirects,[]);
 if(stage==='apple'){
  assert.equal(node('code-form').hidden,false);
  assert.equal(node('code-form').fields.code.value,'123456');
  assert.equal(node('resend').disabled,true);
  responses['/auth/verify']={authenticated:true,linked:true};
  await f.event('code-form','submit');
  assert.deepEqual(f.redirects,['/#program']);
 }else{
  await f.event('email-form','submit');
  assert.equal(node('code-form').hidden,false);
  assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,1);
 }
});

test('missing provider destination allows manual retry with the original route',async()=>{
 const responses={'/auth/providers':{google:true},'/auth/oauth/start':{}};
 const f=await ui({responses,isolatedStaging:true});
 await f.event('oauth-google');
 assert.deepEqual(f.redirects,[]);
 assert.equal(f.nodes.get('oauth-google').disabled,false);
 assert.equal(f.nodes.get('oauth-apple').disabled,true);
 const url='https://auth.example.test/auth/v1/authorize?provider=google';
 responses['/auth/oauth/start']={url};
 await f.event('oauth-google');
 assert.deepEqual(f.redirects,[url]);
 assert.deepEqual(f.calls.filter(([p])=>p==='/auth/oauth/start').map(([,b])=>b),Array(2).fill({provider:'google',returnTo:'/#program',english:false}));
});

test('social sign-in keeps email available if the provider destination is not HTTPS',async()=>{
 const responses={'/auth/providers':{apple:true},'/auth/oauth/start':{url:'http://auth.example.test/authorize'}};
 const f=await ui({responses,isolatedStaging:true});
 await f.event('oauth-apple');
 assert.deepEqual(f.redirects,[]);
 assert.equal(f.nodes.get('email-form').hidden,false);
 assert.equal(f.nodes.get('oauth-apple').disabled,false);
 assert.match(f.nodes.get('oauth-status').textContent,/קוד/);
});

for(const signout of [true,false])for(const english of [false,true])test('interrupted '+(signout?'sign-out':'account switch')+' waits for manual retry and confirmed logout '+(english?'EN':'HE'),async()=>{
 const timers=new Map(),events=[];
 const globals={
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},
  clearTimeout(fn){timers.delete(fn);},
  BroadcastChannel:class{postMessage(signal){events.push(signal);}close(){}}
 };
 let signal;
 const responses={'/auth/status':{authenticated:true,linked:false,email:'new@example.test',registrationContext:'current'},'/auth/logout':init=>{
  signal=init.signal;
  const wait=()=>new Promise((_,reject)=>signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
  return english?{ok:true,json:wait}:wait();
 }};
 const f=await ui({responses,globals,signout,english,isolatedStaging:true});
 const id=signout?'logout':'account-signout',button=f.nodes.get(id),message=f.nodes.get('message');
 const requests=()=>f.calls.filter(([path])=>path==='/auth/logout').length;
 await Promise.all([f.event(id),f.event(id)]);
 assert.equal(requests(),1);
 assert.equal(button.disabled,true);
 assert.equal(timers.size,1);
 const [[expire,ms]]=timers;
 assert.ok(ms>0&&ms<=20000);
 expire();await flush();
 assert.equal(signal.aborted,true);
 assert.equal(timers.size,0);
 assert.equal(button.disabled,false);
 assert.equal(message.scrolled,true);
 assert.match(message.textContent,english?/sign-out.*not confirmed/i:/לא התקבל אישור יציאה/);
 assert.equal(requests(),1);
 assert.deepEqual(events,[]);
 assert.deepEqual(f.redirects,[]);
 responses['/auth/logout']={signedOut:true};
 await Promise.all([f.event(id),f.event(id)]);
 assert.equal(requests(),2);
 assert.equal(timers.size,0);
 assert.deepEqual(events,['signed-out']);
 assert.deepEqual(f.redirects,[signout?'/#program':'/auth/signin?lang='+(english?'en':'he')+'&return_to=%2F%23program&fresh=1']);
});

for(const english of [false,true])test('stale registration clears consent without changing accounts '+(english?'EN':'HE'),async()=>{
 const events=[];
 const f=await ui({english,isolatedStaging:true,globals:{BroadcastChannel:class{postMessage(v){events.push(v);}close(){}}},responses:{
  '/auth/status':{authenticated:true,linked:false,canRegister:true,email:'first@example.test',registrationContext:'first-session'},
  '/auth/register':{status:412}
 }});
 const form=f.nodes.get('new-form');
 form.fields.confirmed.checked=true;
 await f.event('new-form','submit');
 assert.equal(f.calls.find(([p])=>p==='/auth/register')[1].registrationContext,'first-session');
 assert.equal(form.fields.confirmed.checked,false);
 assert.equal(f.nodes.get('account').hidden,true);
 assert.match(f.nodes.get('message').textContent,english?/session changed/i:/ההתחברות השתנתה/);
 form.fields.confirmed.checked=true;
 await f.event('new-form','submit');
 assert.equal(f.calls.filter(([p])=>p==='/auth/register').length,1);
 assert.ok(!f.calls.some(([p])=>p==='/auth/logout'));
 assert.deepEqual(f.redirects,[]);
 assert.deepEqual(events,[]);
});

test('email verification shows the verified address and a lost registration receipt requires rechecking',async()=>{
 const responses={'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':{authenticated:true,linked:false,canRegister:true,email:'verified@example.test',registrationContext:'verified-session'},'/auth/register':()=>{throw new Error('offline');}};
 const f=await ui({responses,isolatedStaging:true,english:true});
 await f.event('email-form','submit');
 await f.event('code-form','submit');
 assert.equal(f.nodes.get('registration-email').textContent,'verified@example.test');
 const form=f.nodes.get('new-form');
 form.fields.confirmed.checked=true;
 await f.event('new-form','submit');
 assert.deepEqual(f.calls.filter(([p])=>p==='/auth/register'),[['/auth/register',{confirmed:true,registrationContext:'verified-session'}]]);
 assert.equal(form.fields.confirmed.checked,false);
 assert.equal(f.nodes.get('account').hidden,true);
 assert.match(f.nodes.get('message').textContent,/not confirmed.*without submitting again/i);
 assert.deepEqual(f.redirects,[]);
});

for(const english of [false,true])test('stale mobile resend checks the active request without sending again '+(english?'EN':'HE'),async()=>{
 const email='new@example.test';
 const responses={'/auth/pending':{pending:true,email,resendAt:0,challengeContext:'initial'},'/auth/send':{status:412}};
 const f=await ui({english,isolatedStaging:true,responses});
 const form=f.nodes.get('code-form');
 form.fields.code.value='012345';
 await f.event('resend');
 assert.deepEqual(f.calls.at(-1),['/auth/send',{email,challengeContext:'initial'}]);
 assert.equal(form.hidden,true);
 assert.equal(form.fields.code.value,'');
 assert.equal(f.nodes.get('retry-signin').hidden,false);
 assert.match(f.nodes.get('message').textContent,english?/code request changed/i:/בקשת הקוד השתנתה/);
 responses['/auth/pending']={pending:true,email:'other@example.test',resendAt:Date.now()+60000,challengeContext:'replacement'};
 await f.event('retry-signin');
 assert.equal(form.hidden,true);
 assert.equal(f.nodes.get('email-form').hidden,false);
 assert.equal(f.nodes.get('email-form').fields.email.value,email);
 assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,1);
 assert.deepEqual(f.redirects,[]);
});

for(const english of [false,true])for(const resume of [false,true]){
 test('replaced mobile email challenge needs a manual check and fresh entry '+(english?'EN':'HE')+' resume='+resume,async()=>{
  const email='new@example.test',events=[];
  const responses={'/auth/send':{sent:true,challengeContext:'initial'},'/auth/verify':{status:412}};
  if(resume)responses['/auth/pending']={pending:true,email,resendAt:0,challengeContext:'initial'};
  const f=await ui({english,isolatedStaging:true,responses,globals:{BroadcastChannel:class{postMessage(v){events.push(v);}close(){}}}});
  if(!resume)await f.event('email-form','submit');
  const field=f.nodes.get('code-form').fields.code;
  field.value='012345';
  await f.event('code-form','submit');
  assert.equal(f.nodes.get('retry-signin').hidden,false);
  assert.equal(f.nodes.get('code-form').hidden,true);
  assert.equal(field.value,'');
  assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
  assert.match(f.nodes.get('message').textContent,english?/code request changed/i:/בקשת הקוד השתנתה/);
  assert.deepEqual(f.calls.filter(([p])=>p==='/auth/verify'),[['/auth/verify',{code:'012345',challengeContext:'initial'}]]);
  assert.equal(f.calls.filter(([p])=>p==='/auth/status').length,1);
  responses['/auth/pending']={pending:true,email,resendAt:Date.now()+60000,challengeContext:'replacement'};
  await f.event('retry-signin');
  assert.equal(f.nodes.get('code-form').hidden,false);
  assert.equal(field.value,'');
  assert.equal(f.nodes.get('resend').disabled,true);
  assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,resume?0:1);
  assert.deepEqual(events,[]);
  assert.deepEqual(f.redirects,[]);
  responses['/auth/verify']={authenticated:true,linked:true};
  field.value='654321';
  await f.event('code-form','submit');
  assert.deepEqual(f.calls.at(-1),['/auth/verify',{code:'654321',challengeContext:'replacement'}]);
  assert.deepEqual(f.redirects,['/#program']);
  assert.deepEqual(events,['session-changed']);
 });
}

for(const english of [false,true])for(const outcome of ['saved','pending','replaced','expired','unconfirmed']){
 test('lost registration receipt rechecks without automatic enrollment '+outcome+' '+(english?'EN':'HE'),async()=>{
  const events=[];
  const offer={authenticated:true,linked:false,canRegister:true,email:'test@example.test',registrationContext:'original'};
  const responses={'/auth/status':offer,'/auth/register':{status:502}};
  const f=await ui({responses,isolatedStaging:true,english,globals:{BroadcastChannel:class{postMessage(v){events.push(v);}close(){}}}});
  const node=id=>f.nodes.get(id),consent=node('new-form').fields.confirmed;
  consent.checked=true;
  await f.event('new-form','submit');
  assert.equal(node('retry-signin').hidden,false);
  assert.equal(node('account').hidden,true);
  assert.equal(node('registration-email').textContent,'');
  assert.equal(consent.checked,false);
  assert.equal(f.calls.filter(([p])=>p==='/auth/status').length,1);
  responses['/auth/status']={status:503};
  await f.event('retry-signin');
  assert.equal(node('retry-signin').hidden,false);
  assert.deepEqual(events,[]);
  responses['/auth/status']=outcome==='replaced'?{status:412}:outcome==='expired'?{status:401}:
   outcome==='unconfirmed'?{authenticated:true,linked:true}:outcome==='pending'?{...offer,registrationMatched:true}:
   {authenticated:true,linked:true,registrationMatched:true};
  await Promise.all([f.event('retry-signin'),f.event('retry-signin')]);
  assert.deepEqual(f.calls.filter(([p])=>p==='/auth/status').map(([,body])=>body),[{},...Array(2).fill({registrationContext:'original'})]);
  assert.deepEqual(f.redirects,outcome==='saved'?['/#program']:[]);
  assert.deepEqual(events,outcome==='saved'?['session-changed']:[]);
  assert.equal(node('account').hidden,outcome!=='pending');
  assert.equal(node('retry-signin').hidden,outcome!=='unconfirmed');
  assert.equal(node('email-form').hidden,outcome!=='expired');
  if(outcome==='pending'){
   assert.equal(node('registration-email').textContent,offer.email);
   assert.equal(consent.checked,false);
   await f.event('new-form','submit');
   consent.checked=true;
   responses['/auth/register']={linked:true};
   await f.event('new-form','submit');
   assert.deepEqual(f.redirects,['/#program']);
  }
  assert.equal(f.calls.filter(([p])=>p==='/auth/register').length,outcome==='pending'?2:1);
  assert.ok(!f.calls.some(([p])=>['/auth/logout','/auth/send','/auth/pending'].includes(p)));
 });
}

test('expired enrollment clears the old address and cannot submit the stale offer again',async()=>{
 const responses={'/auth/status':{authenticated:true,linked:false,canRegister:true,email:'expired@example.test',registrationContext:'expired'},'/auth/register':{status:401}};
 const f=await ui({responses,isolatedStaging:true});
 const consent=f.nodes.get('new-form').fields.confirmed;
 consent.checked=true;
 await f.event('new-form','submit');
 assert.equal(consent.checked,false);
 assert.equal(f.nodes.get('account').hidden,true);
 assert.equal(f.nodes.get('registration-email').textContent,'');
 assert.equal(f.nodes.get('return-signin').hidden,false);
 assert.equal(f.nodes.get('restart').hidden,true);
 consent.checked=true;
 await f.event('new-form','submit');
 assert.equal(f.calls.filter(([p])=>p==='/auth/register').length,1);
 assert.ok(!f.calls.some(([p])=>p==='/auth/logout'));
});

test('a stalled registration status body can be rechecked without a duplicate save',async()=>{
 const timers=new Map();
 const globals={setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);}};
 const responses={'/auth/status':{authenticated:true,linked:false,canRegister:true,email:'retry@example.test',registrationContext:'original'},'/auth/register':{linked:false}};
 const f=await ui({responses,isolatedStaging:true,globals});
 f.nodes.get('new-form').fields.confirmed.checked=true;
 await f.event('new-form','submit');
 responses['/auth/status']=({signal})=>({ok:true,json:()=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))});
 await f.event('retry-signin');
 assert.equal(timers.size,1);
 const [[expire,ms]]=timers;
 assert.ok(ms>0&&ms<=20000);
 expire();await flush();
 assert.equal(f.nodes.get('retry-signin').hidden,false);
 assert.equal(f.nodes.get('retry-signin').disabled,false);
 assert.deepEqual(f.redirects,[]);
 responses['/auth/status']={authenticated:true,registrationMatched:true,linked:true};
 await f.event('retry-signin');
 assert.deepEqual(f.redirects,['/#program']);
 assert.equal(f.calls.filter(([p])=>p==='/auth/register').length,1);
});

for(const english of [false,true])for(const action of ['send','resend','verify']){
 test('HTTP failure during '+action+' checks state on demand without replay '+(english?'EN':'HE'),async()=>{
  const events=[];
  const globals={BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}};
  const email='new@example.test',verify=action==='verify';
  const responses={'/auth/send':{sent:true,challengeContext:'initial'}};
  if(action==='resend')responses['/auth/pending']={pending:true,challengeContext:'initial',email,resendAt:0};
  const f=await ui({responses,globals,english,isolatedStaging:true});
  if(verify)await f.event('email-form','submit');
  const field=f.nodes.get('code-form').fields.code;
  field.value='123456';
  responses[verify?'/auth/verify':'/auth/send']={status:verify?502:action==='send'?504:503};
  if(action==='resend')await f.event('resend');
  else await f.event(verify?'code-form':'email-form','submit');
  const retry=f.nodes.get('retry-signin');
  assert.equal(retry.hidden,false);
  assert.match(f.nodes.get('message').textContent,english?/No confirmation received/:/לא התקבל אישור/);
  assert.equal(field.value,'');
  assert.equal(f.nodes.get('code-form').hidden,true);
  assert.equal(f.nodes.get('email-form').hidden,true);
  assert.deepEqual(events,[]);
  assert.equal(f.calls.filter(([p])=>p==='/auth/status').length,1);
  if(verify)responses['/auth/status']={authenticated:true,email,linked:true};
  else responses['/auth/pending']={pending:true,email,challengeContext:'current',resendAt:Date.now()+55000};
  await f.event('retry-signin');
  assert.equal(retry.hidden,true);
  assert.deepEqual(f.redirects,verify?['/#program']:[]);
  assert.deepEqual(events,verify?['session-changed']:[]);
  assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,1);
  assert.equal(f.calls.filter(([p])=>p==='/auth/verify').length,verify?1:0);
  if(!verify){
   assert.equal(f.nodes.get('code-form').hidden,false);
   assert.equal(f.nodes.get('resend').disabled,true);
  }
 });
}

test('incomplete status after verification cannot signal success or invite another send',async()=>{
 const events=[],email='new@example.test';
 const responses={'/auth/send':{sent:true,challengeContext:'initial'},'/auth/verify':()=>{throw Error('offline');}};
 const f=await ui({responses,isolatedStaging:true,globals:{BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}}});
 await f.event('email-form','submit');
 f.nodes.get('code-form').fields.code.value='123456';
 await f.event('code-form','submit');
 for(const status of [{authenticated:true,email},{authenticated:true,email,linked:'false'},{status:401}]){
  responses['/auth/status']=status;
  responses['/auth/pending']={pending:true,email};
  await f.event('retry-signin');
  assert.deepEqual(events,[]);
  assert.deepEqual(f.redirects,[]);
  assert.equal(f.nodes.get('account').hidden,true);
  assert.equal(f.nodes.get('email-form').hidden,true);
  assert.equal(f.nodes.get('retry-signin').hidden,false);
 }
 responses['/auth/pending']={pending:false};
 await f.event('retry-signin');
 assert.equal(f.nodes.get('email-form').hidden,false);
 assert.equal(f.calls.filter(([p])=>p==='/auth/send'||p==='/auth/verify').length,2);
});

test('rate limiting stays distinct from a missing email verification receipt',async()=>{
 const responses={'/auth/send':{status:429},'/auth/verify':{status:429}};
 const f=await ui({responses,isolatedStaging:true,english:true});
 await f.event('email-form','submit');
 assert.match(f.nodes.get('message').textContent,/Too many attempts/);
 assert.equal(f.nodes.get('retry-signin').hidden,true);
 responses['/auth/send']={sent:true,challengeContext:'initial'};
 await f.event('email-form','submit');
 await f.event('code-form','submit');
 assert.match(f.nodes.get('code-message').textContent,/Too many attempts/);
 assert.equal(f.nodes.get('retry-signin').hidden,true);
 assert.equal(f.calls.filter(([p])=>p==='/auth/status').length,1);
});

test('partial verification receipt cannot redirect or signal a session change',async()=>{
 const events=[];
 const responses={'/auth/send':{sent:true,challengeContext:'initial'},'/auth/verify':{authenticated:true,linked:'false'}};
 const f=await ui({responses,isolatedStaging:true,globals:{BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}}});
 await f.event('email-form','submit');
 await f.event('code-form','submit');
 assert.equal(f.nodes.get('retry-signin').hidden,false);
 assert.deepEqual(f.redirects,[]);
 assert.deepEqual(events,[]);
});

for(const english of [false,true])for(const interrupted of [false,true]){
 test('registration session change offers a clean sign-in without affecting another tab '+(english?'EN':'HE')+' '+(interrupted?'after timeout':'on submit'),async()=>{
  const responses={
   '/auth/status':{authenticated:true,linked:false,canRegister:true,email:'first@example.test',registrationContext:'first-session'},
   '/auth/register':{status:interrupted?502:412}
  };
  const events=[];
  const f=await ui({english,isolatedStaging:true,responses,globals:{BroadcastChannel:class{postMessage(v){events.push(v);}close(){}}}});
  const node=id=>f.nodes.get(id),consent=node('new-form').fields.confirmed;
  consent.checked=true;
  await f.event('new-form','submit');
  if(interrupted){
   assert.equal(node('return-signin')?.hidden,true);
   responses['/auth/status']={status:412};
   await f.event('retry-signin');
  }
  assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
  assert.equal(node('return-signin')?.hidden,false);
  assert.equal(node('return-signin').scrolled,true);
  assert.equal(node('account').hidden,true);
  assert.equal(node('registration-email').textContent,'');
  assert.equal(consent.checked,false);
  const count=f.calls.length;
  await f.event('return-signin');
  assert.equal(node('return-signin').hidden,true);
  assert.equal(node('retry-signin').hidden,true);
  assert.equal(node('email-form').hidden,false);
  assert.equal(node('email-form').fields.email.value,'');
  assert.equal(node('social-signin').hidden,false);
  assert.equal(node('code-form').hidden,true);
  assert.equal(node('code-form').fields.code.value,'');
  assert.equal(f.calls.length,count);
  assert.deepEqual(f.redirects,[]);
  assert.deepEqual(events,[]);
  assert.ok(!f.calls.some(([path])=>['/auth/logout','/auth/send','/auth/pending'].includes(path)));
  node('email-form').fields.email.value='first@example.test';
  responses['/auth/send']={sent:true,challengeContext:'new-challenge'};
  await f.event('email-form','submit');
  assert.deepEqual(f.calls.at(-1),['/auth/send',{email:'first@example.test'}]);
  assert.equal(node('code-form').hidden,false);
 });
}
for(const english of [false,true])for(const linked of [true,false]){
 test('reloading sign-in recovery ignores the replacement session until fresh verification '+(english?'EN':'HE')+' linked='+linked,async()=>{
  const search='?lang='+(english?'en':'he')+'&return_to=%2F%23program';
  const responses={
   '/auth/status':{authenticated:true,linked,canRegister:true,email:'other@example.test',registrationContext:'other-session'},
   '/auth/send':{sent:true,challengeContext:'own-challenge'},
   '/auth/verify':{authenticated:true,linked,canRegister:true,email:'own@example.test',registrationContext:'own-session'}
  };
  const f=await ui({english,isolatedStaging:true,search:search+'&fresh=1',responses});
  const node=id=>f.nodes.get(id);
  assert.deepEqual(f.calls.map(([path])=>path),['/auth/providers']);
  assert.deepEqual(f.redirects,[]);
  assert.equal(node('account').hidden,true);
  assert.equal(node('registration-email').textContent,'');
  assert.equal(node('email-form').hidden,false);
  assert.equal(node('email-form').fields.email.value,'');
  node('email-form').fields.email.value='own@example.test';
  await f.event('email-form','submit');
  assert.equal(f.location.search,search+'&fresh=1');
  node('code-form').fields.code.value='654321';
  await f.event('code-form','submit');
  assert.equal(f.location.search,linked?search:search+'&panel=1');
  assert.deepEqual(f.redirects,linked?['/#program']:[]);
  assert.equal(node('registration-email').textContent,linked?'':'own@example.test');
 });
}

for(const english of [false,true])for(const interrupted of [false,true]){
 test('switching email from an outdated account panel preserves the other session '+(english?'EN':'HE')+' interrupted='+interrupted,async()=>{
  const events=[];
  const responses={
   '/auth/status':{authenticated:true,linked:false,canRegister:true,email:'first@example.test',registrationContext:'original'},
   '/auth/logout':{status:interrupted?503:412}
  };
  const f=await ui({english,isolatedStaging:true,responses,globals:{BroadcastChannel:class{postMessage(v){events.push(v);}close(){}}}});
  const node=id=>f.nodes.get(id),consent=node('new-form').fields.confirmed;
  consent.checked=true;
  await f.event('account-signout');
  if(interrupted){
   assert.equal(node('account').hidden,false);
   responses['/auth/logout']={status:412};
   await f.event('account-signout');
  }
  assert.deepEqual(f.calls.filter(([p])=>p==='/auth/logout'),Array(interrupted?2:1).fill(['/auth/logout',{registrationContext:'original'}]));
  assert.equal(node('account').hidden,true);
  assert.equal(node('registration-email').textContent,'');
  assert.equal(consent.checked,false);
  assert.equal(node('return-signin').hidden,false);
  assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
  const count=f.calls.length;
  await f.event('return-signin');
  assert.equal(node('email-form').hidden,false);
  assert.equal(node('email-form').fields.email.value,'');
  assert.equal(f.calls.length,count);
  assert.deepEqual(f.redirects,[]);
  assert.deepEqual(events,[]);
 });
}

test('missing account panel context cannot trigger an unscoped logout',async()=>{
 const f=await ui({responses:{'/auth/status':{authenticated:true,linked:false,email:'pending@example.test'}}});
 await f.event('account-signout');
 assert.equal(f.nodes.get('return-signin').hidden,false);
 assert.equal(f.nodes.get('account').hidden,true);
 assert.ok(!f.calls.some(([path])=>path==='/auth/logout'));
});

for(const english of [false,true])for(const outcome of ['verify','replaced','expired','retry','switch','blocked']){
 test('return from mail after switching accounts '+outcome+' '+(english?'EN':'HE'),async()=>{
  const data=new Map(),resumeId='a'.repeat(64),email='again@example.test';
  const sessionStorage={
   setItem(k,v){if(outcome==='blocked')throw Error('disabled');data.set(k,v);},
   getItem(k){if(outcome==='blocked')throw Error('disabled');return data.get(k)??null;},
   removeItem(k){data.delete(k);}
  };
  const pending={pending:true,resumeId,challengeContext:'own-form',email,resendAt:Date.now()+45000};
  const responses={
   '/auth/status':{authenticated:true,linked:true,email:'other@example.test'},
   '/auth/send':{sent:true,resumeId,challengeContext:'own-form'},
   '/auth/pending':pending,
   '/auth/verify':{authenticated:true,linked:true}
  };
  const open=()=>ui({english,isolatedStaging:true,search:'?fresh=1',responses,globals:{sessionStorage}});
  const f=await open();
  f.nodes.get('email-form').fields.email.value=email;
  await f.event('email-form','submit');
  assert.equal(f.nodes.get('code-form').hidden,false);
  assert.deepEqual([...data.values()],outcome==='blocked'?[]:[resumeId]);
  assert.equal(f.location.search,'?fresh=1');
  if(outcome==='switch')await f.event('switch-email');
  if(outcome==='expired')responses['/auth/pending']={pending:false};
  if(outcome==='replaced')responses['/auth/pending']={...pending,resumeId:'b'.repeat(64),email:'other@example.test'};
  if(outcome==='retry')responses['/auth/pending']={status:503};
  const restored=await open(),node=id=>restored.nodes.get(id);
  if(outcome==='retry'){
   assert.equal(node('retry-signin').hidden,false);
   responses['/auth/pending']=pending;
   await restored.event('retry-signin');
  }
  const reads=['blocked','switch'].includes(outcome)?0:outcome==='retry'?2:1;
  assert.deepEqual(restored.calls.filter(([p])=>p!=='/auth/providers'),Array(reads).fill(['/auth/pending',{resumeId}]));
  assert.deepEqual(restored.redirects,[]);
  if(outcome==='verify'||outcome==='retry'){
   assert.equal(node('code-form').hidden,false);
   assert.equal(node('code-form').fields.code.value,'');
   assert.equal(node('resend').disabled,true);
   node('code-form').fields.code.value='654321';
   await restored.event('code-form','submit');
   assert.deepEqual(restored.calls.at(-1),['/auth/verify',{code:'654321',challengeContext:'own-form'}]);
   assert.deepEqual(restored.redirects,['/#program']);
  }else{
   assert.equal(node('email-form').hidden,false);
   assert.equal(node('email-form').fields.email.value,'');
   assert.equal(node('code-form').hidden,true);
  }
  assert.equal(data.size,0);
 });
}

for(const english of [false,true])for(const outcome of ['same','changed','linked','unlinked','partial','blocked']){
 test('ordinary code request remains tab-specific on reload '+outcome+' '+(english?'EN':'HE'),async()=>{
  const data=new Map(),resumeId='c'.repeat(64),email='original@example.test';
  const sessionStorage={
   setItem(k,v){if(outcome==='blocked')throw Error('disabled');data.set(k,v);},
   getItem(k){return data.get(k)??null;},removeItem(k){data.delete(k);}
  };
  const responses={'/auth/send':{sent:true,resumeId,challengeContext:'original-form'}};
  const open=search=>ui({english,search,responses,globals:{sessionStorage},isolatedStaging:true});
  const first=await open('?return_to=%2F%23program');
  first.nodes.get('email-form').fields.email.value=email;
  await first.event('email-form','submit');
  assert.equal(first.nodes.get('code-form').hidden,false);
  const pending={pending:true,resumeId,challengeContext:'original-form',email,resendAt:Date.now()+50000};
  if(['linked','unlinked'].includes(outcome)){
   responses['/auth/status']={authenticated:true,linked:outcome==='linked',email:'other@example.test'};
  }
  responses['/auth/pending']=init=>({ok:true,json:async()=>{
   if(outcome==='partial')return {pending:true};
   if(outcome==='same')return pending;
   if(JSON.parse(init.body).resumeId===resumeId)return {pending:false};
   return {...pending,resumeId:'d'.repeat(64),email:'other@example.test',challengeContext:'other-form'};
  }});
  const restored=await open(first.location.search);
  assert.deepEqual(restored.redirects,[]);
  assert.equal(restored.nodes.get('account').hidden,true);
  assert.equal(first.location.search,'?return_to=%2F%23program&fresh=1');
  assert.deepEqual(restored.calls.filter(([p])=>p!=='/auth/providers'),outcome==='blocked'?[]:[['/auth/pending',{resumeId}]]);
  if(outcome==='partial'){
   assert.equal(restored.nodes.get('retry-signin').hidden,false);
   assert.deepEqual([...data.values()],[resumeId]);
   responses['/auth/pending']=pending;
   await restored.event('retry-signin');
   assert.deepEqual(restored.calls.at(-1),['/auth/pending',{resumeId}]);
  }
  const own=['same','partial'].includes(outcome);
  assert.equal(restored.nodes.get('code-form').hidden,!own);
  assert.equal(restored.nodes.get('email-form').hidden,own);
  assert.deepEqual([...data.values()],own?[resumeId]:[]);
  if(own){
   assert.equal(restored.nodes.get('resend').disabled,true);
   responses['/auth/verify']={authenticated:true,linked:true};
   restored.nodes.get('code-form').fields.code.value='012345';
   await restored.event('code-form','submit');
   assert.deepEqual(restored.calls.at(-1),['/auth/verify',{code:'012345',challengeContext:'original-form'}]);
   assert.deepEqual(restored.redirects,['/#program']);
   assert.equal(data.size,0);
   assert.equal(restored.location.search,'?return_to=%2F%23program');
  }
 });
}

for(const english of [false,true])for(const scenario of ['other','same','retry','missing','replaced','resend']){
 test('lost send receipt with a live session '+scenario+' '+(english?'EN':'HE'),async()=>{
  const email='again@example.test',other='other@example.test',resumeId='e'.repeat(64);
  const resend=scenario==='resend',previous='a'.repeat(64);
  const data=new Map(resend?[['dc-email-resume-v1',previous]]:[]);
  const sessionStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const pending={pending:true,email,resumeId,challengeContext:'current',resendAt:Date.now()+55000};
  const responses={
   '/auth/status':{authenticated:true,linked:scenario!=='other',email:scenario==='same'?email:other},
   '/auth/send':{status:504},
   '/auth/pending':{...pending,resumeId:previous,challengeContext:'old',resendAt:0},
   '/auth/verify':{authenticated:true,linked:true}
  };
  const f=await ui({english,isolatedStaging:true,search:'?fresh=1',responses,globals:{sessionStorage}});
  const node=id=>f.nodes.get(id),field=node('code-form').fields.code;
  const start=f.calls.length;
  if(resend){
   field.value='123';
   await f.event('resend');
  }else{
   node('email-form').fields.email.value=email.toUpperCase();
   await f.event('email-form','submit');
  }
  assert.equal(node('retry-signin').hidden,false);
  assert.equal(field.value,'');
  if(scenario==='retry'){
   responses['/auth/pending']={status:503};
   await f.event('retry-signin');
   assert.equal(node('retry-signin').hidden,false);
  }
  responses['/auth/pending']=scenario==='missing'?{pending:false}:scenario==='replaced'?{...pending,email:other}:pending;
  await f.event('retry-signin');
  assert.deepEqual(f.redirects,[]);
  assert.equal(node('account').hidden,true);
  assert.equal(f.calls[start][0],'/auth/send');
  assert.deepEqual(f.calls.slice(start+1),Array(scenario==='retry'?2:1).fill(['/auth/pending',{email}]));
  if(['missing','replaced'].includes(scenario)){
   assert.equal(node('email-form').hidden,false);
   assert.equal(node('email-form').fields.email.value,email.toUpperCase());
   assert.equal(node('code-form').hidden,true);
   assert.equal(data.size,0);
   return;
  }
  assert.deepEqual([...data.values()],[resumeId]);
  assert.equal(node('code-form').hidden,false);
  assert.equal(field.value,'');
  assert.equal(node('resend').disabled,true);
  field.value='654321';
  await f.event('code-form','submit');
  assert.deepEqual(f.calls.at(-1),['/auth/verify',{code:'654321',challengeContext:'current'}]);
  assert.deepEqual(f.redirects,['/#program']);
 });
}

for(const english of [false,true])for(const issue of ['cancelled','failed'])for(const state of ['linked','unlinked','unrelated','own']){
 test('OAuth '+issue+' with '+state+' browser state '+(english?'EN':'HE'),async()=>{
  const resumeId='a'.repeat(64),data=new Map(state==='own'?[['dc-email-resume-v1',resumeId]]:[]);
  const sessionStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const responses={
   '/auth/status':state==='unrelated'?{status:401}:{authenticated:true,linked:state==='linked',email:'other@example.test',canRegister:true,registrationContext:'other'},
   '/auth/pending':{pending:true,challengeContext:'current',email:'code@example.test',resumeId,resendAt:Date.now()+55000},
   '/auth/providers':{google:true,apple:true},
   '/auth/send':{sent:true,resumeId,challengeContext:'new'}
  };
  const search='?lang='+(english?'en':'he')+'&return_to=%2F%23program&oauth_error='+issue;
  const f=await ui({english,isolatedStaging:true,search,responses,globals:{sessionStorage}});
  const node=id=>f.nodes.get(id),own=state==='own';
  assert.deepEqual(f.redirects,[]);
  assert.equal(node('account').hidden,true);
  assert.equal(node('registration-email').textContent,'');
  assert.deepEqual(f.calls.filter(([p])=>p!=='/auth/providers'),own?[['/auth/pending',{resumeId}]]:[]);
  const params=new URLSearchParams(f.location.search);
  assert.equal(params.get('fresh'),'1');
  assert.equal(params.get('return_to'),'/#program');
  assert.equal(params.has('oauth_error'),false);
  assert.equal(node('oauth-google').disabled,false);
  assert.equal(node('oauth-apple').disabled,false);
  const expected=issue==='cancelled'?(english?/Sign-in was canceled/:/הכניסה בוטלה/):(english?/Social sign-in could not be completed/:/הכניסה דרך הספק לא הושלמה/);
  assert.match(node(own?'code-message':'message').textContent,expected);
  assert.equal(node('code-form').hidden,!own);
  assert.equal(node('email-form').hidden,own);
  if(own){
   assert.equal(node('resend').disabled,true);
   assert.equal(node('code-form').fields.code.value,'');
  }else{
   node('email-form').fields.email.value='fallback@example.test';
   await f.event('email-form','submit');
   assert.deepEqual(f.calls.at(-1),['/auth/send',{email:'fallback@example.test'}]);
   assert.equal(node('code-form').hidden,false);
  }
 });
}

for(const english of [false,true])for(const scenario of ['other','same','retry','partial','mismatch','committed','expired','switched']){
 test('interrupted verification checks its own pending code first '+scenario+' '+(english?'EN':'HE'),async()=>{
  const events=[],email='new@example.test',resumeId='f'.repeat(64),other='other@example.test';
  const globals={BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}};
  const responses={'/auth/send':{sent:true,resumeId,challengeContext:'own'},'/auth/verify':{status:502}};
  const f=await ui({english,isolatedStaging:true,globals,responses});
  const node=id=>f.nodes.get(id),field=node('code-form').fields.code;
  await f.event('email-form','submit');
  field.value='012345';
  await f.event('code-form','submit');
  assert.equal(field.value,'');
  const start=f.calls.length;
  const pending={pending:true,resumeId,email,challengeContext:'own',resendAt:Date.now()+50000};
  const check=['/auth/pending',{resumeId,email}];
  responses['/auth/status']=scenario==='expired'?{status:401}:
   {authenticated:true,linked:true,email:['same','committed'].includes(scenario)?email:other};
  if(['retry','partial','mismatch'].includes(scenario)){
   responses['/auth/pending']=scenario==='retry'?{status:503}:scenario==='partial'?{pending:true}:{...pending,resumeId:'a'.repeat(64)};
   await f.event('retry-signin');
   assert.deepEqual(f.calls.slice(start),[check]);
   assert.equal(node('retry-signin').hidden,false);
   assert.equal(node('code-form').hidden,true);
  }
  const gone=['committed','expired','switched'].includes(scenario);
  responses['/auth/pending']=gone?{pending:false}:pending;
  const from=f.calls.length;
  await f.event('retry-signin');
  assert.deepEqual(f.calls.slice(from),gone?[check,['/auth/status',{}]]:[check]);
  assert.deepEqual(f.redirects,scenario==='committed'?['/#program']:[]);
  assert.deepEqual(events,scenario==='committed'?['session-changed']:[]);
  assert.equal(node('account').hidden,true);
  assert.equal(node('code-form').hidden,gone);
  assert.equal(node('return-signin').hidden,scenario!=='switched');
  if(scenario==='expired')assert.equal(node('email-form').hidden,false);
  if(gone)return;
  assert.equal(field.value,'');
  assert.equal(node('resend').disabled,true);
  responses['/auth/verify']={authenticated:true,linked:true};
  field.value='654321';
  await f.event('code-form','submit');
  assert.deepEqual(f.calls.at(-1),['/auth/verify',{code:'654321',challengeContext:'own'}]);
  assert.deepEqual(events,['session-changed']);
  assert.deepEqual(f.redirects,['/#program']);
 });
}

for(const english of [false,true])for(const scenario of ['same','changed','expired','linked','missing','blocked','partial','retry']){
 test('account panel reload '+scenario+' '+(english?'EN':'HE'),async()=>{
  const accountViewId='a'.repeat(64),data=new Map(),events=[];
  const globals={sessionStorage:{
   getItem:key=>data.get(key),setItem(key,value){if(scenario==='blocked')throw Error('disabled');data.set(key,value);},
   removeItem:key=>data.delete(key)
  },BroadcastChannel:class{postMessage(value){events.push(value);}close(){}}};
  const offer={authenticated:true,linked:false,email:'panel@example.test',canRegister:true,registrationContext:'registration-only',accountViewId};
  const responses={'/auth/status':offer};
  const first=await ui({english,globals,responses,search:'?return_to=%2F%23program'});
  assert.equal(first.nodes.get('registration-email').textContent,offer.email);
  const search=first.location.search;
  assert.equal(search,'?return_to=%2F%23program&panel=1');
  assert.deepEqual([...data.values()],scenario==='blocked'?[]:[accountViewId]);
  if(scenario==='missing')data.clear();
  if(scenario==='changed')responses['/auth/status']={status:412};
  if(scenario==='expired')responses['/auth/status']={status:401};
  if(scenario==='linked')responses['/auth/status']={...offer,linked:true};
  if(scenario==='partial')responses['/auth/status']={...offer,accountViewId:undefined};
  if(scenario==='retry')responses['/auth/status']={status:503};
  globals.performance={now:()=>1000,getEntriesByType:()=>[{type:'reload'}]};
  const next=await ui({english:!english,globals,responses,search});
  const node=id=>next.nodes.get(id),check=['/auth/status',{accountViewId}];
  assert.deepEqual(next.calls.filter(([p])=>p!=='/auth/providers'),['blocked','missing'].includes(scenario)?[]:[check]);
  if(['partial','retry'].includes(scenario)){
   assert.equal(node('retry-signin').hidden,false);
   assert.equal(node('registration-email').textContent,'');
   assert.equal(new URL(node('signin-language').href).searchParams.get('panel'),'1');
   responses['/auth/status']=offer;
   await next.event('retry-signin');
   assert.deepEqual(next.calls.at(-1),check);
  }
  assert.deepEqual(events,[]);
  assert.deepEqual(next.redirects,scenario==='linked'?['/#program']:[]);
  if(['changed','expired','blocked','missing'].includes(scenario)){
   assert.equal(node('account').hidden,true);
   assert.equal(node('registration-email').textContent,'');
   assert.equal(node('return-signin').hidden,false);
   await next.event('return-signin');
   assert.equal(node('email-form').fields.email.value,'');
   assert.equal(next.location.search,'?return_to=%2F%23program&fresh=1');
   assert.equal(data.size,0);
  }else if(scenario!=='linked'){
   assert.equal(node('new-form').fields.confirmed.checked,false);
   assert.equal(node('registration-email').textContent,offer.email);
  }
 });
}

for(const english of [false,true])for(const action of ['verify','resend'])for(const state of ['linked','unlinked','other','retry']){
 test('rejected '+action+' checks only the requested email with a '+state+' session '+(english?'EN':'HE'),async()=>{
  const email='first@example.test',events=[];
  const responses={'/auth/pending':{pending:true,email,resendAt:0,challengeContext:'initial',resumeId:'a'.repeat(64)},
   '/auth/verify':{status:412},'/auth/send':{status:412}};
  const f=await ui({english,isolatedStaging:true,responses,globals:{BroadcastChannel:class{postMessage(v){events.push(v);}close(){}}}});
  const node=id=>f.nodes.get(id);
  node('code-form').fields.code.value='123456';
  if(action==='verify')await f.event('code-form','submit');
  else await f.event('resend');
  assert.equal(node('retry-signin').hidden,false);
  // A different tab completed sign-in before the user checked the rejected request.
  responses['/auth/status']={authenticated:true,linked:state!=='unlinked',canRegister:true,
   email:state==='other'?'second@example.test':email,registrationContext:'other-session'};
  responses['/auth/pending']=state==='retry'?{status:503}:{pending:false};
  const start=f.calls.length;
  await f.event('retry-signin');
  if(state==='retry'){
   assert.equal(node('retry-signin').hidden,false);
   responses['/auth/pending']={pending:false};
   await f.event('retry-signin');
  }
  assert.deepEqual(f.calls.slice(start),Array(state==='retry'?2:1).fill(['/auth/pending',{email}]));
  assert.deepEqual(f.redirects,[]);
  assert.deepEqual(events,[]);
  assert.equal(node('account').hidden,true);
  assert.equal(node('registration-email').textContent,'');
  assert.equal(node('code-form').fields.code.value,'');
  assert.equal(node('email-form').hidden,false);
  assert.equal(node('email-form').fields.email.value,email);
  assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
 });
}

for(const english of [false,true]){
 test('restart after a rejected email request leaves other tabs signed in '+(english?'EN':'HE'),async()=>{
  const f=await ui({english,isolatedStaging:true,responses:{'/auth/send':{status:401},'/auth/logout':{signedOut:true}}});
  await f.event('email-form','submit');
  assert.equal(f.nodes.get('restart').hidden,false);
  const count=f.calls.length;
  await f.event('restart');
  assert.deepEqual(f.calls.slice(count),[]);
  assert.deepEqual(f.redirects,[]);
  assert.equal(f.nodes.get('restart').hidden,true);
  assert.equal(f.nodes.get('email-form').fields.email.value,'');
  assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
 });
 for(const state of ['replaced','missing','current','retry']){
  test('restart after failed account connection '+state+' '+(english?'EN':'HE'),async()=>{
   const responses={
    '/auth/status':{authenticated:true,linked:false,canRegister:true,email:'new@example.test',
     registrationContext:state==='missing'?undefined:'original',linkingReady:true},
    '/auth/link/inspect':{existingEmail:'old@example.test',signInEmail:'new@example.test'},
    '/auth/link':{status:409},
    '/auth/logout':state==='current'?{signedOut:true}:{status:state==='retry'?503:412}
   };
   const f=await ui({english,incoming:'test-proof',responses});
   const node=id=>f.nodes.get(id),consent=node('link-form').fields.confirmed;
   consent.checked=true;
   await f.event('link-form','submit');
   assert.equal(node('restart').hidden,false);
   await f.event('restart');
   if(state==='retry'){
    assert.equal(node('restart').hidden,false);
    assert.deepEqual(f.redirects,[]);
    responses['/auth/logout']={status:412};
    await f.event('restart');
   }
   assert.deepEqual(f.calls.filter(([p])=>p==='/auth/logout'),
    Array(state==='missing'?0:state==='retry'?2:1).fill(['/auth/logout',{registrationContext:'original'}]));
   if(state==='current'){
    assert.deepEqual(f.redirects,['/auth/signin?lang='+(english?'en':'he')+'&return_to=%2F%23program&fresh=1']);
    return;
   }
   assert.deepEqual(f.redirects,[]);
   assert.equal(node('review').hidden,true);
   assert.equal(node('account').hidden,true);
   for(const id of ['existing-email','destination-email','registration-email'])assert.equal(node(id).textContent,'');
   assert.equal(consent.checked,false);
   assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
   assert.equal(new URLSearchParams(f.location.search).has('panel'),false);
   const count=f.calls.length;
   consent.checked=true;
   await f.event('link-form','submit');
   assert.equal(f.calls.length,count);
  });
 }
}

for(const english of [false,true])for(const state of ['current','replaced','expired','missing','unavailable']){
 test('start existing-account connection with '+state+' account panel '+(english?'EN':'HE'),async()=>{
  const context=state==='missing'?undefined:'original';
  const responses={
   '/auth/status':{authenticated:true,linked:false,canRegister:true,email:'first@example.test',registrationContext:context,linkingReady:true},
   '/auth/link/start':state==='current'?{handoffUrl:'https://old.example.test/connect#request=synthetic'}:
    {status:state==='expired'?401:state==='unavailable'?503:412}
  };
  const f=await ui({english,responses}),node=id=>f.nodes.get(id);
  const consent=node('new-form').fields.confirmed;
  consent.checked=true;
  await f.event('start');
  assert.deepEqual(f.calls.filter(([p])=>p==='/auth/link/start'),context?[['/auth/link/start',{registrationContext:context}]]:[]);
  assert.equal(f.calls.filter(([p])=>p==='/auth/status').length,1);
  assert.ok(!f.calls.some(([p])=>p==='/auth/logout'||p==='/auth/register'));
  if(state==='current'){
   assert.deepEqual(f.redirects,['https://old.example.test/connect?lang='+(english?'en':'he')+'#request=synthetic']);
   return;
  }
  assert.deepEqual(f.redirects,[]);
  if(state==='unavailable'){
   assert.equal(node('account').hidden,false);
   assert.equal(node('start').disabled,false);
   return;
  }
  assert.equal(node('registration-email').textContent,'');
  assert.equal(consent.checked,false);
  assert.equal(node('account').hidden,true);
  assert.equal(node('return-signin').hidden,false);
  assert.equal(new URLSearchParams(f.location.search).get('fresh'),'1');
  await f.event('return-signin');
  assert.equal(node('email-form').fields.email.value,'');
 });
}

for(const english of [false,true])test('stale sign-out retry keeps the original confirmation and never announces success '+(english?'EN':'HE'),async()=>{
 const events=[],logoutContext='a'.repeat(64),responses={'/auth/logout':{status:503}};
 const globals={BroadcastChannel:class{postMessage(v){events.push(v);}close(){}}};
 const f=await ui({signout:true,english,logoutContext,responses,globals});
 await f.event('logout');
 assert.equal(f.nodes.get('logout').hidden,false);
 responses['/auth/logout']={status:412};
 await f.event('logout');
 assert.deepEqual(f.calls.filter(([p])=>p==='/auth/logout'),Array(2).fill(['/auth/logout',{logoutContext}]));
 assert.equal(f.nodes.get('logout').hidden,true);
 assert.match(f.nodes.get('message').textContent,english?/No one was signed out/:/לא בוצעה יציאה/);
 assert.deepEqual(f.redirects,[]);
 assert.deepEqual(events,[]);
});

for(const english of [false,true])test('cookie writes in other tabs block overlapping actions without queuing a retry '+(english?'EN':'HE'),async()=>{
 let available=true;
 const names=[];
 const globals={navigator:{locks:{request(name,options,run){
  names.push(name);
  assert.equal(options.ifAvailable,true);
  return run(available?{name}:null);
 }}}};
 const responses={'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':{authenticated:true,linked:true},
  '/auth/providers':{google:true},'/auth/logout':{signedOut:true}};
 const login=await ui({english,globals,responses});
 const exit=await ui({english,globals,responses,signout:true,logoutContext:'a'.repeat(64)});
 const warning=english?/another tab/:/בלשונית אחרת/;
 available=false;
 await exit.event('logout');
 assert.match(exit.nodes.get('message').textContent,warning);
 assert.equal(exit.nodes.get('logout').disabled,false);
 assert.deepEqual(exit.redirects,[]);
 assert.deepEqual(exit.calls,[]);
 await login.event('oauth-google');
 assert.match(login.nodes.get('message').textContent,warning);
 await login.event('email-form','submit');
 assert.match(login.nodes.get('message').textContent,warning);
 assert.equal(login.nodes.get('email-form').hidden,false);
 assert.ok(!login.calls.some(([p])=>p==='/auth/send'||p==='/auth/oauth/start'));
 available=true;
 await login.event('email-form','submit');
 login.nodes.get('code-form').fields.code.value='123456';
 available=false;
 await login.event('code-form','submit');
 assert.match(login.nodes.get('code-message').textContent,warning);
 assert.equal(login.nodes.get('code-form').fields.code.value,'123456');
 assert.deepEqual(login.redirects,[]);
 available=true;
 await flush();
 assert.ok(!login.calls.some(([p])=>p==='/auth/verify'));
 await login.event('code-form','submit');
 assert.deepEqual(login.redirects,['/#program']);
 assert.equal(login.calls.filter(([p])=>p==='/auth/verify').length,1);
 assert.equal(names.length,6);
 assert.equal(new Set(names).size,1);
});

test('restricted Web Locks access keeps email sign-in usable and never retries a started action',async()=>{
 const denied=Object.assign(new Error('storage disabled'),{name:'SecurityError'});
 const globals={navigator:{locks:{async request(){throw denied;}}}};
 const responses={'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':{authenticated:true,linked:true}};
 const login=await ui({globals,responses});
 await login.event('email-form','submit');
 assert.equal(login.nodes.get('code-form').hidden,false);
 globals.navigator.locks.request=async(_,options,run)=>{await run({});throw denied;};
 await login.event('code-form','submit');
 assert.deepEqual(login.calls.filter(([p])=>p==='/auth/send'||p==='/auth/verify').map(([p])=>p),['/auth/send','/auth/verify']);
 assert.deepEqual(login.redirects,['/#program']);
});

test('missing OAuth state restores English from this tab without looking up the new account',async()=>{
 const data=new Map();
 const sessionStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const globals={sessionStorage};
 const responses={'/auth/providers':{google:true},'/auth/oauth/start':{url:'https://auth.example.test/auth/v1/authorize'}};
 const original=await ui({english:true,globals,responses});
 await original.event('oauth-google');
 assert.deepEqual([...data.values()],['en']);
 const stale=await ui({globals,responses,search:'?lang=he&oauth_error=missing'});
 assert.deepEqual(stale.redirects,['/auth/signin?lang=en&oauth_error=failed']);
 assert.deepEqual(stale.calls,[]);
 assert.equal(data.size,0);
});

test('denied browser storage does not replay a cookie write or disable sign-in',async()=>{
 const denied=Object.assign(new Error('disabled'),{name:'SecurityError'});
 let opens=0;
 const globals={indexedDB:{open(){opens++;throw denied;}},navigator:{locks:{async request(){throw denied;}}}};
 const login=await ui({globals,responses:{'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':{authenticated:true,linked:true}}});
 await login.event('email-form','submit');
 await login.event('code-form','submit');
 assert.equal(opens,2);
 assert.deepEqual(login.calls.map(([p])=>p).filter(p=>p==='/auth/send'||p==='/auth/verify'),['/auth/send','/auth/verify']);
 assert.deepEqual(login.redirects,['/#program']);
});

test('a late database open cannot start a login after the wait limit',async()=>{
 const req={};
 let timer,closed=false;
 const globals={indexedDB:{open:()=>req},setTimeout(fn,ms){if(ms===2500)timer=fn;}};
 const login=await ui({globals,english:true,responses:{'/auth/providers':{google:false,apple:false}}});
 await login.event('email-form','submit');
 timer();
 await flush();
 assert.match(login.nodes.get('message').textContent,/browser storage/);
 assert.equal(login.nodes.get('email-form').hidden,false);
 req.result={close(){closed=true;}};
 req.onsuccess();
 await flush();
 assert.ok(closed);
 assert.ok(!login.calls.some(([p])=>p==='/auth/send'));
});

for(const mode of ['held','absent','stale','pending','lost','busy','occupied','unreadable','other error'])test('storage quota during logout, browser lock '+mode,async()=>{
 let held=false,opens=0,writes=0;
 const quota=Object.assign(new Error('full'),{name:'QuotaExceededError'});
 const globals={crypto:globalThis.crypto,navigator:{},indexedDB:{open(){
  opens++;
  const read={result:mode==='occupied'?{owner:'other',until:Date.now()+60000}:undefined};
  const store={get:()=>read,put(){writes++;}};
  const tx={objectStore:()=>store,error:mode==='other error'?new Error('unavailable'):quota};
  const req={result:{transaction:()=>tx,close(){}}};
  queueMicrotask(()=>{
   req.onsuccess();
   queueMicrotask(()=>{
    if(mode!=='unreadable')read.onsuccess();
    tx.onabort();
   });
  });
  return req;
 }}};
 const noLock=['absent','stale','pending','lost'].includes(mode);
 if(!noLock)globals.navigator.locks={async request(name,options,run){
  assert.equal(name,'dc-auth-cookies-v1');
  assert.equal(options.ifAvailable,true);
  held=mode!=='busy';
  try{return await run(held?{name}:null);}finally{held=false;}
 }};
 const logoutContext='b'.repeat(64);
 const page=await ui({signout:true,english:true,logoutContext,globals,responses:{
  '/auth/revoke-session':mode==='stale'?{status:412}:mode==='pending'?{status:409}:mode==='lost'?{status:503}:{signedOut:true},
  '/auth/logout':()=>{assert.ok(held);return {ok:true,json:async()=>({signedOut:true})};}
 }});
 await page.event('logout');
 assert.equal(opens,mode==='busy'?0:1);
 assert.equal(writes,['busy','occupied','unreadable'].includes(mode)?0:1);
 if(mode==='held'){
  assert.deepEqual(page.calls,[['/auth/logout',{logoutContext}]]);
  assert.deepEqual(page.redirects,['/#program']);
 }else if(noLock){
  assert.deepEqual(page.calls,[['/auth/revoke-session',{logoutContext}]]);
  if(mode==='absent'){
   assert.deepEqual(page.redirects,['/auth/signin?lang=en&return_to=%2F%23program&fresh=1']);
  }else{
   assert.deepEqual(page.redirects,[]);
   assert.match(page.nodes.get('message').textContent,mode==='stale'?/changed/:mode==='pending'?/pending/:/not confirmed/);
  }
 }else{
  assert.deepEqual(page.calls,[]);
  assert.deepEqual(page.redirects,[]);
  assert.match(page.nodes.get('message').textContent,/browser storage|another tab/);
 }
});

for(const outcome of ['confirmed','changed','pending','lost','busy'])test('manual sign-out after storage open fails, '+outcome,async()=>{
 const logoutContext='c'.repeat(64);
 let busy=false;
 const globals={indexedDB:{open(){throw new DOMException('Unavailable','InvalidStateError');}},
  navigator:{locks:{request:(name,options,run)=>run(busy?null:{name})}}};
 const page=await ui({signout:true,english:true,logoutContext,globals,responses:{
  '/auth/revoke-session':outcome==='changed'?{status:412}:outcome==='pending'?{status:409}:outcome==='lost'?{status:503}:{signedOut:true}
 }});
 const manual=page.nodes.get('server-logout');
 assert.equal(manual?.hidden,true);
 await page.event('logout');
 assert.deepEqual(page.calls,[]);
 assert.equal(manual.hidden,false);
 assert.match(page.nodes.get('message').textContent,/may still be signed in/);
 if(outcome==='busy'){
  busy=true;
  await page.event('logout');
  assert.equal(manual.hidden,true);
  assert.match(page.nodes.get('message').textContent,/another tab/);
  assert.deepEqual(page.calls,[]);
  return;
 }
 await page.event('server-logout');
 assert.deepEqual(page.calls,[['/auth/revoke-session',{logoutContext}]]);
 if(outcome==='confirmed'){
  assert.deepEqual(page.redirects,['/auth/signin?lang=en&return_to=%2F%23program&fresh=1']);
 }else{
  assert.deepEqual(page.redirects,[]);
  assert.equal(manual.hidden,outcome!=='lost');
  assert.equal(page.nodes.get('logout').hidden,outcome==='changed');
  assert.match(page.nodes.get('message').textContent,outcome==='changed'?/changed/:outcome==='pending'?/pending/:/not confirmed/);
 }
});

for(const mode of ['compatible','busy','long lease','key path','auto increment','unknown lease','read denied'])test('email sign-in with newer browser database, '+mode,async()=>{
 const changes=[];
 const busy=mode==='busy'||mode==='long lease';
 let active=mode==='unknown lease'?{expires:1}:undefined;
 if(busy)active={owner:'another',until:Date.now()+(mode==='busy'?60000:120000)};
 const globals={crypto:globalThis.crypto,indexedDB:{open(name,version){
  assert.equal(name,'dc-auth-cookies-v1');
  const req={result:{version:2,close(){},transaction(){
   if(mode==='read denied')throw new DOMException('Denied','SecurityError');
   const read={result:active};
   const store={keyPath:mode==='key path'?'id':null,autoIncrement:mode==='auto increment',
    get:()=>read,put(value){active=value;changes.push('claim');},delete(){active=undefined;changes.push('release');}};
   const tx={objectStore:()=>store};
   queueMicrotask(()=>{read.onsuccess?.();tx.oncomplete?.();});
   return tx;
  }}};
  queueMicrotask(()=>{
   if(version===1){req.error=new DOMException('Older version','VersionError');req.onerror();}
   else req.onsuccess();
  });
  return req;
 }}};
 const page=await ui({english:true,globals,responses:{'/auth/send':{sent:true,challengeContext:'test'}}});
 await page.event('email-form','submit');
 const allowed=mode==='compatible';
 assert.equal(page.calls.filter(([p])=>p==='/auth/send').length,allowed?1:0);
 assert.deepEqual(changes,allowed?['claim','release']:[]);
 if(!allowed)assert.match(page.nodes.get('message').textContent,busy?/another tab/:/browser storage/);
});

for(const english of [false,true])for(const field of ['email','code']){
 test('mobile sign-in waits for a new submit after '+field+' changes during lock acquisition '+(english?'EN':'HE'),async()=>{
  let hold=false,resume;
  const globals={navigator:{locks:{request(name,options,run){
   if(!hold)return run({});
   return new Promise(resolve=>{resume=()=>resolve(run({}));});
  }}}};
  const responses={'/auth/send':{sent:true,challengeContext:'test-form'},'/auth/verify':{status:401}};
  const login=await ui({english,globals,responses});
  if(field==='code')await login.event('email-form','submit');
  const id=field+'-form',form=login.nodes.get(id),input=form.fields[field];
  const path=field==='email'?'/auth/send':'/auth/verify';
  const actions=()=>login.calls.filter(([url])=>url===path);
  input.value=field==='email'?'first@example.test':'012345';
  hold=true;
  await login.event(id,'submit');
  const replacement=field==='email'?'updated@example.test':'098765';
  input.value=replacement;
  resume();await flush();
  assert.equal(actions().length,0);
  assert.equal(form.hidden,false);
  assert.equal(input.value,replacement);
  const notice=login.nodes.get(field==='email'?'message':'code-message');
  assert.match(notice.textContent,english?/changed/:/השתנ/);
  assert.equal(notice.scrolled,true);
  hold=false;
  let finish;
  const receipt=responses[path];
  responses[path]=()=>new Promise(resolve=>{finish=()=>resolve({ok:!receipt.status,status:receipt.status||200,json:async()=>receipt});});
  await login.event(id,'submit');
  assert.equal(input.readOnly,true);
  await login.event(id,'submit');
  finish();await flush();
  assert.equal(actions().length,1);
  assert.equal(actions()[0][1][field],replacement);
  assert.equal(input.readOnly,false);
  assert.deepEqual(login.redirects,[]);
 });
}

for(const english of [false,true])for(const fresh of [false,true]){
 test('mobile resend uses server delay despite clock skew '+(english?'EN':'HE')+(fresh?' tab recovery':' refresh'),async()=>{
  const email='clock@example.test',resumeId='f'.repeat(64),serverTime=Date.now();
  let elapsed=0,wall=serverTime+(english?3600000:-3600000),tick;
  const globals={
   Date:{now:()=>wall},performance:{now:()=>elapsed},setInterval(fn){tick=fn;},
   sessionStorage:{getItem:key=>key==='dc-email-resume-v1'?resumeId:null,setItem(){},removeItem(){}}
  };
  const responses={
   '/auth/pending':{pending:true,email,resumeId,challengeContext:'before',resendAt:serverTime+12500,resendAfterMs:12500},
   '/auth/send':{sent:true,resumeId,challengeContext:'after'}
  };
  const f=await ui({english,globals,responses,search:fresh?'?fresh=1':''});
  const timer=()=>f.nodes.get('resend-state').textContent,button=f.nodes.get('resend');
  const sends=()=>f.calls.filter(([p])=>p==='/auth/send');
  assert.equal(f.nodes.get('code-form').hidden,false);
  assert.match(timer(),english?/ 13 seconds$/:/ 13 שניות$/);
  assert.equal(button.disabled,true);
  elapsed=12499;wall+=7200000;tick();
  assert.match(timer(),english?/ 1 second$/:/ שנייה אחת$/);
  await f.event('resend');
  assert.deepEqual(sends(),[]);
  elapsed++;wall-=14400000;tick();
  assert.equal(timer(),'');assert.equal(button.disabled,false);
  await f.event('resend');
  assert.deepEqual(sends(),[['/auth/send',{email,challengeContext:'before'}]]);
  wall+=86400000;tick();
  assert.equal(button.disabled,true);assert.match(timer(),/ 60 /);
  elapsed+=60000;tick();
  assert.equal(button.disabled,false);assert.equal(sends().length,1);
  // A refresh after the cooldown must not start a second wait on a slow phone.
  wall=serverTime-3600000;
  responses['/auth/pending'].resendAfterMs=0;
  const ready=await ui({english,globals,responses,search:fresh?'?fresh=1':''});
  assert.equal(ready.nodes.get('code-form').hidden,false);
  assert.equal(ready.nodes.get('resend').disabled,false);
  assert.equal(ready.nodes.get('resend-state').textContent,'');
  assert.ok(!ready.calls.some(([p])=>p==='/auth/send'));
 });
}

for(const english of [false,true])for(const retry of [false,true]){
 test('late pending code respects the address entered during '+(retry?'retry':'startup')+' '+(english?'EN':'HE'),async()=>{
  for(const entry of ['different@example.test','part','SAME@example.test','']){
   const email='same@example.test',resumeId='a'.repeat(64),storage=new Map();
   const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
   let finish;
   const pending=()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({
    pending:true,email,resumeId,challengeContext:'shared',resendAt:0,resendAfterMs:0
   })});});
   const responses={'/auth/pending':retry?{status:503}:pending,'/auth/send':{sent:true,challengeContext:'own'}};
   const f=await ui({english,globals,responses,isolatedStaging:true});
   const node=id=>f.nodes.get(id),field=node('email-form').fields.email;
   if(retry){
    assert.equal(node('retry-signin').hidden,false);
    responses['/auth/pending']=pending;
    await f.event('retry-signin');
   }
   field.value=entry;
   finish();await flush();
   const other=!!entry&&entry.toLowerCase()!==email;
   assert.equal(node('code-form').hidden,other,entry);
   assert.equal(node('email-form').hidden,!other,entry);
   assert.equal(field.value,entry);
   assert.deepEqual([...storage.values()],other?[]:[resumeId]);
   assert.deepEqual(f.redirects,[]);
   assert.ok(f.calls.every(([p])=>['/auth/providers','/auth/status','/auth/pending'].includes(p)));
   if(!other)continue;
   assert.match(node('message').textContent,english?/another email/:/כתובת אחרת/);
   assert.ok(!node('message').textContent.includes(email));
   assert.equal(new URL(node('signin-language').href).searchParams.get('fresh'),'1');
   field.value='different@example.test';
   await f.event('email-form','submit');
   assert.deepEqual(f.calls.filter(([p])=>p==='/auth/send'),[['/auth/send',{email:field.value}]]);
   assert.equal(node('code-form').hidden,false);
  }
 });
}

for(const english of [false,true])for(const retry of [false,true]){
 test('late session respects the email being entered during '+(retry?'retry':'startup')+' '+(english?'EN':'HE'),async()=>{
  for(const linked of [true,false])for(const entry of ['different@example.test','part','SAME@example.test','']){
   const email='same@example.test',storage=new Map();
   const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
   let finish;
   const status=()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({
    authenticated:true,linked,email,canRegister:!linked,registrationContext:'shared',accountViewId:'a'.repeat(64)
   })});});
   const responses={'/auth/status':retry?{status:503}:status,'/auth/send':{sent:true,challengeContext:'own'}};
   const f=await ui({english,globals,responses,isolatedStaging:true});
   const node=id=>f.nodes.get(id),field=node('email-form').fields.email;
   if(retry){
    responses['/auth/status']=status;
    await f.event('retry-signin');
   }
   field.value=entry;
   finish();await flush();
   const other=!!entry&&entry.toLowerCase()!==email;
   assert.deepEqual(f.redirects,linked&&!other?['/#program']:[],entry);
   assert.equal(node('account').hidden,linked||other,entry);
   assert.ok(f.calls.every(([p])=>['/auth/providers','/auth/status'].includes(p)));
   if(!other)continue;
   assert.equal(node('registration-email').textContent,'');
   assert.equal(node('email-form').hidden,false);
   assert.equal(field.value,entry);
   assert.equal(storage.size,0);
   assert.match(node('message').textContent,english?/another email/:/כתובת אחרת/);
   assert.ok(!node('message').textContent.includes(email));
   assert.equal(new URL(node('signin-language').href).searchParams.get('fresh'),'1');
   field.value='different@example.test';
   await f.event('email-form','submit');
   assert.deepEqual(f.calls.filter(([p])=>p==='/auth/send'),[['/auth/send',{email:field.value}]]);
   assert.equal(node('code-form').hidden,false);
  }
 });
}

for(const english of [false,true])for(const stage of ['typing','change-only autofill','compositionend','silent autofill before language switch','sending']){
 test('mobile email '+stage+' prevents shared account restoration on language change and reload '+(english?'EN':'HE'),async()=>{
  const storage=new Map([['dc-email-resume-v1','a'.repeat(64)]]);
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  let finish;
  const wait=()=>new Promise(resolve=>{finish=body=>resolve({ok:true,json:async()=>body});});
  const other={authenticated:true,linked:true,email:'other@example.test'};
  const responses=stage!=='sending'?{'/auth/status':wait}:{'/auth/send':wait};
  const page=await ui({english,globals,responses,search:'?return_to=%2F%23program',isolatedStaging:true});
  const form=page.nodes.get('email-form'),field=form.fields.email;
  field.value='mine@example.test';
  // Autofill can reach submit without a separate input event.
  if(stage==='sending')await page.event('email-form','submit');
  else if(stage==='silent autofill before language switch'){
   // Follow the href synchronously, before blur or any pending response.
   page.nodes.get('signin-language').listeners.click?.();
  }else{
   const event=stage==='typing'?'input':stage==='compositionend'?'compositionend':'change';
   form.listeners[event]?.({target:field});
   await flush();
  }
  const language=new URL(page.nodes.get('signin-language').href),reload=page.location.search;
  // Snapshot both destinations and tab storage before allowing the old page to finish.
  const beforeReply=new Map(storage);
  finish(stage==='sending'?{sent:true,resumeId:'b'.repeat(64),challengeContext:'mine'}:other);
  await flush();
  assert.equal(language.searchParams.get('lang'),english?'he':'en');
  for(const [search,lang] of [[language.search,!english],[reload,english]]){
   const next=await ui({english:lang,globals:{sessionStorage:{getItem:k=>beforeReply.get(k)}},search,
    isolatedStaging:true,responses:{'/auth/status':other}});
   assert.deepEqual(next.redirects,[]);
   assert.equal(next.nodes.get('email-form').hidden,false);
   assert.ok(next.calls.every(([path])=>path==='/auth/providers'));
   assert.equal(new URLSearchParams(search).get('fresh'),'1');
   assert.ok(!decodeURIComponent(search).includes(field.value));
  }
  assert.equal(beforeReply.size,0);
  assert.equal(page.calls.filter(([path])=>path==='/auth/send').length,stage==='sending'?1:0);
  assert.deepEqual(page.redirects,[]);
  assert.equal(field.value,'mine@example.test');
  assert.equal(page.nodes.get('code-form').hidden,stage!=='sending');
  assert.deepEqual([...storage.values()],stage==='sending'?['b'.repeat(64)]:[]);
 });
}

for(const english of [false,true])for(const scenario of ['other session','other code','blank','navigation','own code','storage blocked','no pagehide','legacy reload']){
 test('silent email autofill before a browser reload '+scenario+' '+(english?'EN':'HE'),async()=>{
  const events={},storage=new Map(),resumeId='d'.repeat(64),email='mine@example.test';
  const sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const globals={sessionStorage,addEventListener:(name,fn)=>{events[name]=fn;}};
  if(scenario==='storage blocked')sessionStorage.getItem=sessionStorage.setItem=sessionStorage.removeItem=()=>{throw Error('disabled');};
  const search='?return_to=%2F%23program';
  const page=await ui({english,globals,search,isolatedStaging:true,responses:{
   '/auth/send':{sent:true,resumeId,challengeContext:'mine'}
  }});
  if(scenario!=='blank')page.nodes.get('email-form').fields.email.value=email;
  if(scenario==='own code')await page.event('email-form','submit');
  else if(scenario!=='storage blocked')storage.set('dc-email-resume-v1','a'.repeat(64));
  if(scenario!=='no pagehide')events.pagehide?.({persisted:false});
  assert.ok(!JSON.stringify([...storage]).includes(email));
  assert.equal(page.location.search.includes(email),false);
  globals.performance=scenario==='legacy reload'
   ?{now:()=>1000,navigation:{type:1},getEntriesByType:()=>[]}
   :{now:()=>1000,navigation:{type:2},getEntriesByType:kind=>kind==='navigation'?[{type:scenario==='navigation'?'navigate':'reload'}]:[]};
  const other='other@example.test';
  const responses={
   '/auth/status':scenario==='other code'?{status:401}:{authenticated:true,linked:true,email:other},
   '/auth/pending':{pending:true,email:scenario==='own code'?email:other,resumeId,challengeContext:'context',resendAt:0}
  };
  const next=await ui({english,globals,search:page.location.search,responses,isolatedStaging:true});
  const reads=next.calls.filter(([path])=>path!=='/auth/providers');
  if(scenario==='blank'||scenario==='navigation'){
   assert.deepEqual(reads,[['/auth/status',{}]]);
   assert.deepEqual(next.redirects,['/#program']);
   assert.deepEqual([...storage.values()],['a'.repeat(64)]);
  }else if(scenario==='own code'){
   assert.deepEqual(reads,[['/auth/pending',{resumeId}]]);
   assert.equal(next.nodes.get('code-form').hidden,false);
  }else{
   assert.deepEqual(reads,[]);
   assert.deepEqual(next.redirects,[]);
   assert.equal(next.nodes.get('email-form').hidden,false);
   assert.equal(next.nodes.get('code-form').hidden,true);
   assert.equal(storage.size,0);
   const params=new URLSearchParams(next.location.search);
   assert.equal(params.get('fresh'),'1');
   assert.equal(params.get('return_to'),'/#program');
  }
 });
}

for(const english of [false,true])for(const scenario of ['other session','other code','own code']){
 test('history traversal after silent autofill '+scenario+' '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),events={},resumeId='e'.repeat(64),email='mine@example.test';
  const globals={crypto:{getRandomValues:a=>a.fill(7)},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   addEventListener:(name,fn)=>{events[name]=fn;}};
  const page=await ui({english,globals,search:'?return_to=%2F%23program',responses:{
   '/auth/send':{sent:true,resumeId,challengeContext:'mine'}
  }});
  page.nodes.get('email-form').fields.email.value=email;
  if(scenario==='own code')await page.event('email-form','submit');
  events.pagehide?.({persisted:false});
  // A different sign-in history entry can leave a one-use empty-form flag.
  if(scenario==='other session'){
   await ui({english,globals,search:'?return_to=%2F%23care'});
   events.pagehide?.({persisted:false});
  }
  globals.performance={now:()=>1000,getEntriesByType:()=>[{type:'back_forward'}]};
  const next=await ui({english,globals,search:page.location.search,historyState:page.history.state,responses:{
   '/auth/status':scenario==='other code'?{status:401}:{authenticated:true,linked:true,email:'other@example.test'},
   '/auth/pending':{pending:true,email:scenario==='own code'?email:'other@example.test',resumeId,challengeContext:'context',resendAt:0}
  }});
  const reads=next.calls.filter(([path])=>path!=='/auth/providers');
  assert.deepEqual(reads,scenario==='own code'?[['/auth/pending',{resumeId}]]:[]);
  assert.deepEqual(next.redirects,[]);
  assert.equal(next.nodes.get('email-form').hidden,scenario==='own code');
  assert.equal(next.nodes.get('code-form').hidden,scenario!=='own code');
  assert.equal(next.location.search,'?return_to=%2F%23program&fresh=1');
  assert.equal(storage.has('dc-empty-signin-v1'),false);
  assert.ok(!JSON.stringify([...storage]).includes(email));
 });
}

for(const english of [false,true])test('language switch respects an untouched form and a code already in progress '+(english?'EN':'HE'),async()=>{
 const storage=new Map(),resumeId='b'.repeat(64);
 const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
 const page=await ui({english,globals,isolatedStaging:true,responses:{'/auth/send':{sent:true,resumeId,challengeContext:'mine'}}});
 const link=page.nodes.get('signin-language');
 link.listeners.click?.();
 assert.equal(new URL(link.href).searchParams.has('fresh'),false);
 await page.event('email-form','submit');
 const before=page.calls.length;
 link.listeners.click?.();
 assert.equal(new URL(link.href).searchParams.get('fresh'),'1');
 assert.deepEqual([...storage.values()],[resumeId]);
 assert.equal(page.calls.length,before);
});

for(const english of [false,true])for(const outcome of ['cleared','failed','already failed','matched']){
 test('mobile sign-in after address edit, startup scenario '+outcome+' '+(english?'EN':'HE'),async()=>{
  let finish;
  const responses={'/auth/status':()=>new Promise(resolve=>{finish=()=>resolve(outcome.endsWith('failed')?{ok:false,status:503}:
   {ok:true,json:async()=>({authenticated:true,linked:true,email:'same@example.test'})});}),
   '/auth/send':{sent:true,resumeId:'b'.repeat(64),challengeContext:'mine'}};
  const page=await ui({english,responses,isolatedStaging:true});
  const form=page.nodes.get('email-form'),field=form.fields.email;
  if(outcome==='already failed'){
   finish();await flush();
   assert.equal(page.nodes.get('retry-signin').hidden,false);
  }
  field.value='SAME@example.test';
  form.listeners.input?.({target:field});
  if(outcome==='cleared'){field.value='';form.listeners.input?.({target:field});}
  if(outcome!=='already failed'){finish();await flush();}
  assert.deepEqual(page.redirects,outcome==='matched'?['/#program']:[]);
  assert.equal(page.nodes.get('retry-signin').hidden,true);
  if(outcome==='matched')return;
  assert.equal(form.hidden,false);
  assert.equal(field.value,outcome==='cleared'?'':'SAME@example.test');
  field.value='new@example.test';
  await page.event('email-form','submit');
  assert.deepEqual(page.calls.filter(([path])=>path==='/auth/send'),[['/auth/send',{email:field.value}]]);
  assert.equal(page.nodes.get('code-form').hidden,false);
 });
}

for(const english of [false,true])for(const path of ['/auth/status','/auth/pending']){
 test('explicit email submit takes priority over slow '+path+' in '+(english?'EN':'HE'),async()=>{
  for(const retry of [false,true])for(const outcome of ['aborted','late','failed']){
   const email='mobile@example.test',resumeId='b'.repeat(64),storage=new Map();
   const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
   let signal,finishRead,finishSend;
   const slow=init=>{
    signal=init.signal;
    const wait=()=>new Promise((resolve,reject)=>{
     if(outcome==='aborted')signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
     finishRead=()=>outcome==='failed'?reject(Error('offline')):resolve(path==='/auth/status'?
      {ok:true,json:async()=>({authenticated:true,linked:true,email})}:
      {pending:true,email,challengeContext:'old',resumeId:'a'.repeat(64),resendAt:0});
    });
    return path==='/auth/status'?wait():{ok:true,json:wait};
   };
   const responses={[path]:retry?{status:503}:slow,'/auth/providers':{google:true},
    '/auth/send':()=>new Promise(resolve=>{finishSend=()=>resolve({ok:true,json:async()=>({sent:true,challengeContext:'own',resumeId})});})};
   const page=await ui({english,globals,responses,isolatedStaging:true});
   const node=id=>page.nodes.get(id),form=node('email-form'),field=form.fields.email;
   if(retry){responses[path]=slow;await page.event('retry-signin');}
   field.value=email;
   if(!retry)form.listeners.input({target:field});
   assert.equal(signal.aborted,false);
   assert.equal(node('oauth-google').disabled,false);
   assert.equal(node('send-code').disabled,false);
   const send=()=>page.event('email-form','submit');
   const requests=()=>page.calls.filter(([p])=>p==='/auth/send');
   await Promise.all([send(),send()]);
   assert.deepEqual(requests(),[['/auth/send',{email}]]);
   assert.equal(signal.aborted,true);
   finishRead();await flush();
   assert.equal(node('send-code').disabled,true);
   assert.equal(field.readOnly,true);
   assert.equal(node('oauth-google').disabled,true);
   assert.equal(node('retry-signin').hidden,true);
   assert.equal(node('code-form').hidden,true);
   assert.equal(node('message').textContent,'');
   assert.deepEqual(page.redirects,[]);
   await send();
   finishSend();await flush();
   assert.equal(requests().length,1);
   assert.equal(node('code-form').hidden,false);
   assert.deepEqual([...storage.values()],[resumeId]);
   assert.equal(node('oauth-google').disabled,false);
  }
 });
}

for(const english of [false,true])test('late signed-out status cannot start a second pending lookup after a new code '+(english?'EN':'HE'),async()=>{
 let finish;
 const responses={'/auth/status':()=>new Promise(resolve=>{finish=()=>resolve({ok:false,status:401});}),
  '/auth/send':{sent:true,challengeContext:'mine'},'/auth/verify':{authenticated:true,linked:true}};
 const page=await ui({english,responses,isolatedStaging:true});
 await page.event('email-form','submit');
 finish();await flush();
 assert.equal(page.nodes.get('code-form').hidden,false);
 assert.equal(page.calls.some(([p])=>p==='/auth/pending'),false);
 page.nodes.get('code-form').fields.code.value='012345';
 await page.event('code-form','submit');
 assert.deepEqual(page.calls.filter(([p])=>p==='/auth/verify'),[['/auth/verify',{code:'012345',challengeContext:'mine'}]]);
 assert.deepEqual(page.redirects,['/#program']);
});

for(const english of [false,true])for(const provider of ['google','apple']){
 test(provider+' sign-in takes priority over slow startup in '+(english?'EN':'HE'),async t=>{
  const path=provider==='google'?'/auth/status':'/auth/pending';
  const other=provider==='google'?'apple':'google',url='https://auth.example.test/'+provider;
  let signal,finishRead,finishStart;
  const responses={
   '/auth/providers':{[provider]:true},
   [path]:init=>{
    signal=init.signal;
    // The response can still arrive after abort on a slow connection.
    const wait=()=>new Promise(resolve=>{finishRead=()=>resolve(path==='/auth/status'?
     {ok:true,json:async()=>({authenticated:true,linked:true,email:'old@example.test'})}:
     {pending:true,challengeContext:'old',email:'old@example.test',resendAt:0});});
    return path==='/auth/status'?wait():{ok:true,json:wait};
   },
   '/auth/oauth/start':()=>new Promise(resolve=>{finishStart=()=>resolve({ok:true,json:async()=>({url})});})
  };
  t.after(()=>{finishRead?.();finishStart?.();});
  const page=await ui({english,responses,isolatedStaging:true}),node=id=>page.nodes.get(id);
  assert.equal(node('oauth-'+other).disabled,true);
  await page.event('oauth-'+other);
  assert.equal(signal.aborted,false);
  assert.equal(node('oauth-'+provider).disabled,false);
  const start=page.calls.length;
  await Promise.all([page.event('oauth-'+provider),page.event('oauth-'+provider)]);
  assert.equal(signal.aborted,true);
  finishRead();await flush();
  assert.equal(node('oauth-'+provider).disabled,true);
  assert.equal(node('send-code').disabled,true);
  assert.equal(node('code-form').hidden,true);
  assert.deepEqual(page.redirects,[]);
  assert.deepEqual(page.calls.slice(start),[['/auth/oauth/start',{provider,returnTo:'/#program',english}]]);
  finishStart();await flush();
  assert.deepEqual(page.redirects,[url]);
 });
}

test('email and provider sign-in cannot interrupt a scoped recheck or an account link',async()=>{
 for(const linking of [false,true]){
  let finish,signal;
  const responses={'/auth/providers':{google:true},'/auth/status':init=>new Promise(resolve=>{signal=init.signal;finish=()=>resolve({ok:false,status:401});})};
  const page=await ui({incoming:linking?'test-proof':'',search:linking?'':'?panel=1',
   globals:{sessionStorage:{getItem:()=> 'a'.repeat(64)}},responses});
  assert.equal(page.nodes.get('send-code').disabled,true);
  assert.equal(page.nodes.get('oauth-google').disabled,true);
  await page.event('oauth-google');
  await page.event('email-form','submit');
  assert.equal(signal.aborted,false);
  finish();await flush();
  assert.equal(page.calls.some(([p])=>p==='/auth/send'||p==='/auth/oauth/start'),false);
 }
});

for(const english of [false,true]){
 test('mobile return to the same email during the resend limit '+(english?'EN':'HE'),async()=>{
  const email='mobile@example.test',resumeId='b'.repeat(64),storage=new Map();
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  const pending={pending:true,email,resumeId,challengeContext:'current',resendAt:0,resendAfterMs:45000};
  const responses={'/auth/pending':pending,'/auth/send':{status:429},'/auth/verify':{authenticated:true,linked:true}};
  const page=await ui({english,globals,responses,isolatedStaging:true});
  const node=id=>page.nodes.get(id);
  assert.equal(node('code-form').hidden,false);
  node('code-form').fields.code.value='012';
  await page.event('switch-email');
  assert.equal(storage.size,0);
  node('email-form').fields.email.value=email.toUpperCase();
  const start=page.calls.length;
  await page.event('email-form','submit');
  assert.match(node('message').textContent,english?/Too many attempts/:/יותר מדי/);
  assert.equal(node('retry-signin').hidden,true);
  assert.equal(node('existing-code')?.hidden,false);
  assert.equal(page.calls.length,start+1);
  node('email-form').fields.email.value=email;
  for(const event of ['input','compositionend','change']){
   node('email-form').listeners[event]?.({target:node('email-form').fields.email});
   assert.equal(node('existing-code').hidden,false,event);
  }
  responses['/auth/status']={authenticated:true,linked:true,email};
  await Promise.all([page.event('existing-code'),page.event('existing-code')]);
  assert.deepEqual(page.calls.slice(start),[['/auth/send',{email:email.toUpperCase()}],['/auth/pending',{email}]]);
  assert.deepEqual(page.redirects,[]);
  assert.equal(node('existing-code').hidden,true);
  assert.equal(node('code-form').hidden,false);
  assert.equal(node('code-form').fields.code.value,'');
  assert.equal(node('resend').disabled,true);
  assert.deepEqual([...storage.values()],[resumeId]);
  node('code-form').fields.code.value='001234';
  await page.event('code-form','submit');
  assert.deepEqual(page.calls.at(-1),['/auth/verify',{code:'001234',challengeContext:'current'}]);
  assert.deepEqual(page.redirects,['/#program']);
 });

 test('existing code lookup never adopts a different address or a partial reply '+(english?'EN':'HE'),async()=>{
  const email='mine@example.test',other='other@example.test';
  const pending={pending:true,email,resumeId:'a'.repeat(64),challengeContext:'requested',resendAt:0};
  for(const result of [{pending:false},{...pending,email:other},{...pending,resumeId:''},{...pending,challengeContext:''},{status:503}]){
   const responses={'/auth/send':{status:429},'/auth/pending':result};
   const page=await ui({english,responses,search:'?fresh=1',isolatedStaging:true});
   const node=id=>page.nodes.get(id);
   node('email-form').fields.email.value=email;
   await page.event('email-form','submit');
   assert.equal(node('existing-code')?.hidden,false);
   await page.event('existing-code');
   assert.equal(node('code-form').hidden,true);
   assert.equal(node('email-form').hidden,false);
   assert.equal(node('email-form').fields.email.value,email);
   assert.ok(!node('message').textContent.includes(other));
   assert.deepEqual(page.redirects,[]);
   assert.deepEqual(page.calls.filter(([p])=>p!=='/auth/providers'),[['/auth/send',{email}],['/auth/pending',{email}]]);
   if(result.status===503){
    assert.equal(node('existing-code').hidden,false);
    responses['/auth/pending']=pending;
    await page.event('existing-code');
    assert.equal(node('code-form').hidden,false);
   }
  }
 });
}

for(const english of [false,true])test('editing the email withdraws the existing code option even during lookup '+(english?'EN':'HE'),async()=>{
 for(const when of ['before','during','autofill']){
  const email='mine@example.test';
  let finish;
  const responses={'/auth/send':{status:429},'/auth/pending':()=>new Promise(resolve=>{
   finish=()=>resolve({ok:true,json:async()=>({pending:true,email,resumeId:'c'.repeat(64),challengeContext:'mine',resendAt:0})});
  })};
  const page=await ui({english,responses,search:'?fresh=1',isolatedStaging:true});
  const node=id=>page.nodes.get(id),form=node('email-form'),field=form.fields.email;
  field.value=email;
  await page.event('email-form','submit');
  assert.equal(node('existing-code').hidden,false);
  if(when!=='before')await page.event('existing-code');
  field.value='updated@example.test';
  if(when!=='autofill')form.listeners.input({target:field});
  if(when==='before')await page.event('existing-code');
  else{finish();await flush();}
  assert.equal(node('existing-code').hidden,true);
  assert.equal(node('code-form').hidden,true);
  assert.equal(field.value,'updated@example.test');
  assert.equal(page.calls.filter(([p])=>p==='/auth/pending').length,when==='before'?0:1);
  assert.equal(page.calls.filter(([p])=>p==='/auth/send').length,1);
 }
});

for(const english of [false,true])test('changing address during a slow existing code lookup unlocks only the new request '+(english?'EN':'HE'),async()=>{
 for(const event of ['input','change','compositionend'])for(const outcome of ['abort','late','error','limited']){
  const first='first@example.test',second='second@example.test',storage=new Map();
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  let signal,finishRead,finishSend;
  const responses={'/auth/send':{status:429},'/auth/pending':init=>{
   signal=init.signal;
   return {ok:true,json:()=>new Promise((resolve,reject)=>{
    if(outcome==='abort')signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
    finishRead=()=>outcome==='error'?reject(Error('offline')):resolve({
     pending:true,email:first,resumeId:'a'.repeat(64),challengeContext:'old',resendAt:0});
   })};
  }};
  const page=await ui({english,responses,globals,search:'?fresh=1',isolatedStaging:true});
  const node=id=>page.nodes.get(id),field=node('email-form').fields.email;
  field.value=first;
  await page.event('email-form','submit');
  await page.event('existing-code');
  assert.equal(node('send-code').disabled,true);
  field.value=first.toUpperCase();
  await page.event('email-form',event);
  await page.event('email-form','submit');
  assert.equal(signal.aborted,false);
  assert.equal(node('existing-code').hidden,false);
  assert.equal(node('send-code').disabled,true);
  field.value=second;
  await page.event('email-form',event);
  const blocked=node('send-code').disabled;
  if(blocked){finishRead();await flush();}
  assert.equal(blocked,false,'the old address must not block sending for the new address');
  assert.equal(signal.aborted,true);
  assert.equal(node('existing-code').hidden,true);
  responses['/auth/send']=()=>new Promise(resolve=>{
   finishSend=()=>resolve(outcome==='limited'?{ok:false,status:429}:
    {ok:true,json:async()=>({sent:true,challengeContext:'new',resumeId:'b'.repeat(64)})});
  });
  await page.event('email-form','submit');
  if(outcome==='limited')finishSend();
  await flush();
  finishRead();await flush();
  if(outcome!=='limited'){
   assert.equal(node('send-code').disabled,true);
   assert.equal(node('message').textContent,'');
   finishSend();await flush();
  }
  assert.equal(node('existing-code').hidden,outcome!=='limited');
  assert.equal(node('code-form').hidden,outcome==='limited');
  assert.deepEqual([...storage.values()],outcome==='limited'?[]:['b'.repeat(64)]);
  assert.deepEqual(page.redirects,[]);
  assert.deepEqual(page.calls.filter(([p])=>p!=='/auth/providers'),[
   ['/auth/send',{email:first}],['/auth/pending',{email:first}],['/auth/send',{email:second}]]);
 }
});

for(const english of [false,true])for(const event of ['change','compositionend']){
 test('formatted mobile code committed by '+event+' '+(english?'EN':'HE'),async()=>{
  const responses={'/auth/send':{sent:true,challengeContext:'own'},'/auth/verify':{status:401}};
  const page=await ui({english,responses,search:'?fresh=1',isolatedStaging:true});
  await page.event('email-form','submit');
  const form=page.nodes.get('code-form'),field=form.fields.code;
  field.name='code';
  const cases=[['012-345678'],['123--456'],['123A456'],['12-345'],['\u200f012 345\u200e','012345'],['012-34567','01234567']];
  for(const [raw,expected=raw] of cases){
   field.value=raw;
   form.listeners.input({target:field,isComposing:true});
   assert.equal(field.value,raw);
   form.listeners[event]?.({target:field});
   assert.equal(field.value,expected);
  }
  const verifies=()=>page.calls.filter(([p])=>p==='/auth/verify');
  assert.deepEqual(verifies(),[]);
  await page.event('code-form','submit');
  assert.deepEqual(verifies(),[['/auth/verify',{code:'01234567',challengeContext:'own'}]]);
 });
}

for(const english of [false,true])for(const path of ['send','resend','replaced']){
 test('mobile email recovery after unavailable pending check '+path+' '+(english?'EN':'HE'),async()=>{
  const email='first@example.test',other='second@example.test',resumeId='e'.repeat(64);
  const storage=new Map(),sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const pending={pending:true,email,resumeId,challengeContext:'first',resendAt:0};
  const responses={'/auth/pending':pending,'/auth/send':{status:path==='replaced'?412:503}};
  const page=await ui({english,isolatedStaging:true,search:path==='send'?'?fresh=1':'',responses,globals:{sessionStorage}});
  const node=id=>page.nodes.get(id),field=node('email-form').fields.email;
  if(path==='send'){
   field.value=email;
   await page.event('email-form','submit');
  }else await page.event('resend');
  assert.equal(node('retry-signin').hidden,false);
  const start=page.calls.length;
  responses['/auth/pending']=path==='resend'?{pending:true}:{status:503};
  await page.event('retry-signin');
  assert.equal(node('retry-signin').hidden,false);
  assert.equal(node('return-signin').hidden,false);
  assert.equal(node('return-signin').disabled,false);
  assert.equal(node('code-form').hidden,true);
  assert.equal(node('email-form').hidden,true);
  if(path==='resend'){
   responses['/auth/pending']=pending;
   await page.event('retry-signin');
   assert.equal(node('code-form').hidden,false);
   assert.equal(node('return-signin').hidden,true);
   assert.equal(node('retry-signin').hidden,true);
   assert.deepEqual(page.calls.slice(start),Array(2).fill(['/auth/pending',{email}]));
  }else{
   await page.event('return-signin');
   assert.equal(field.value,'');
   assert.equal(node('email-form').hidden,false);
   assert.equal(node('return-signin').hidden,true);
   assert.equal(node('retry-signin').hidden,true);
   assert.equal(storage.size,0);
   assert.equal(new URLSearchParams(page.location.search).get('fresh'),'1');
   assert.deepEqual(page.calls.slice(start),[['/auth/pending',{email}]]);
   field.value=other;
   responses['/auth/send']={sent:true,challengeContext:'second',resumeId:'b'.repeat(64)};
   await page.event('email-form','submit');
   assert.deepEqual(page.calls.slice(start+1),[['/auth/send',{email:other}]]);
   assert.equal(node('code-form').hidden,false);
  }
  assert.deepEqual(page.redirects,[]);
 });
}

for(const path of ['verify','link'])test('unavailable code check keeps '+path+' recovery scoped',async()=>{
 const responses={'/auth/send':path==='link'?{status:503}:{sent:true,challengeContext:'first',resumeId:'a'.repeat(64)},'/auth/verify':{status:503}};
 const page=await ui({incoming:path==='link'?'test-proof':'',responses});
 await page.event('email-form','submit');
 if(path==='verify'){
  page.nodes.get('code-form').fields.code.value='123456';
  await page.event('code-form','submit');
 }
 const before=page.calls.length;
 responses['/auth/pending']={status:503};
 await page.event('retry-signin');
 assert.deepEqual(page.calls.slice(before).map(([p])=>p),['/auth/pending']);
 assert.equal(page.nodes.get('retry-signin').hidden,false);
 assert.equal(page.nodes.get('return-signin').hidden,true);
 assert.equal(page.nodes.get('email-form').hidden,true);
 assert.deepEqual(page.redirects,[]);
});

for(const english of [false,true])test('recheck sign-in options after reconnect without losing the code '+(english?'EN':'HE'),async t=>{
 let finish;
 const responses={'/auth/providers':{status:503},'/auth/send':{sent:true,challengeContext:'mine',resendAfterMs:60000},
  '/auth/verify':{authenticated:true,linked:true}};
 const page=await ui({english,responses,isolatedStaging:true}),node=id=>page.nodes.get(id);
 await page.event('email-form','submit');
 const code=node('code-form').fields.code;
 code.value='012';
 assert.equal(node('oauth-google').disabled,true);
 assert.equal(node('oauth-apple').disabled,true);
 const retry=node('retry-providers');
 assert.ok(retry&&!retry.hidden&&!retry.disabled,'retry available without reloading');
 const before=page.calls.length;
 responses['/auth/providers']=english?{}:{apple:false,google:'true'};
 await page.event('retry-providers');
 assert.equal(retry.hidden,false);
 assert.match(node('oauth-status').textContent,english?/Could not/:/לא ניתן/);
 responses['/auth/providers']=()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({google:english,apple:!english})});});
 t.after(()=>finish?.());
 await Promise.all([page.event('retry-providers'),page.event('retry-providers')]);
 assert.equal(node('resend').disabled,true);
 assert.equal(node('switch-email').disabled,false);
 finish();await flush();
 assert.deepEqual(page.calls.slice(before),[['/auth/providers',{}],['/auth/providers',{}]]);
 assert.equal(retry.hidden,true);
 assert.equal(node('oauth-google').disabled,!english);
 assert.equal(node('oauth-apple').disabled,english);
 assert.equal(code.value,'012');
 assert.equal(node('code-form').hidden,false);
 assert.deepEqual(page.redirects,[]);
 code.value+='345';
 await page.event('code-form','submit');
 assert.deepEqual(page.calls.at(-1),['/auth/verify',{code:'012345',challengeContext:'mine'}]);
 assert.deepEqual(page.redirects,['/#program']);
});

test('confirmed provider setup needs no retry even when both providers are disabled',async()=>{
 const page=await ui({responses:{'/auth/providers':{google:false,apple:false}}});
 assert.equal(page.nodes.get('retry-providers').hidden,true);
 await page.event('retry-providers');
 assert.equal(page.calls.filter(([p])=>p==='/auth/providers').length,1);
});

for(const english of [false,true])for(const [event,formatted,expected,label] of [
 ['input','\u2066012\u2011345\u2069','012345','isolated ASCII'],
 ['change','\u061c٠١٢ ٧٨٩٦','0127896','Arabic-Indic'],
 ['compositionend','０１２\u2010３４５８９','01234589','fullwidth'],
 ['input','\u2068۰۱۲۳۴۵\u2069','012345','Eastern Arabic-Indic']
]){
 test('mobile code keeps leading zero through '+event+' '+(english?'EN':'HE')+' '+label,async()=>{
  const responses={'/auth/send':{sent:true,challengeContext:'mine'},'/auth/verify':{authenticated:true,linked:true}};
  const page=await ui({english,responses,search:'?fresh=1',isolatedStaging:true});
  await page.event('email-form','submit');
  const form=page.nodes.get('code-form'),field=form.fields.code;
  field.name='code';
  field.value=formatted;
  form.listeners.input({target:field,isComposing:true});
  assert.equal(field.value,formatted);
  form.listeners[event]({target:field});
  assert.equal(field.value,expected);
  assert.equal(page.calls.some(([path])=>path==='/auth/verify'),false);
  await page.event('code-form','submit');
  assert.deepEqual(page.calls.filter(([path])=>path==='/auth/verify'),[
   ['/auth/verify',{code:expected,challengeContext:'mine'}]
  ]);
  assert.deepEqual(page.redirects,['/#program']);
 });
}
test('mobile code leaves incomplete, ambiguous or overlong localized input invalid',async()=>{
 const page=await ui({search:'?fresh=1',isolatedStaging:true,responses:{'/auth/send':{sent:true,challengeContext:'mine'}}});
 await page.event('email-form','submit');
 const form=page.nodes.get('code-form'),field=form.fields.code;
 field.name='code';
 for(const raw of ['٠١٢٣٤','０１２３４５６７８','۰۱۲\u2011\u2011۳۴۵','\u2066012345','012\u2066345\u2069',
  '\u202e012345\u202c','٠١٢a٣٤٥','Code: ０１２３４５','①②③④⑤⑥','012\u2011345 678']){
  field.value=raw;
  form.listeners.input({target:field});
  assert.equal(field.value,raw);
  assert.doesNotMatch(field.value,/^[0-9]{6,8}$/);
 }
 assert.equal(page.calls.some(([path])=>path==='/auth/verify'),false);
});

for(const english of [false,true])test('partial provider discovery allows retry alongside confirmed sign-in '+(english?'EN':'HE'),async t=>{
 const known=english?'apple':'google',other=english?'google':'apple';
 const responses={'/auth/providers':{[known]:true,...(english?{[other]:'true'}:{})},'/auth/oauth/start':{status:503}};
 const page=await ui({english,responses,isolatedStaging:true}),node=id=>page.nodes.get(id);
 assert.equal(node('oauth-'+known).disabled,false);
 assert.equal(node('oauth-'+other).disabled,true);
 assert.equal(node('retry-providers').hidden,false,'unknown option can be checked again');
 let finish;
 responses['/auth/providers']=()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({google:true,apple:true})});});
 t.after(()=>finish?.());
 await page.event('retry-providers');
 assert.equal(node('oauth-'+known).disabled,false);
 await page.event('oauth-'+known);
 const error=node('oauth-status').textContent;
 assert.match(error,english?/temporarily unavailable/:/זמין/);
 finish();await flush();
 assert.equal(node('oauth-status').textContent,error,'late discovery cannot replace the sign-in error');
 assert.equal(node('retry-providers').hidden,true);
 assert.equal(node('oauth-'+other).disabled,false);
 assert.equal(node('send-code').disabled,false);
 assert.deepEqual(page.calls.filter(([p])=>p==='/auth/oauth/start'),[['/auth/oauth/start',{provider:known,returnTo:'/#program',english}]]);
});

for(const english of [false,true])for(const scenario of ['panel','link','autofill','current code','replaced code','late session']){
 test('cached sign-in page restores safely '+scenario+' '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),events={},resumeId='b'.repeat(64),email='original@example.test';
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   addEventListener:(name,fn)=>{events[name]=fn;}};
  let finish;
  const responses={
   '/auth/status':scenario==='late session'?()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({authenticated:true,linked:true,email})});}):
    ['panel','link'].includes(scenario)?{authenticated:true,linked:false,email,canRegister:true,registrationContext:'registration',accountViewId:'a'.repeat(64)}:{status:401},
   '/auth/link/inspect':{existingEmail:'old@example.test',signInEmail:email},
   '/auth/send':{sent:true,challengeContext:'before',resumeId}
  };
  const page=await ui({english,globals,responses,search:'?return_to=%2F%23program',incoming:scenario==='link'?'proof':''});
  const node=id=>page.nodes.get(id),address=node('email-form').fields.email,code=node('code-form').fields.code;
  const consent=node('new-form').fields.confirmed,link=node('link-form').fields.confirmed;
  if(scenario==='panel'){assert.equal(node('registration-email').textContent,email);consent.checked=true;}
  else if(scenario==='link'){assert.equal(node('destination-email').textContent,email);link.checked=true;}
  else{
   address.value=email;
   if(scenario.endsWith('code')){
    await page.event('email-form','submit');
    assert.equal(node('code-form').hidden,false);
    code.value='001234';
   }
  }
  const count=page.calls.length;
  events.pageshow?.({persisted:false});
  assert.equal(page.calls.length,count);
  events.pagehide?.({persisted:true});
  if(scenario==='replaced code')storage.set('dc-email-resume-v1','c'.repeat(64));
  responses['/auth/status']={authenticated:true,linked:true,email:'other@example.test'};
  responses['/auth/pending']={pending:true,resumeId,email,challengeContext:'rechecked',resendAt:0};
  finish?.();
  await flush();
  assert.equal(node('account').hidden,true);
  assert.equal(node('review').hidden,true);
  assert.equal(node('registration-email').textContent+node('existing-email').textContent+node('destination-email').textContent,'');
  assert.equal(consent.checked||link.checked,false);
  assert.equal(address.value,'');
  assert.equal(code.value,'');
  events.pageshow?.({persisted:true});
  await flush();
  const resume=scenario==='current code';
  assert.deepEqual(page.calls.slice(count),resume?[['/auth/pending',{resumeId}]]:[]);
  assert.deepEqual(page.redirects,[]);
  assert.equal(node('code-form').hidden,!resume);
  assert.equal(node('email-form').hidden,resume);
  assert.equal(node('send-code').disabled,false);
  assert.equal(page.location.search,'?return_to=%2F%23program&fresh=1'+(scenario==='replaced code'?'&entry=1':''));
  assert.ok(!JSON.stringify([...storage]).includes(email));
  if(resume){
   code.value='009988';
   await page.event('code-form','submit');
   assert.deepEqual(page.calls.at(-1),['/auth/verify',{code:'009988',challengeContext:'rechecked'}]);
  }
 });
}

for(const english of [false,true])for(const action of ['inspect','send']){
 test('cached sign-in page ignores late '+action+' without replay '+(english?'EN':'HE'),async()=>{
  const events={},globals={addEventListener:(name,fn)=>{events[name]=fn;}};
  const inspect=action==='inspect',path=inspect?'/auth/link/inspect':'/auth/send';
  let finish;
  const page=await ui({english,globals,incoming:inspect?'proof':'',responses:{
   '/auth/status':inspect?{authenticated:true,linked:false,email:'first@example.test',linkingReady:true}:{status:401},
   [path]:()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>inspect?
    {existingEmail:'old@example.test',signInEmail:'first@example.test'}:{sent:true,challengeContext:'late'}});})
  }});
  if(!inspect)await page.event('email-form','submit');
  assert.equal(page.calls.at(-1)[0],path);
  const count=page.calls.length;
  events.pagehide({persisted:true});
  events.pageshow({persisted:true});
  finish();await flush();
  assert.equal(page.nodes.get('review').hidden,true);
  assert.equal(page.nodes.get('existing-email').textContent,'');
  assert.equal(page.nodes.get('code-form').hidden,true);
  assert.equal(page.calls.length,count);
  assert.deepEqual(page.redirects,['/auth/signin?lang='+(english?'en':'he')+'&return_to=%2F%23program&fresh=1']);
 });
}

for(const english of [false,true])for(const older of ['empty','previous code','sending']){
 test('Back to '+older+' preserves the newer code for Forward '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const open=async(search,lang=english)=>{
   const events={},responses={};
   const page=await ui({english:lang,search,responses,globals:{sessionStorage,addEventListener:(name,fn)=>{events[name]=fn;}}});
   return {...page,responses,hide:()=>events.pagehide({persisted:true}),show:async()=>{events.pageshow({persisted:true});await flush();}};
  };
  const search='?return_to=%2F%23program',old=await open(search);
  let finish;
  if(older!=='empty'){
   old.responses['/auth/send']=older==='sending'?()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({sent:true,challengeContext:'late'})});}):
    {sent:true,challengeContext:'old',resumeId:'a'.repeat(64)};
   await old.event('email-form','submit');
  }
  old.hide();
  const current=await open(search),resumeId='b'.repeat(64),email='newer@example.test';
  current.responses['/auth/send']={sent:true,challengeContext:'new',resumeId};
  current.nodes.get('email-form').fields.email.value=email;
  await current.event('email-form','submit');
  current.hide();
  const count=old.calls.length;
  await old.show();
  finish?.();await flush();
  assert.equal(old.calls.length,count);
  assert.equal(storage.get('dc-email-resume-v1'),resumeId,'Back must not erase the later request');
  const back=older==='sending'?await open(new URL(old.redirects[0],'https://test.local').search):old;
  assert.equal(back.nodes.get('email-form').hidden,false);
  assert.equal(back.nodes.get('code-form').hidden,true);
  for(const [url,lang] of [[back.location.search,english],[new URL(back.nodes.get('signin-language').href).search,!english]]){
   assert.ok(!url.includes(resumeId)&&!decodeURIComponent(url).includes(email));
   const other=await open(url,lang);
   assert.deepEqual(other.calls.map(([path])=>path),['/auth/providers']);
   assert.equal(other.nodes.get('email-form').hidden,false);
  }
  back.hide();
  const before=current.calls.length;
  current.responses['/auth/pending']={pending:true,resumeId,email,challengeContext:'confirmed',resendAt:0};
  await current.show();
  assert.deepEqual(current.calls.slice(before),[['/auth/pending',{resumeId}]]);
  assert.equal(current.nodes.get('code-form').hidden,false);
  assert.equal(current.nodes.get('code-form').fields.code.value,'');
  assert.deepEqual(current.redirects,[]);
 });
}

for(const english of [false,true])test('an explicit new code leaves entry-only mode '+(english?'EN':'HE'),async()=>{
 const key='dc-email-resume-v1',storage=new Map([[key,'a'.repeat(64)]]);
 const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
 const resumeId='d'.repeat(64),email='selected@example.test';
 const page=await ui({english,globals,search:'?fresh=1&entry=1',responses:{'/auth/send':{sent:true,resumeId,challengeContext:'own'}}});
 assert.deepEqual(page.calls.map(([path])=>path),['/auth/providers']);
 page.nodes.get('email-form').fields.email.value=email;
 await page.event('email-form','submit');
 assert.deepEqual(page.calls.at(-1),['/auth/send',{email}]);
 assert.equal(storage.get(key),resumeId);
 assert.equal(page.location.search,'?fresh=1');
 const search=new URL(page.nodes.get('signin-language').href).search;
 assert.equal(new URLSearchParams(search).has('entry'),false);
 const next=await ui({english:!english,globals,search,responses:{
  '/auth/pending':{pending:true,resumeId,email,challengeContext:'resumed',resendAt:0}
 }});
 assert.deepEqual(next.calls.filter(([p])=>p!=='/auth/providers'),[['/auth/pending',{resumeId}]]);
 assert.equal(next.nodes.get('code-form').hidden,false);
});

for(const english of [false,true])for(const older of ['silent','edited','previous code','lost state'])
for(const timing of older==='lost state'?['modern']:['modern','absent'])
test('Back to a reconstructed email form preserves the newer code for Forward '+older+(timing==='absent'?' without timing':'')+' '+(english?'EN':'HE'),async()=>{
 const storage=new Map(),sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 let sequence=0;
 const globals={sessionStorage,crypto:{getRandomValues:a=>a.fill(++sequence)}},resumeId='b'.repeat(64),email='later@example.test';
 const old=await ui({english,globals,search:'?return_to=%2F%23program',responses:{
  '/auth/send':{sent:true,resumeId:'a'.repeat(64),challengeContext:'previous'}
 }});
 old.nodes.get('email-form').fields.email.value='previous@example.test';
 if(older==='edited')await old.event('email-form','input');
 if(older==='previous code'||older==='lost state')await old.event('email-form','submit');
 const current=await ui({english,globals,search:'?return_to=%2F%23care',responses:{
  '/auth/send':{sent:true,resumeId,challengeContext:'later'}
 }});
 current.nodes.get('email-form').fields.email.value=email;
 await current.event('email-form','submit');
 const key='dc-email-resume-v1';
 assert.equal(storage.get(key),resumeId);
 const historyGlobals=timing==='absent'?globals:{...globals,performance:{now:()=>1000,getEntriesByType:()=>[{type:'back_forward'}]}};
 const back=await ui({english,globals:historyGlobals,search:old.location.search,historyState:older==='lost state'?null:old.history.state,
  responses:{'/auth/pending':{pending:true,resumeId,email,challengeContext:'confirmed',resendAt:0}}});
 assert.deepEqual(back.calls.map(([path])=>path),['/auth/providers']);
 assert.deepEqual(back.redirects,[]);
 assert.equal(back.nodes.get('email-form').hidden,false);
 assert.equal(back.nodes.get('code-form').hidden,true);
 assert.equal(storage.get(key),resumeId,'Back must retain the newer marker');
 const state=JSON.stringify(current.history.state);
 assert.ok(!state.includes(resumeId)&&!state.includes(email)&&!state.includes('later'));
 const language=new URL(back.nodes.get('signin-language').href).search;
 for(const search of [back.location.search,language]){
  assert.ok(!search.includes(resumeId)&&!decodeURIComponent(search).includes('@'));
 }
 const switched=await ui({english:!english,globals,search:language});
 assert.deepEqual(switched.calls.map(([path])=>path),['/auth/providers']);
 assert.equal(switched.nodes.get('email-form').hidden,false);
 const forward=await ui({english,globals:historyGlobals,search:current.location.search,historyState:current.history.state,responses:{
  '/auth/pending':{pending:true,resumeId,email,challengeContext:'confirmed',resendAt:0}
 }});
 assert.deepEqual(forward.calls.filter(([path])=>path!=='/auth/providers'),[['/auth/pending',{resumeId}]]);
 assert.equal(forward.nodes.get('code-form').hidden,false);
 assert.equal(forward.nodes.get('code-form').fields.code.value,'');
 assert.deepEqual(forward.redirects,[]);
});

for(const english of [false,true])test('reconstructed code form still owns the same request after translation '+(english?'EN':'HE'),async()=>{
 const storage=new Map(),sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 let sequence=0;
 const globals={sessionStorage,crypto:{getRandomValues:a=>a.fill(++sequence)}};
 const resumeId='c'.repeat(64),responses={
  '/auth/send':{sent:true,resumeId,challengeContext:'sent'},
  '/auth/pending':{pending:true,resumeId,email:'new@example.test',challengeContext:'confirmed',resendAt:0}
 };
 const original=await ui({english,globals,responses});
 await original.event('email-form','submit');
 const translated=await ui({english:!english,globals,responses,search:new URL(original.nodes.get('signin-language').href).search});
 assert.equal(translated.nodes.get('code-form').hidden,false);
 const back=await ui({english,responses,search:original.location.search,historyState:original.history.state,
  globals:{...globals,performance:{now:()=>1000,getEntriesByType:()=>[{type:'back_forward'}]}}});
 assert.deepEqual(back.calls.filter(([path])=>path!=='/auth/providers'),[['/auth/pending',{resumeId}]]);
 assert.equal(back.nodes.get('code-form').hidden,false);
 assert.equal(back.nodes.get('code-form').fields.code.value,'');
});

for(const english of [false,true])for(const mode of ['rebuilt','missing state','linked','cached','translation','legacy','blocked entries','blocked timing','no timing']){
 test('account panel history stays with its own session '+mode+' '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),events={};
  let tag=0;
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   crypto:{getRandomValues:a=>a.fill(++tag)}};
  const blocked=()=>{throw Error('timing unavailable');};
  const timing={
   'no timing':{},
   legacy:{navigation:{type:2}},
   'blocked entries':{navigation:{type:2},getEntriesByType:blocked},
   'blocked timing':{getEntriesByType:blocked}
  }[mode]??{navigation:{type:0},getEntriesByType:()=>[{type:'back_forward'}]};
  const traversal={...globals,performance:{now:()=>1000,...timing}};
  const offer={authenticated:true,linked:false,canRegister:true,email:'first@example.test',accountViewId:'a'.repeat(64),registrationContext:'first-registration'};
  const old=await ui({english,search:'?return_to=%2F%23program',responses:{'/auth/status':offer},
   globals:{...globals,addEventListener:(k,fn)=>{events[k]=fn;}}});
  assert.equal(old.nodes.get('registration-email').textContent,offer.email);
  const oldSearch=old.location.search,oldState=old.history.state;
  const count=old.calls.length;
  if(mode==='cached')events.pagehide({persisted:true});
  const translated=mode==='translation';
  const later=translated?offer:{...offer,email:'second@example.test',accountViewId:'b'.repeat(64),registrationContext:'second-registration'};
  const current=await ui({english:!english,globals,search:translated?new URL(old.nodes.get('signin-language').href).search:'?return_to=%2F%23care',
   responses:{'/auth/status':later}});
  assert.equal(current.nodes.get('registration-email').textContent,later.email);
  const responses={'/auth/status':{...later,linked:mode==='linked'}};
  const back=mode==='cached'?old:await ui({english,globals:traversal,search:oldSearch,
   historyState:mode==='missing state'?null:oldState,responses});
  if(mode==='cached'){events.pageshow({persisted:true});await flush();}
  const status=['/auth/status',{accountViewId:later.accountViewId}];
  assert.deepEqual(back.calls.slice(mode==='cached'?count:0).filter(([p])=>p!=='/auth/providers'),translated?[status]:[]);
  assert.deepEqual(back.redirects,[]);
  assert.equal(back.nodes.get('registration-email').textContent,translated?offer.email:'');
  assert.equal(back.nodes.get('email-form').hidden,translated);
  assert.equal(storage.get('dc-account-view-v1'),later.accountViewId);
  if(!translated){
   for(const search of [back.location.search,new URL(back.nodes.get('signin-language').href).search]){
    const params=new URLSearchParams(search);
    assert.equal(params.has('panel'),false);
    assert.equal(params.get('fresh'),'1');
   }
  }
  const visible=JSON.stringify([current.history.state,current.location.search,current.nodes.get('signin-language').href]);
  for(const secret of [later.email,later.accountViewId,later.registrationContext])assert.ok(!visible.includes(secret));
  const forward=await ui({english:!english,globals:traversal,search:current.location.search,
   historyState:current.history.state,responses:{'/auth/status':later}});
  assert.deepEqual(forward.calls.filter(([p])=>p!=='/auth/providers'),[status]);
  assert.equal(forward.nodes.get('registration-email').textContent,later.email);
  assert.equal(forward.nodes.get('new-form').fields.confirmed.checked,false);
 });
}

for(const english of [false,true]){
 for(const stage of ['send','verify','temporary']){
  test('mobile email sign-in continues when history updates fail at '+stage+' '+(english?'EN':'HE'),async()=>{
   const email='mobile@example.test',resumeId='e'.repeat(64),storage=new Map(),signals=[];
   const globals={
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    localStorage:{setItem:(k,v)=>signals.push(v),removeItem(){}}
   };
   const page=await ui({english,globals,isolatedStaging:true,search:'?return_to=%2F%23program',responses:{
    '/auth/send':{sent:true,resumeId,challengeContext:'selected'},
    '/auth/verify':{authenticated:true,linked:true,email}
   }});
   const history=page.history,replace=history.replaceState;
   let blocked=stage!=='verify';
   history.replaceState=function(...args){
    if(blocked){
     if(stage==='temporary')blocked=false;
     throw Object.assign(new Error('history unavailable'),{name:'SecurityError'});
    }
    return replace.apply(this,args);
   };
   page.nodes.get('email-form').fields.email.value=email;
   await page.event('email-form','submit');
   const code=page.nodes.get('code-form');
   assert.equal(code.hidden,false);
   assert.equal(storage.get('dc-email-resume-v1'),resumeId);
   assert.equal(new URL(page.nodes.get('signin-language').href).searchParams.get('fresh'),'1');
   if(stage==='temporary')assert.equal(new URLSearchParams(page.location.search).get('fresh'),'1');
   blocked=stage!=='temporary';
   code.fields.code.value='012345';
   await page.event('code-form','submit');
   assert.deepEqual(page.calls.filter(([p])=>p==='/auth/send'||p==='/auth/verify'),[
    ['/auth/send',{email}],['/auth/verify',{code:'012345',challengeContext:'selected'}]
   ]);
   assert.equal(code.fields.code.value,'');
   assert.equal(storage.has('dc-email-resume-v1'),false);
   assert.deepEqual(signals,['session-changed']);
   assert.deepEqual(page.redirects,['/#program']);
   const state=decodeURIComponent([page.location.search,page.nodes.get('signin-language').href,JSON.stringify([...storage])].join(' '));
   assert.ok(!state.includes(email)&&!state.includes('012345')&&!state.includes('selected'));
  });
 }
 test('mobile email sign-in keeps a cleared field private during a failed history update '+(english?'EN':'HE'),async()=>{
  let finish;
  const page=await ui({english,isolatedStaging:true,responses:{
   '/auth/status':()=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({authenticated:true,linked:true,email:'other@example.test'})});})
  }});
  page.history.replaceState=()=>{throw new Error('history unavailable');};
  const form=page.nodes.get('email-form');
  try{
   form.fields.email.value='edited@example.test';
   await page.event('email-form','change');
   form.fields.email.value='';
   await page.event('email-form','input');
  }finally{finish();await flush();}
  assert.deepEqual(page.redirects,[]);
  assert.equal(form.hidden,false);
  assert.equal(new URL(page.nodes.get('signin-language').href).searchParams.get('fresh'),'1');
  assert.ok(page.calls.every(([p])=>p==='/auth/providers'||p==='/auth/status'));
 });
}

for(const english of [false,true])for(const mode of ['missing','denied','nonfinite','interrupted']){
 test('mobile email resend clock '+mode+' '+(english?'EN':'HE'),async()=>{
  const email='timer@example.test',resumeId='a'.repeat(64);
  let wall=1700000000000,elapsed=250,tick,blocked=mode!=='interrupted';
  const performance=mode==='missing'?{}:{now(){
   if(!blocked)return elapsed;
   if(mode==='nonfinite')return NaN;
   throw Object.assign(new Error('clock blocked'),{name:'SecurityError'});
  }};
  const page=await ui({english,isolatedStaging:true,globals:{performance,Date:{now:()=>wall},setInterval(fn){tick=fn;}},
   responses:{
    '/auth/pending':{pending:true,email,resumeId,challengeContext:'before',resendAt:wall+12500,resendAfterMs:12500},
    '/auth/send':{sent:true,resumeId,challengeContext:'after'},
    '/auth/verify':{authenticated:true,linked:true,email}
   }});
  const timer=()=>page.nodes.get('resend-state').textContent,button=page.nodes.get('resend');
  const code=page.nodes.get('code-form');
  assert.equal(code.hidden,false);
  assert.match(timer(),english?/ 13 seconds$/:/ 13 שניות$/);
  wall+=5000;elapsed+=5000;tick();
  blocked=true;
  wall+=7499;tick();
  assert.match(timer(),english?/ 1 second$/:/ שנייה אחת$/);
  assert.equal(button.disabled,true);
  await page.event('resend');
  assert.equal(page.calls.some(([p])=>p==='/auth/send'),false);
  // A recovered performance clock includes the time already counted
  // on the fallback clock. Do not count those 7499 ms a second time.
  if(mode==='interrupted'){
   blocked=false;elapsed+=7499;tick();
   assert.equal(button.disabled,true);
  }
  wall++;elapsed++;tick();
  assert.equal(button.disabled,false);
  assert.equal(timer(),'');
  await page.event('resend');
  assert.match(timer(),/ 60 /);
  assert.equal(button.disabled,true);
  code.fields.code.value='012345';
  await page.event('code-form','submit');
  assert.deepEqual(page.calls.filter(([p])=>p==='/auth/send'||p==='/auth/verify'),[
   ['/auth/send',{email,challengeContext:'before'}],['/auth/verify',{code:'012345',challengeContext:'after'}]
  ]);
  assert.deepEqual(page.redirects,['/#program']);
 });
}

for(const english of [false,true]){
 for(const blocked of [false,true]){
  test('mobile sign-in fragment keeps the restored email form separate '+(blocked?'when cleanup fails ':'without timing ')+(english?'EN':'HE'),async()=>{
   const email='selected@example.test';
   const globals=blocked?{history:{state:{dcSignInEntry:true},replaceState(){throw new Error('history unavailable');}}}:{};
   const page=await ui({english,isolatedStaging:true,globals,historyState:{dcSignInEntry:true},
    hash:'#email-form',search:'?return_to=%2F%23program',responses:{
     '/auth/status':{authenticated:true,linked:true,email:'other@example.test'},
     '/auth/send':{sent:true,resumeId:'a'.repeat(64),challengeContext:'mine'},
     '/auth/verify':{authenticated:true,linked:true,email}
    }});
   if(!blocked)assert.equal(page.location.hash,'');
   assert.deepEqual(page.calls.map(([path])=>path),['/auth/providers']);
   assert.deepEqual(page.redirects,[]);
   assert.equal(page.nodes.get('email-form').hidden,false);
   page.nodes.get('email-form').fields.email.value=email;
   await page.event('email-form','submit');
   page.nodes.get('code-form').fields.code.value='012345';
   await page.event('code-form','submit');
   assert.deepEqual(page.calls.slice(1),[['/auth/send',{email}],['/auth/verify',{code:'012345',challengeContext:'mine'}]]);
   assert.deepEqual(page.redirects,['/#program']);
  });
 }
 for(const timing of ['absent','back_forward']){
  test('mobile sign-in fragment preserves code ownership through Back and Forward '+timing+' '+(english?'EN':'HE'),async()=>{
   const storage=new Map(),sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
   let sequence=0;
   const globals={sessionStorage,crypto:{getRandomValues:a=>a.fill(++sequence)}};
   async function request(email,resumeId){
    const page=await ui({english,globals,responses:{'/auth/send':{sent:true,resumeId,challengeContext:'sent'}}});
    page.nodes.get('email-form').fields.email.value=email;
    await page.event('email-form','submit');
    return page;
   }
   const email='later@example.test',resumeId='b'.repeat(64);
   const old=await request('first@example.test','a'.repeat(64)),current=await request(email,resumeId);
   if(timing==='back_forward')globals.performance={now:()=>1,getEntriesByType:()=>[{type:timing}]};
   const restore=page=>ui({english,globals,hash:'#code-form',historyState:page.history.state,search:page.location.search,
    responses:{'/auth/pending':{pending:true,resumeId,email,challengeContext:'current',resendAt:0}}});
   const back=await restore(old);
   assert.deepEqual(back.calls.map(([path])=>path),['/auth/providers']);
   assert.equal(back.nodes.get('code-form').hidden,true);
   assert.equal(storage.get('dc-email-resume-v1'),resumeId);
   const forward=await restore(current);
   assert.equal(forward.location.hash,'');
   assert.deepEqual(forward.calls.filter(([p])=>p!=='/auth/providers'),[['/auth/pending',{resumeId}]]);
   assert.equal(forward.nodes.get('code-form').hidden,false);
   assert.equal(forward.nodes.get('code-form').fields.code.value,'');
   assert.deepEqual(forward.redirects,[]);
  });
 }
}

for(const isolatedStaging of [false,true])test('mobile sign-in fragment requires removal of a linking proof before any read '+(isolatedStaging?'LAB':'standard'),async()=>{
 let requests=0;
 const globals={history:{state:null,replaceState(){throw new Error('proof cleanup blocked');}}};
 await assert.rejects(ui({isolatedStaging,globals,incoming:'fixture-proof',responses:{
  '/auth/status':()=>{requests++;},'/auth/providers':()=>{requests++;}
 }}),/proof cleanup blocked/);
 assert.equal(requests,0);
});

for(const english of [false,true])for(const stage of ['startup','code','panel','providers']){
 test('mobile sign-in ignores a read that outlives its deadline '+stage+' '+(english?'EN':'HE'),async()=>{
  const timers=new Map(),resumeId='a'.repeat(64),accountViewId='b'.repeat(64);
  const storage=new Map([['dc-email-resume-v1',resumeId],['dc-account-view-v1',accountViewId]]);
  const globals={
   sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);}
  };
  const providers=stage==='providers',code=stage==='code',panel=stage==='panel';
  const path=providers?'/auth/providers':code?'/auth/pending':'/auth/status';
  const search=code?'?fresh=1':panel?'?panel=1':'';
  const retry=providers?'retry-providers':'retry-signin';
  const email='mobile@example.test';
  const pending={pending:true,resumeId,challengeContext:'current',email,resendAt:0};
  const session={authenticated:true,linked:true,accountViewId,email};
  let finish,signal;
  const responses={[path]:init=>{
   signal=init.signal;
   // Simulate a transport or response reader that ignores cancellation.
   if(stage==='startup')return new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>session});});
   return {ok:true,json:()=>new Promise(resolve=>{
    finish=()=>resolve(providers?{google:false,apple:true}:code?{...pending,challengeContext:'late'}:session);
   })};
  }};
  const page=await ui({english,globals,search,responses,isolatedStaging:true});
  const node=id=>page.nodes.get(id),reads=()=>page.calls.filter(([p])=>p===path);
  assert.equal(timers.size,1);
  const [[expire,ms]]=timers;
  assert.equal(ms,providers?15000:20000);
  expire();await flush();
  assert.equal(signal.aborted,true);
  assert.equal(node(retry).hidden,false);
  assert.equal(node(retry).disabled,false);
  assert.equal(timers.size,0);
  assert.equal(reads().length,1);
  assert.deepEqual(page.redirects,[]);
  responses[path]=providers?{google:true,apple:false}:code?pending:{status:401};
  await page.event(retry);
  assert.equal(reads().length,2);
  assert.deepEqual(reads()[1],[path,code?{resumeId}:panel?{accountViewId}:{}]);
  const count=page.calls.length;
  finish();await flush();
  assert.equal(page.calls.length,count);
  assert.deepEqual(page.redirects,[]);
  assert.equal(node('account').hidden,true);
  assert.equal(node('code-form').hidden,!code);
  assert.ok(page.calls.every(([p])=>['/auth/providers','/auth/pending','/auth/status'].includes(p)));
  if(providers){
   assert.equal(node('oauth-google').disabled,false);
   assert.equal(node('oauth-apple').disabled,true);
  }
  if(code){
   responses['/auth/verify']={authenticated:true,linked:true,email};
   node('code-form').fields.code.value='001234';
   await page.event('code-form','submit');
   assert.deepEqual(page.calls.slice(count),[['/auth/verify',{code:'001234',challengeContext:'current'}]]);
   assert.deepEqual(page.redirects,['/#program']);
  }
 });
}

test('mobile sign-in read deadline does not release a pending cookie write',async()=>{
 const timers=new Map(),globals={
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);}
 };
 let finish,signal;
 const page=await ui({globals,isolatedStaging:true,responses:{
  '/auth/send':init=>{
   signal=init.signal;
   return new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({sent:true,challengeContext:'only'})});});
  }
 }});
 await page.event('email-form','submit');
 const [[expire,ms]]=timers;
 assert.equal(ms,30000);
 expire();await flush();
 assert.equal(signal.aborted,true);
 assert.equal(page.nodes.get('send-code').disabled,true);
 await page.event('email-form','submit');
 finish();await flush();
 assert.equal(page.calls.filter(([p])=>p==='/auth/send').length,1);
 // The headers have finally arrived. The expired response must not
 // supply a challenge. Let the user check the pending request instead.
 assert.equal(page.nodes.get('code-form').hidden,true);
 assert.equal(page.nodes.get('retry-signin').hidden,false);
 assert.equal(page.nodes.get('retry-signin').disabled,false);
 assert.equal(timers.size,0);
});

for(const english of [false,true])for(const restriction of ['read','write','ignored']){
 const denied=()=>{throw Object.assign(new Error('history unavailable'),{name:'SecurityError'});};
 const history={get state(){if(restriction==='read')denied();return null;},
  replaceState(){if(restriction!=='ignored')denied();}};
 test('unidentified mobile history entry avoids shared sign-in '+restriction+' '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const globals={history,sessionStorage,performance:{getEntriesByType:()=>[]}};
  const email='local@example.test',resumeId='e'.repeat(64),search='?return_to=%2F%23program';
  const responses={
   '/auth/status':{authenticated:true,linked:true,email:'other@example.test'},
   '/auth/providers':{google:true,apple:false},
   '/auth/send':{sent:true,resumeId,challengeContext:'mine'},
   '/auth/verify':{authenticated:true,linked:true,email}
  };
  // The earlier form had no way to mark itself before silent autofill.
  const first=await ui({english,globals:{...globals,performance:{navigation:{type:0}}},search});
  first.nodes.get('email-form').fields.email.value=email;
  const later='d'.repeat(64);
  storage.set('dc-email-resume-v1',later);
  const back=await ui({english,globals,search,responses});
  assert.deepEqual(back.redirects,[]);
  assert.deepEqual(back.calls,[['/auth/providers',{}]]);
  assert.equal(back.nodes.get('oauth-google').disabled,false);
  assert.equal(back.nodes.get('email-form').hidden,false);
  assert.equal(storage.get('dc-email-resume-v1'),later);
  const link=new URL(back.nodes.get('signin-language').href);
  assert.equal(link.searchParams.get('fresh'),'1');
  assert.equal(link.searchParams.get('entry'),'1');
  assert.ok(!link.href.includes(later));
  back.nodes.get('email-form').fields.email.value=email;
  await back.event('email-form','submit');
  assert.equal(storage.get('dc-email-resume-v1'),resumeId);
  back.nodes.get('code-form').fields.code.value='001234';
  await back.event('code-form','submit');
  assert.deepEqual(back.calls.slice(1),[['/auth/send',{email}],['/auth/verify',{code:'001234',challengeContext:'mine'}]]);
  assert.deepEqual(back.redirects,['/#program']);
  assert.equal(storage.has('dc-email-resume-v1'),false);
  assert.ok(!JSON.stringify([...storage]).includes(email));
 });
 test('unidentified mobile history entry with known navigation '+restriction+' '+(english?'EN':'HE'),async()=>{
  const page=await ui({english,globals:{history,performance:{getEntriesByType:()=>[{type:'navigate'}]}},
   responses:{'/auth/status':{authenticated:true,linked:true,email:'local@example.test'}}});
  assert.deepEqual(page.redirects,['/#program']);
  assert.deepEqual(page.calls,[['/auth/providers',{}],['/auth/status',{}]]);
 });
}

for(const english of [false,true])for(const action of ['verify','provider','switch'])for(const back of [false,true]){
 test('mobile sign-in during delayed lease release '+action+' Back='+back+' '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),events={},signals=[],email='first@example.test',url='https://auth.example.test/authorize';
  let active,hold=false,finish;
  const globals={
   crypto:globalThis.crypto,
   addEventListener(name,fn){events[name]=fn;},
   sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   BroadcastChannel:class{postMessage(value){signals.push(value);}close(){}},
   indexedDB:{open(){
    const req={result:{version:1,close(){},transaction(){
     const read={result:active},store={get:()=>read,put(value){active=value;},delete(){active=undefined;}};
     const tx={objectStore:()=>store};
     queueMicrotask(()=>{
      read.onsuccess();
      if(hold&&read.result)finish=()=>tx.oncomplete();
      else tx.oncomplete();
     });
     return tx;
    }}};
    queueMicrotask(()=>req.onsuccess());
    return req;
   }}
  };
  const page=await ui({english,globals,isolatedStaging:true,responses:{
   '/auth/status':action==='switch'?{authenticated:true,linked:false,email,registrationContext:'current'}:{status:401},
   '/auth/providers':{google:true,apple:false},'/auth/oauth/start':{url},
   '/auth/send':{sent:true,challengeContext:'mine',resumeId:'a'.repeat(64)},
   '/auth/verify':{authenticated:true,linked:true,email},'/auth/logout':{signedOut:true}
  }});
  if(action==='verify'){
   page.nodes.get('email-form').fields.email.value=email;
   await page.event('email-form','submit');
   page.nodes.get('code-form').fields.code.value='001234';
  }
  hold=true;
  if(action==='verify')await page.event('code-form','submit');
  else await page.event(action==='switch'?'account-signout':'oauth-google');
  const path={verify:'/auth/verify',provider:'/auth/oauth/start',switch:'/auth/logout'}[action];
  assert.equal(page.calls.at(-1)[0],path);
  assert.equal(typeof finish,'function');
  assert.deepEqual(page.redirects,[]);
  const count=page.calls.length,marker='b'.repeat(64),key='dc-email-resume-v1';
  const fresh='/auth/signin?lang='+(english?'en':'he')+'&return_to=%2F%23program&fresh=1';
  if(back){
   events.pagehide({persisted:true});
   // A newer page in this tab requested a different code before Back.
   storage.set(key,marker);
   events.pageshow({persisted:true});
  }
  finish();await flush();
  assert.equal(storage.get(key),back?marker:undefined);
  assert.deepEqual(page.redirects,[back?fresh+'&entry=1':{verify:'/#program',provider:url,switch:fresh}[action]]);
  assert.equal(page.calls.length,count);
  assert.deepEqual(signals,{verify:['session-changed'],provider:[],switch:['signed-out']}[action]);
 });
}

for(const english of [false,true])for(const entry of ['reload','second Back'])for(const owner of ['same','replaced','cleared']){
 test('mobile traversal during pending code recovery '+entry+' '+owner+' '+(english?'EN':'HE'),async()=>{
  const resumeId='a'.repeat(64),key='dc-email-resume-v1',events={},storage=new Map();
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   addEventListener:(name,fn)=>{events[name]=fn;}};
  let finish,signal;
  const stalled=init=>{
   signal=init.signal;
   return {ok:true,json:()=>new Promise(resolve=>{finish=resolve;})};
  };
  const responses={'/auth/send':{sent:true,challengeContext:'first',resumeId}};
  if(entry==='reload'){
   storage.set(key,resumeId);
   responses['/auth/pending']=stalled;
  }
  const page=await ui({english,globals,responses,search:entry==='reload'?'?fresh=1':''});
  const node=id=>page.nodes.get(id),code=node('code-form').fields.code;
  const hide=()=>events.pagehide({persisted:true}),show=()=>events.pageshow({persisted:true});
  if(entry==='second Back'){
   await page.event('email-form','submit');
   code.value='001234';
   responses['/auth/pending']=stalled;
   hide();show();await flush();
  }
  assert.deepEqual(page.calls.at(-1),['/auth/pending',{resumeId}]);
  assert.equal(signal.aborted,false);
  const count=page.calls.length;
  hide();
  if(owner==='replaced')storage.set(key,'b'.repeat(64));
  if(owner==='cleared')storage.delete(key);
  const expected=storage.get(key);
  responses['/auth/pending']={pending:true,resumeId,email:'new@example.test',challengeContext:'latest',resendAt:0};
  show();await flush();
  // A stale negative body must not discard this or a later request.
  finish({pending:false});await flush();
  assert.deepEqual(page.redirects,[]);
  assert.equal(signal.aborted,true);
  assert.equal(storage.get(key),expected);
  assert.deepEqual(page.calls.slice(count),owner==='same'?[['/auth/pending',{resumeId}]]:[]);
  assert.equal(node('retry-signin').hidden,true);
  assert.equal(node('return-signin').hidden,true);
  assert.equal(node('code-form').hidden,owner!=='same');
  assert.equal(node('email-form').hidden,owner==='same');
  assert.equal(code.value,'');
  assert.equal(node('send-code').disabled,false);
  if(owner==='same'){
   code.value='007766';
   await page.event('code-form','submit');
   assert.deepEqual(page.calls.at(-1),['/auth/verify',{code:'007766',challengeContext:'latest'}]);
  }
 });
}

for(const english of [false,true])for(const outcome of ['retry','restart','replaced','cleared','replaced before retry','replaced before restart']){
 test('offline code recovery keeps an explicit choice after Back '+outcome+' '+(english?'EN':'HE'),async()=>{
  const key='dc-email-resume-v1',resumeId='a'.repeat(64),other='b'.repeat(64);
  const storage=new Map([[key,resumeId]]),events={};
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   addEventListener:(name,fn)=>{events[name]=fn;}};
  const responses={'/auth/pending':()=>{throw Error('offline');}};
  const page=await ui({english,isolatedStaging:true,globals,responses,search:'?fresh=1'});
  const node=id=>page.nodes.get(id),check=['/auth/pending',{resumeId}];
  const failure=node('message').textContent;
  assert.ok(failure);
  assert.deepEqual(page.calls.at(-1),check);
  const count=page.calls.length;
  const back=async()=>{
   events.pagehide({persisted:true});
   if(outcome==='cleared')storage.delete(key);
   if(outcome==='replaced')storage.set(key,other);
   events.pageshow({persisted:true});await flush();
  };
  responses['/auth/pending']={pending:true,resumeId,email:'first@example.test',challengeContext:'current',resendAt:0};
  if(!outcome.includes('before'))await back();
  assert.deepEqual(page.calls.slice(count),[]);
  assert.deepEqual(page.redirects,[]);
  assert.equal(node('code-form').hidden,true);
  if(outcome==='retry'||outcome==='restart'){
   assert.equal(node('message').textContent,failure);
   assert.equal(node('email-form').hidden,true);
   for(const id of ['retry-signin','return-signin']){
    assert.equal(node(id).hidden,false);
    assert.equal(node(id).disabled,false);
   }
  }
  if(outcome==='retry'){
   await page.event('retry-signin');
   assert.deepEqual(page.calls.slice(count),[check]);
   assert.equal(node('code-form').hidden,false);
   assert.equal(node('code-form').fields.code.value,'');
   await back();
   assert.deepEqual(page.calls.slice(count),[check,check]);
   assert.equal(node('code-form').hidden,false);
   assert.equal(node('retry-signin').hidden,true);
   return;
  }
  if(outcome==='restart'){
   await page.event('return-signin');
   assert.equal(storage.has(key),false);
   storage.set(key,resumeId);
   await back();
  }
  if(outcome.includes('before')){
   storage.set(key,other);
   await page.event(outcome.endsWith('retry')?'retry-signin':'return-signin');
  }
  assert.equal(node('retry-signin').hidden,true);
  assert.equal(node('return-signin').hidden,true);
  assert.equal(node('email-form').hidden,false);
  assert.equal(node('email-form').fields.email.value,'');
  assert.equal(storage.get(key),outcome==='cleared'?undefined:outcome==='restart'?resumeId:other);
  assert.deepEqual(page.calls.slice(count),[]);
 });
}

for(const english of [false,true])for(const result of ['expired','pending','error']){
 test('offline retry ignores a superseded code check on '+result+' '+(english?'EN':'HE'),async()=>{
  const key='dc-email-resume-v1',resumeId='a'.repeat(64),other='b'.repeat(64);
  const storage=new Map([[key,resumeId]]);
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  const responses={'/auth/pending':{status:503}};
  const page=await ui({english,isolatedStaging:true,globals,responses,search:'?fresh=1'});
  let settle;
  responses['/auth/pending']=()=>new Promise((resolve,reject)=>{
   settle=()=>result==='error'?reject(Error('offline')):resolve({ok:true,json:async()=>result==='expired'?{pending:false}:
    {pending:true,resumeId,email:'first@example.test',challengeContext:'old',resendAt:0}});
  });
  const count=page.calls.length;
  await page.event('retry-signin');
  storage.set(key,other);
  settle();await flush();
  assert.deepEqual(page.calls.slice(count),[['/auth/pending',{resumeId}]]);
  assert.deepEqual(page.redirects,[]);
  assert.equal(storage.get(key),other);
  assert.equal(page.nodes.get('code-form').hidden,true);
  assert.equal(page.nodes.get('retry-signin').hidden,true);
  assert.equal(page.nodes.get('email-form').hidden,false);
  assert.equal(new URLSearchParams(page.location.search).get('entry'),'1');
 });
}

for(const english of [false,true])for(const outcome of ['expired','replaced','offline restart','expired on retry','still valid']){
 test('Back to account panel preserves later email code for Forward '+outcome+' '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),key='dc-email-resume-v1',view='dc-email-view-v1';
  let tag=0;
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   crypto:{getRandomValues:a=>a.fill(++tag)}};
  const accountViewId='a'.repeat(64),resumeId='b'.repeat(64),email='later@example.test';
  const panel={authenticated:true,linked:false,accountViewId,email:'first@example.test',canRegister:true,registrationContext:'first'};
  const old=await ui({english,globals,responses:{'/auth/status':panel}});
  assert.equal(old.nodes.get('registration-email').textContent,panel.email);
  // A separate visit after session expiry sends a code in the same tab.
  const current=await ui({english,globals,responses:{'/auth/send':{sent:true,resumeId,challengeContext:'later'}}});
  current.nodes.get('email-form').fields.email.value=email;
  await current.event('email-form','submit');
  const currentView=storage.get(view);
  assert.ok(currentView);
  const traversal={...globals,performance:{getEntriesByType:()=>[{type:'back_forward'}]}};
  const responses={'/auth/status':outcome==='still valid'?panel:{status:outcome==='expired'?401:outcome==='replaced'?412:503}};
  const back=await ui({english,globals:traversal,historyState:old.history.state,search:old.location.search,responses});
  const node=id=>back.nodes.get(id),check=['/auth/status',{accountViewId}];
  if(outcome==='expired on retry'){
   responses['/auth/status']={status:401};
   await back.event('retry-signin');
  }
  assert.deepEqual(back.calls.filter(([p])=>p!=='/auth/providers'),outcome==='expired on retry'?[check,check]:[check]);
  assert.deepEqual(back.redirects,[]);
  if(outcome==='still valid')assert.equal(node('registration-email').textContent,panel.email);
  else{
   assert.equal(node('registration-email').textContent,'');
   assert.equal(node('return-signin').hidden,false);
   assert.equal(storage.get(key),resumeId);
   if(outcome!=='offline restart'){
    assert.equal(new URL(node('signin-language').href).searchParams.get('entry'),'1');
   }
   await back.event('return-signin');
   assert.equal(node('email-form').hidden,false);
   assert.equal(node('email-form').fields.email.value,'');
   assert.equal(node('code-form').hidden,true);
   assert.equal(storage.has('dc-account-view-v1'),false);
   for(const search of [back.location.search,new URL(node('signin-language').href).search]){
    const params=new URLSearchParams(search);
    assert.equal(params.get('entry'),'1');
    assert.equal(params.get('fresh'),'1');
    assert.equal(params.has('panel'),false);
   }
   const translated=await ui({english:!english,globals,search:new URL(node('signin-language').href).search});
   assert.deepEqual(translated.calls.map(([p])=>p),['/auth/providers']);
  }
  assert.equal(storage.get(key),resumeId);
  assert.equal(storage.get(view),currentView);
  const forward=await ui({english,globals:traversal,historyState:current.history.state,search:current.location.search,
   responses:{'/auth/pending':{pending:true,resumeId,email,challengeContext:'confirmed',resendAt:0}}});
  assert.deepEqual(forward.calls.filter(([p])=>p!=='/auth/providers'),[['/auth/pending',{resumeId}]]);
  assert.equal(forward.nodes.get('code-form').hidden,false);
  assert.equal(forward.nodes.get('code-form').fields.code.value,'');
  assert.deepEqual(forward.redirects,[]);
 });
}

for(const english of [false,true])for(const issue of ['cancelled','failed','missing'])for(const timing of ['modern','legacy','absent']){
 test('Back to a provider error leaves later email and language choices alone '+issue+' '+timing+' '+(english?'EN':'HE'),async()=>{
  const storage=new Map(),key='dc-email-resume-v1',locale='dc-oauth-language-v1';
  const globals={sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
   crypto:{getRandomValues:a=>a.fill(1)}};
  // History writes failed on the first visit, so Back still has oauth_error.
  const history={state:null,replaceState(){throw new Error('history unavailable');}};
  const search='?lang='+(english?'en':'he')+'&oauth_error='+issue;
  const old=await ui({english,search,globals:{...globals,history,performance:{navigation:{type:0}}}});
  assert.equal(old.location.search,search);
  const resumeId='e'.repeat(64),email='later@example.test';
  const current=await ui({english,globals,responses:{'/auth/send':{sent:true,resumeId,challengeContext:'later'}}});
  current.nodes.get('email-form').fields.email.value=email;
  await current.event('email-form','submit');
  storage.set(locale,'en');
  const performance=timing==='modern'?{getEntriesByType:()=>[{type:'back_forward'}]}:timing==='legacy'?{navigation:{type:2}}:{};
  const responses={'/auth/pending':{pending:true,resumeId,email,challengeContext:'later',resendAt:0}};
  const back=await ui({english,search,globals:{...globals,history,performance},responses});
  assert.deepEqual(back.redirects,[]);
  assert.deepEqual(back.calls,[['/auth/providers',{}]]);
  assert.equal(back.nodes.get('email-form').hidden,false);
  assert.equal(back.nodes.get('code-form').hidden,true);
  assert.equal(storage.get(key),resumeId);
  assert.equal(storage.get(locale),'en');
  const link=new URL(back.nodes.get('signin-language').href);
  assert.equal(link.searchParams.get('entry'),'1');
  const translated=await ui({english:!english,globals,search:link.search,responses});
  assert.deepEqual(translated.calls,[['/auth/providers',{}]]);
  const forward=await ui({english,globals:{...globals,performance},historyState:current.history.state,search:current.location.search,responses});
  assert.deepEqual(forward.calls.filter(([p])=>p!=='/auth/providers'),[['/auth/pending',{resumeId}]]);
  assert.equal(forward.nodes.get('code-form').hidden,false);
  assert.equal(forward.nodes.get('code-form').fields.code.value,'');
 });
}

for(const english of [false,true])for(const stage of ['fetch','body'])for(const result of ['saved','pending','replaced']){
 test('mobile registration deadline ignores late '+stage+' after '+result+' recheck '+(english?'EN':'HE'),async()=>{
  const timers=new Map(),events=[];
  const globals={
   setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
   BroadcastChannel:class{postMessage(value){events.push(value);}close(){}}
  };
  const offer={authenticated:true,linked:false,canRegister:true,email:'mobile@example.test',registrationContext:'original'};
  let finish,signal;
  const responses={'/auth/status':offer,'/auth/register':init=>{
   signal=init.signal;
   // Some mobile transports finish even after the AbortSignal fires.
   const late=new Promise(resolve=>{finish=resolve;});
   return stage==='fetch'?late:{ok:true,json:()=>late};
  }};
  const page=await ui({english,globals,responses,isolatedStaging:true});
  const node=id=>page.nodes.get(id),consent=node('new-form').fields.confirmed;
  consent.checked=true;
  await page.event('new-form','submit');
  assert.equal(timers.size,1);
  const [[expire,ms]]=timers;
  assert.equal(ms,20000);
  assert.equal(node('retry-signin').hidden,true);
  expire();await flush();
  assert.equal(signal.aborted,true);
  assert.equal(node('retry-signin').hidden,false,'offer a status check even if abort is ignored');
  assert.equal(node('retry-signin').disabled,false);
  assert.match(node('message').textContent,english?/Registration was not confirmed/:/לא התקבל אישור הרשמה/);
  assert.equal(node('account').hidden,true);
  assert.equal(node('registration-email').textContent,'');
  assert.equal(consent.checked,false);
  assert.deepEqual(events,[]);
  assert.deepEqual(page.redirects,[]);
  assert.equal(page.calls.filter(([p])=>p==='/auth/status').length,1);
  responses['/auth/status']=result==='replaced'?{status:412}:{...offer,registrationMatched:true,linked:result==='saved'};
  await page.event('retry-signin');
  const message=node('message').textContent;
  assert.deepEqual(page.redirects,result==='saved'?['/#program']:[]);
  finish(stage==='fetch'?{ok:true,json:async()=>({linked:true})}:{linked:true});
  await flush();
  assert.deepEqual(page.calls.filter(([p])=>p!=='/auth/providers'),[
   ['/auth/status',{}],['/auth/register',{confirmed:true,registrationContext:'original'}],
   ['/auth/status',{registrationContext:'original'}]
  ]);
  assert.equal(node('message').textContent,message);
  assert.equal(node('account').hidden,result!=='pending');
  assert.equal(node('return-signin').hidden,result!=='replaced');
  assert.equal(consent.checked,false);
  assert.deepEqual(events,result==='saved'?['session-changed']:[]);
  assert.deepEqual(page.redirects,result==='saved'?['/#program']:[]);
  assert.equal(timers.size,0);
 });
}

for(const english of [false,true])for(const action of ['send','verify','provider','logout','start','inspect']){
 test('mobile sign-in ignores a stalled response body after headers '+action+' '+(english?'EN':'HE'),async()=>{
  const timers=new Map(),events=[],email='new@example.test',resumeId='b'.repeat(64);
  const globals={
   setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
   BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}
  };
  const path={send:'/auth/send',verify:'/auth/verify',provider:'/auth/oauth/start',logout:'/auth/logout',start:'/auth/link/start',inspect:'/auth/link/inspect'}[action];
  const linking=action==='start'||action==='inspect';
  const responses={
   '/auth/providers':{google:true,apple:true},
   '/auth/status':linking?{authenticated:true,linked:false,email,registrationContext:'current',linkingReady:true}:{status:401},
   '/auth/send':{sent:true,resumeId,challengeContext:'own'}
  };
  let finish,signal;
  responses[path]=init=>{
   signal=init.signal;
   return {ok:true,json:()=>new Promise(resolve=>{
    finish=()=>resolve({
     send:{sent:true,resumeId,challengeContext:'late'},verify:{authenticated:true,linked:true},
     provider:{url:'https://provider.example.test/'},logout:{signedOut:true},
     start:{handoffUrl:'https://old.example.test/connect#request=synthetic'},
     inspect:{existingEmail:'old@example.test',signInEmail:email}
    }[action]);
   })};
  };
  const f=await ui({english,globals,responses,signout:action==='logout',isolatedStaging:!linking,incoming:action==='inspect'?'proof':''});
  const node=id=>f.nodes.get(id);
  if(action==='send'||action==='verify')await f.event('email-form','submit');
  if(action==='verify'){
   node('code-form').fields.code.value='012345';
   await f.event('code-form','submit');
  }
  if(action==='provider')await f.event('oauth-google');
  if(action==='logout'||action==='start')await f.event(action);
  const control=node(action==='logout'?'logout':linking?'start':'send-code');
  assert.equal(typeof finish,'function');
  assert.equal(control.disabled,true);
  assert.equal(timers.size,1);
  const [[expire,ms]]=timers;
  assert.equal(ms,action==='provider'?15000:['send','verify'].includes(action)?30000:20000);
  const count=f.calls.length;
  expire();await flush();
  assert.equal(signal.aborted,true);
  assert.equal(control.disabled,false);
  assert.equal(timers.size,0);
  assert.equal(f.calls.length,count);
  if(action==='verify'||action==='send'){
   assert.equal(node('retry-signin').hidden,false);
   responses['/auth/pending']=action==='verify'?{pending:false}:{pending:true,email,resumeId,challengeContext:'current',resendAt:0};
   responses['/auth/status']={authenticated:true,linked:true,email:'other@example.test'};
   await f.event('retry-signin');
   assert.deepEqual(f.calls.slice(count),action==='verify'?
    [['/auth/pending',{resumeId,email}],['/auth/status',{}]]:[['/auth/pending',{email}]]);
  }else assert.ok(node(action==='provider'?'oauth-status':'message').textContent);
  const checked=f.calls.length;
  finish();await flush();
  assert.equal(f.calls.length,checked);
  assert.equal(f.calls.filter(([p])=>p===path).length,1);
  assert.deepEqual(f.redirects,[]);
  assert.deepEqual(events,[]);
  if(action==='verify')assert.equal(node('return-signin').hidden,false);
  if(action==='inspect'){
   assert.equal(node('review').hidden,true);
   assert.equal(node('existing-email').textContent,'');
  }
  if(action==='send'){
   assert.equal(node('code-form').hidden,false);
   responses['/auth/verify']={status:401};
   node('code-form').fields.code.value='012345';
   await f.event('code-form','submit');
   assert.deepEqual(f.calls.at(-1),['/auth/verify',{code:'012345',challengeContext:'current'}]);
  }
 });
}

for(const lang of ['he','en'])for(const stage of ['body','headers','success']){
 test('mobile OAuth completion with delayed '+stage+' '+lang,async()=>{
  const html=await oauthCompletion('fixture','/#program',lang==='en').text();
  const timers=new Map(),calls=[],events=[],redirects=[],origin='https://test.local';
  let locked=false,signal,finishHeaders,finishBody,reads=0;
  const location={origin,pathname:'/auth/oauth/callback',search:'?code=synthetic',replace(url){redirects.push(url);}};
  new vm.Script(script(html)).runInNewContext({
   URL,URLSearchParams,AbortController,location,
   history:{replaceState(state,title,path){location.search=new URL(path,origin).search;}},
   navigator:{locks:{async request(name,options,run){
    locked=true;
    try{return await run({name});}finally{locked=false;}
   }}},
   BroadcastChannel:class{postMessage(data){events.push(data);}close(){}},
   setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
   async fetch(path,init){
    signal=init.signal;
    calls.push([path,JSON.parse(init.body),location.search]);
    if(stage==='headers')await new Promise(resolve=>{finishHeaders=resolve;});
    return {ok:true,async json(){
     reads++;
     if(stage==='body')await new Promise(resolve=>{finishBody=resolve;});
     return {destination:'/#program'};
    }};
   }
  });
  await flush();
  if(stage!=='success'){
   assert.equal(locked,true);
   assert.equal(reads,stage==='body'?1:0);
   const [[expire,ms]]=timers;
   assert.equal(ms,30000);
   expire();await flush();
   assert.equal(signal.aborted,true);
   if(stage==='headers'){
    // A cookie write may still arrive until fetch settles.
    assert.equal(locked,true);
    assert.deepEqual(redirects,[]);
    finishHeaders();await flush();
    assert.equal(reads,0);
   }
   assert.equal(locked,false);
   assert.deepEqual(redirects,[origin+'/auth/signin?lang='+lang+'&return_to=%2F%23program&oauth_error=failed']);
   finishBody?.();await flush();
   assert.equal(redirects.length,1);
   assert.deepEqual(events,[]);
  }else{
   assert.deepEqual(redirects,[origin+'/#program']);
   assert.deepEqual(events,['session-changed']);
  }
  assert.equal(locked,false);
  assert.equal(timers.size,0);
  assert.deepEqual(calls,[['/auth/oauth/complete',{context:'fixture',code:'synthetic'},'']]);
 });
}

for(const lang of ['he','en'])for(const stage of ['claim','headers','body','release']){
 test('mobile OAuth completion leaves during '+stage+' '+lang,async()=>{
  const html=await oauthCompletion('fixture','/#program',lang==='en').text();
  const origin='https://test.local',events={},calls=[],redirects=[],signals=[],timers=new Set();
  const location={origin,pathname:'/auth/oauth/callback',search:'?code=synthetic',replace(url){redirects.push(url);}};
  let active,finish,signal,closed=false,language=lang;
  new vm.Script(script(html)).runInNewContext({
   URL,URLSearchParams,AbortController,location,crypto:globalThis.crypto,
   addEventListener(name,fn){events[name]=fn;},
   history:{replaceState(state,title,path){location.search=new URL(path,origin).search;}},
   sessionStorage:{removeItem(){language=null;}},
   BroadcastChannel:class{postMessage(data){signals.push(data);}close(){}},
   setTimeout(fn){timers.add(fn);return fn;},clearTimeout(fn){timers.delete(fn);},
   indexedDB:{open(){
    const req={result:{version:1,close(){closed=true;},transaction(){
     const read={result:active},store={get:()=>read,put(value){active=value;},delete(){active=undefined;}};
     const tx={objectStore:()=>store};
     queueMicrotask(()=>{
      read.onsuccess();
      if(stage===(read.result?'release':'claim'))finish=()=>tx.oncomplete();
      else tx.oncomplete();
     });
     return tx;
    }}};
    queueMicrotask(()=>req.onsuccess());
    return req;
   }},
   async fetch(path,init){
    signal=init.signal;
    calls.push(path);
    if(stage==='headers')await new Promise(resolve=>{finish=resolve;});
    return {ok:true,async json(){
     if(stage==='body')await new Promise(resolve=>{finish=resolve;});
     return {destination:'/#program'};
    }};
   }
  });
  await flush();
  assert.equal(location.search,'');
  assert.equal(typeof finish,'function');
  assert.deepEqual(redirects,[]);
  events.pagehide?.({persisted:true});
  language='newer';
  await flush();
  if(stage==='headers')assert.equal(closed,false);
  if(stage==='body')assert.equal(closed,true);
  finish();await flush();
  assert.deepEqual(calls,stage==='claim'?[]:['/auth/oauth/complete']);
  assert.deepEqual(redirects,[]);
  assert.equal(language,'newer');
  assert.deepEqual(signals,stage==='release'?['session-changed']:[]);
  if(stage==='headers'||stage==='body')assert.equal(signal.aborted,true);
  assert.equal(active,undefined);
  assert.equal(closed,true);
  assert.equal(timers.size,0);
  events.pageshow({persisted:true});
  await flush();
  assert.deepEqual(redirects,[origin+'/auth/signin?lang='+lang+'&return_to=%2F%23program&fresh=1&entry=1']);
  assert.equal(calls.length,stage==='claim'?0:1);
 });
}

for(const english of [false,true]){
 const email='new@example.test',offer={authenticated:true,linked:false,email,registrationContext:'original',linkingReady:true};
 const inspection={existingEmail:'old@example.test',signInEmail:email};
 for(const stage of ['fetch','body','incomplete','unavailable'])for(const result of ['saved','pending','replaced']){
  test('mobile account link recovery '+stage+' then '+result+' '+(english?'EN':'HE'),async()=>{
   const timers=new Map(),events=[];
   const globals={
    setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
    BroadcastChannel:class{postMessage(value){events.push(value);}close(){}}
   };
   let finish,signal;
   const responses={'/auth/status':offer,'/auth/link/inspect':inspection,'/auth/link':init=>{
    if(stage==='incomplete')return {ok:true,json:async()=>({})};
    if(stage==='unavailable')return {ok:false,status:503};
    signal=init.signal;
    const late=new Promise(resolve=>{finish=resolve;});
    return stage==='fetch'?late:{ok:true,json:()=>late};
   }};
   const page=await ui({english,globals,incoming:'fixture-proof',responses});
   const node=id=>page.nodes.get(id),consent=node('link-form').fields.confirmed;
   assert.equal(node('review').hidden,false);
   consent.checked=true;
   await page.event('link-form','submit');
   if(finish){
    assert.equal(timers.size,1);
    const [[expire,ms]]=timers;
    assert.equal(ms,20000);
    expire();await flush();
    assert.equal(signal.aborted,true);
   }
   assert.equal(node('review').hidden,true);
   assert.equal(node('existing-email').textContent+node('destination-email').textContent,'');
   assert.equal(consent.checked,false);
   assert.equal(node('retry-signin').hidden,false);
   assert.equal(node('retry-signin').disabled,false);
   assert.match(node('message').textContent,english?/connection was not confirmed/:/לא התקבל אישור לחיבור/);
   assert.deepEqual(events,[]);
   assert.deepEqual(page.redirects,[]);
   const count=page.calls.length;
   consent.checked=true;
   await page.event('link-form','submit');
   assert.equal(page.calls.length,count);
   // Even an authenticated reply without the original session match is inconclusive.
   responses['/auth/status']={authenticated:true,linked:true,email:'other@example.test'};
   await page.event('retry-signin');
   assert.deepEqual(page.redirects,[]);
   assert.equal(node('retry-signin').hidden,false);
   responses['/auth/status']=result==='replaced'?{status:412}:{...offer,registrationMatched:true,linked:result==='saved'};
   await page.event('retry-signin');
   finish?.(stage==='fetch'?{ok:true,json:async()=>({linked:true})}:{linked:true});
   await flush();
   assert.deepEqual(page.calls.slice(count),Array(2).fill(['/auth/status',{registrationContext:'original'}]));
   assert.equal(page.calls.filter(([p])=>p==='/auth/link').length,1);
   assert.equal(page.calls.filter(([p])=>p==='/auth/link/inspect').length,1);
   assert.deepEqual(events,result==='saved'?['session-changed']:[]);
   assert.deepEqual(page.redirects,result==='saved'?['/#program']:[]);
   assert.equal(node('account').hidden,result!=='pending');
   assert.equal(node('return-signin').hidden,result!=='replaced');
   assert.equal(timers.size,0);
  });
 }
 for(const [name,info] of [['missing',{}],['empty',{...inspection,existingEmail:' '}],['different',{...inspection,signInEmail:'other@example.test'}]]){
  test('mobile account link review rejects '+name+' identity '+(english?'EN':'HE'),async()=>{
   const page=await ui({english,incoming:'fixture-proof',responses:{'/auth/status':offer,'/auth/link/inspect':info}});
   assert.equal(page.nodes.get('review').hidden,true);
   assert.equal(page.nodes.get('existing-email').textContent+page.nodes.get('destination-email').textContent,'');
   assert.equal(page.nodes.get('restart').hidden,false);
   page.nodes.get('link-form').fields.confirmed.checked=true;
   await page.event('link-form','submit');
   assert.equal(page.calls.some(([p])=>p==='/auth/link'),false);
  });
 }
}

for(const english of [false,true])test('mobile account link recovery without a scoped offer '+(english?'EN':'HE'),async()=>{
 const email='new@example.test';
 const page=await ui({english,incoming:'fixture-proof',responses:{
  '/auth/status':{authenticated:true,linked:false,email,linkingReady:true},
  '/auth/link/inspect':{existingEmail:'old@example.test',signInEmail:email},
  '/auth/link':{status:503}
 }});
 page.nodes.get('link-form').fields.confirmed.checked=true;
 await page.event('link-form','submit');
 assert.equal(page.nodes.get('return-signin').hidden,false);
 assert.equal(page.nodes.get('retry-signin').hidden,true);
 const count=page.calls.length;
 await page.event('return-signin');
 assert.equal(page.nodes.get('email-form').hidden,false);
 assert.equal(page.nodes.get('email-form').fields.email.value,'');
 assert.equal(page.calls.length,count);
 assert.deepEqual(page.redirects,[]);
});

for(const english of [false,true])for(const action of ['send','verify','logout','provider']){
 test('delayed browser lock cannot start a stale '+action+' after timeout '+(english?'EN':'HE'),async()=>{
  const timers=new Map(),requests=[];
  let stall=false;
  const globals={
   setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
   navigator:{locks:{request(name,options,run){
    if(!stall)return run({name});
    return new Promise(resolve=>requests.push(()=>resolve(run({name}))));
   }}}
  };
  const path={send:'/auth/send',verify:'/auth/verify',logout:'/auth/logout',provider:'/auth/oauth/start'}[action];
  const responses={'/auth/providers':{google:true,apple:false},'/auth/send':{sent:true,challengeContext:'test-form'},
   '/auth/verify':{authenticated:true,linked:true},'/auth/logout':{signedOut:true},'/auth/oauth/start':{url:'https://example.test/'}};
  const page=await ui({english,globals,responses,signout:action==='logout',logoutContext:'a'.repeat(64)});
  if(action==='verify'){
   await page.event('email-form','submit');
   page.nodes.get('code-form').fields.code.value='012345';
  }
  const submit=()=>action==='send'?page.event('email-form','submit'):action==='verify'?page.event('code-form','submit'):
   page.event(action==='provider'?'oauth-google':'logout');
  const writes=()=>page.calls.filter(([p])=>p===path);
  const control=page.nodes.get(action==='logout'?'logout':action==='provider'?'oauth-google':'send-code');
  stall=true;
  await submit();
  assert.equal(requests.length,1);
  assert.equal(control.disabled,true);
  for(const [fn,ms] of timers)if(ms===2500)fn();
  await flush();
  assert.equal(control.disabled,false);
  assert.match(page.nodes.get(action==='verify'?'code-message':'message').textContent,english?/try again/i:/נסו שוב/);
  if(action==='verify')assert.equal(page.nodes.get('code-form').fields.code.value,'012345');
  assert.equal(writes().length,0);
  assert.deepEqual(page.redirects,[]);
  stall=false;
  requests[0]();
  await flush();
  assert.equal(writes().length,0);
  assert.deepEqual(page.redirects,[]);
  await submit();
  assert.equal(writes().length,1);
  assert.equal(timers.size,0);
 });
}
for(const english of [false,true])test('OAuth return abandons a delayed browser lock '+(english?'EN':'HE'),async()=>{
 const html=await oauthCompletion('fixture','/#program',english).text();
 const timers=new Map(),redirects=[],origin='https://test.local';
 let grant,calls=0;
 new vm.Script(script(html)).runInNewContext({
  URL,URLSearchParams,AbortController,history:{replaceState(){}},
  location:{origin,pathname:'/auth/oauth/callback',search:'?code=synthetic',replace(url){redirects.push(url);}},
  navigator:{locks:{request(name,options,run){return new Promise(resolve=>{grant=()=>resolve(run({name}));});}}},
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
  async fetch(){calls++;return {ok:true,json:async()=>({destination:'/#program'})};}
 });
 await flush();
 for(const [fn,ms] of timers)if(ms===2500)fn();
 await flush();
 assert.deepEqual(redirects,[origin+'/auth/signin?lang='+(english?'en':'he')+'&return_to=%2F%23program&oauth_error=failed']);
 grant();await flush();
 assert.equal(calls,0);
 assert.equal(redirects.length,1);
 assert.equal(timers.size,0);
});

test('late Web Locks denial cannot use the storage fallback during an explicit retry',async()=>{
 const timers=new Map();
 let deny,finish;
 const globals={setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
  navigator:{locks:{request(){return new Promise((_,reject)=>{deny=reject;});}}}};
 const login=await ui({globals,responses:{'/auth/send':()=>new Promise(resolve=>{
  finish=()=>resolve({ok:true,json:async()=>({sent:true,challengeContext:'current'})});
 })}});
 await login.event('email-form','submit');
 for(const [fn,ms] of timers)if(ms===2500)fn();
 await flush();
 globals.navigator.locks.request=(name,options,run)=>run({name});
 await login.event('email-form','submit');
 assert.deepEqual([...timers.values()],[30000]);
 deny(new DOMException('Unavailable','SecurityError'));
 await flush();
 assert.equal(login.calls.filter(([p])=>p==='/auth/send').length,1);
 assert.equal(login.nodes.get('send-code').disabled,true);
 finish();await flush();
 assert.equal(login.nodes.get('code-form').hidden,false);
 assert.equal(timers.size,0);
});

for(const english of [false,true])for(const stage of ['inspect','confirm'])for(const status of [401,403,412]){
 test('mobile account link denial clears both identities and consent '+stage+' '+status+' '+(english?'EN':'HE'),async()=>{
  const email='mobile@example.test',events=[];
  const globals={BroadcastChannel:class{postMessage(data){events.push(data);}close(){}}};
  const page=await ui({english,globals,incoming:'fixture-proof',responses:{
   '/auth/status':{authenticated:true,linked:false,canRegister:true,email,linkingReady:true,
    accountViewId:'a'.repeat(64),registrationContext:'original'},
   '/auth/link/inspect':stage==='inspect'?{status}:{existingEmail:'old@example.test',signInEmail:email},
   '/auth/link':{status}
  }});
  const node=id=>page.nodes.get(id),consent=node('link-form').fields.confirmed;
  if(stage==='confirm'){
   assert.equal(node('review').hidden,false);
   assert.equal(node('destination-email').textContent,email);
   consent.checked=true;
   await page.event('link-form','submit');
  }
  assert.equal(node('account').hidden,true);
  assert.equal(node('review').hidden,true);
  for(const id of ['registration-email','existing-email','destination-email'])assert.equal(node(id).textContent,'');
  assert.equal(consent.checked,false);
  assert.equal(node('return-signin').hidden,false);
  assert.equal(node('restart').hidden,true);
  assert.equal(node('retry-signin').hidden,true);
  const reason=status===401?(english?/session expired/:/תוקף הכניסה/):
   status===403?(english?/request is invalid/:/בקשת החיבור/):(english?/account changed/:/החשבון המחובר השתנה/);
  assert.match(node('message').textContent,reason);
  assert.equal(page.calls.filter(([p])=>p==='/auth/link').length,stage==='confirm'?1:0);
  assert.equal(page.calls.filter(([p])=>p==='/auth/status').length,1);
  const count=page.calls.length;
  consent.checked=true;
  await page.event('link-form','submit');
  node('new-form').fields.confirmed.checked=true;
  await page.event('new-form','submit');
  await page.event('return-signin');
  assert.equal(node('email-form').hidden,false);
  assert.equal(node('email-form').fields.email.value,'');
  assert.equal(page.calls.length,count);
  assert.deepEqual(page.redirects,[]);
  assert.deepEqual(events,[]);
 });
}

for(const english of [false,true])test('denied link after code entry retires the typed address '+(english?'EN':'HE'),async()=>{
 const email='mobile@example.test';
 const page=await ui({english,incoming:'fixture-proof',responses:{
  '/auth/send':{sent:true,challengeContext:'current'},
  '/auth/verify':{authenticated:true,linked:false,canRegister:true,email,registrationContext:'current',linkingReady:true},
  '/auth/link/inspect':{existingEmail:'old@example.test',signInEmail:email},
  '/auth/link':{status:403}
 }});
 const node=id=>page.nodes.get(id),address=node('email-form').fields.email;
 address.value=email;
 await page.event('email-form','submit');
 node('code-form').fields.code.value='012345';
 await page.event('code-form','submit');
 assert.equal(node('review').hidden,false);
 node('link-form').fields.confirmed.checked=true;
 await page.event('link-form','submit');
 assert.equal(node('return-signin').hidden,false);
 assert.equal(address.value,'');
 assert.equal(node('code-form').fields.code.value,'');
 assert.equal(node('review').hidden,true);
 const count=page.calls.length;
 await page.event('return-signin');
 assert.equal(node('email-form').hidden,false);
 assert.equal(page.calls.length,count);
});

for(const english of [false,true])for(const stage of ['verify','verify check','register','register check','link check','link start','panel reload']){
 test('mobile account access denied at '+stage+' '+(english?'EN':'HE'),async()=>{
  const email='pilot@example.test',resumeId='b'.repeat(64),accountViewId='a'.repeat(64);
  const events=[],data=new Map(),link=stage.startsWith('link');
  const globals={BroadcastChannel:class{postMessage(v){events.push(v);}close(){}},
   sessionStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}};
  const offer={authenticated:true,linked:false,canRegister:true,email,registrationContext:'current',accountViewId,linkingReady:link};
  const responses={
   '/auth/send':{sent:true,resumeId,challengeContext:'otp'},
   '/auth/verify':stage==='verify'?{status:403}:stage==='verify check'?{status:502}:offer,
   '/auth/register':{status:stage==='register'?403:502},
   '/auth/link/inspect':{existingEmail:'old@example.test',signInEmail:email},
   '/auth/link':{status:502},'/auth/link/start':{status:403}
  };
  let page=await ui({english,globals,responses,isolatedStaging:!link,incoming:stage==='link check'?'fixture-proof':''});
  const node=id=>page.nodes.get(id);
  node('email-form').fields.email.value=email;
  await page.event('email-form','submit');
  node('code-form').fields.code.value='012345';
  await page.event('code-form','submit');
  const expected=stage.startsWith('verify')?[]:['session-changed'];
  if(stage==='panel reload'){
   responses['/auth/status']={status:403};
   globals.performance={getEntriesByType:()=>[{type:'reload'}]};
   page=await ui({english,globals,responses,isolatedStaging:true,search:page.location.search});
   assert.deepEqual(page.calls.filter(([p])=>p==='/auth/status'),[['/auth/status',{accountViewId}]]);
  }else if(stage==='link start'){
   await page.event('start');
  }else if(!stage.startsWith('verify')){
   const form=link?'link-form':'new-form';
   node(form).fields.confirmed.checked=true;
   await page.event(form,'submit');
   assert.equal(page.calls.filter(([p])=>p===(link?'/auth/link':'/auth/register')).length,1);
  }
  if(stage.endsWith(' check')){
   assert.equal(node('retry-signin').hidden,false);
   responses['/auth/status']={status:403};
   const before=page.calls.length;
   await page.event('retry-signin');
   assert.deepEqual(page.calls.slice(before),stage==='verify check'?
    [['/auth/pending',{resumeId,email}],['/auth/status',{}]]:[['/auth/status',{registrationContext:'current'}]]);
  }
  assert.equal(node('return-signin').hidden,false);
  assert.match(node('message').textContent,english?/access denied/i:/הגישה נדחתה/);
  for(const id of ['retry-signin','code-form','account','review'])assert.equal(node(id).hidden,true,id);
  for(const id of ['existing-email','registration-email','destination-email'])assert.equal(node(id).textContent,'');
  for(const id of ['new-form','link-form'])assert.equal(node(id).fields.confirmed.checked,false);
  assert.equal(node('email-form').fields.email.value,'');
  assert.equal(node('code-form').fields.code.value,'');
  assert.ok(!page.calls.some(([p])=>p==='/auth/logout'));
  const count=page.calls.length;
  await page.event('return-signin');
  assert.equal(node('email-form').hidden,false);
  assert.equal(node('email-form').fields.email.value,'');
  assert.equal(page.calls.length,count);
  assert.deepEqual(events,expected);
  assert.deepEqual(page.redirects,[]);
 });
}

for(const english of [false,true])test('silent code autofill is normalized before native validation '+(english?'EN':'HE'),async()=>{
 const responses={'/auth/send':{sent:true,challengeContext:'mine'},'/auth/verify':{authenticated:true,linked:true}};
 const page=await ui({english,responses,search:'?fresh=1',isolatedStaging:true});
 await page.event('email-form','submit');
 const field=page.nodes.get('code-form').fields.code;
 field.name='code';
 const verify=page.nodes.get('verify-code');
 const requests=()=>page.calls.filter(([path])=>path==='/auth/verify');
 // Assign the value without input/change events. The browser checks the
 // pattern after button activation and before dispatching submit.
 for(const raw of ['012-345678','۰۱۲--۳۴۵','012\u202e345','０１２３４','012X345']){
  field.value=raw;
  verify?.listeners.click?.({target:verify});
  assert.equal(field.value,raw);
  assert.doesNotMatch(field.value,/^[0-9]{6,8}$/);
 }
 field.value=english?'０１２\u2011３４５６７':'\u2067٠١٢ ٣٤٥٦٧\u2069';
 verify?.listeners.click?.({target:verify});
 assert.equal(field.value,'01234567');
 assert.deepEqual(requests(),[]);
 await page.event('code-form','submit');
 assert.deepEqual(requests(),[['/auth/verify',{code:'01234567',challengeContext:'mine'}]]);
 assert.deepEqual(page.redirects,['/#program']);
});
