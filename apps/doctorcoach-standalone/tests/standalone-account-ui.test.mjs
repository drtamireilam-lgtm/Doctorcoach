import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {authPage} from '../standalone/page.ts';
import {legacyLinkPage} from '../standalone/legacy-link-page.ts';
const script=html=>html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
const flush=async()=>{for(let n=0;n<4;n++)await new Promise(resolve=>setImmediate(resolve));};
async function ui({incoming='',responses={},isolatedStaging=false,globals={}}={}){
 const response=authPage({signout:false,returnTo:'/#program',english:false,isolatedStaging}),html=await response.text(),nodes=new Map(),calls=[],redirects=[];
 for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{hidden: new RegExp('id="'+m[1]+'" hidden').test(html),disabled:false,value:'',textContent:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;},focus(){this.focused=true;},scrollIntoView(){this.scrolled=true;}});
 for(const id of ['email-form','code-form','new-form','link-form']){const node=nodes.get(id),fields={email:{value:'new@example.test',focus(){}},code:{value:'123456',focus(){}},confirmed:{checked:false}};node.fields=fields;node.elements={namedItem:name=>fields[name]};node.querySelector=selector=>selector.includes('code')?fields.code:selector.includes('email')?fields.email:{disabled:false};}
 const location={hash:incoming?'#legacy_proof='+encodeURIComponent(incoming):'',pathname:'/auth/signin',search:'',assign:url=>redirects.push(url)};
 const history={replaceState(){location.hash='';}};
 const context={AbortController,setTimeout,clearTimeout,...globals,URL,URLSearchParams,Date,Error,Object,encodeURIComponent,location,history,setInterval(){},document:{getElementById:id=>nodes.get(id)||null,querySelectorAll:()=>[...nodes.values()]},fetch:async(path,init)=>{calls.push([path,JSON.parse(init.body)]);const value=responses[path]??(path==='/auth/status'?{status:401}:{});if(typeof value==='function')return value(init);return {ok:!value.status||value.status<400,status:value.status||200,json:async()=>value};}};
 new vm.Script(script(html)).runInNewContext(context);await flush();
 return {nodes,calls,redirects,location,async event(id,event='click'){nodes.get(id).listeners[event]({preventDefault(){},target:nodes.get(id)});await flush();}};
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
 const f=await ui({responses:{'/auth/status':{linked:false,canRegister:false,linkingReady:false}}});
 assert.equal(f.nodes.get('account').hidden,false);assert.equal(f.nodes.get('not-ready').hidden,false);assert.equal(f.nodes.get('start').disabled,true);assert.equal(f.nodes.get('new-form').hidden,true);
 assert.ok(!f.calls.some(([p])=>p==='/auth/register'));assert.equal(f.nodes.get('account-title').focused,true);
});
test('new account requires a separate unchecked confirmation before posting',async()=>{
 const f=await ui({responses:{'/auth/status':{linked:false,canRegister:true,linkingReady:false},'/auth/register':{linked:true}}});
 await f.event('new-form','submit');assert.ok(!f.calls.some(([p])=>p==='/auth/register'));
 f.nodes.get('new-form').fields.confirmed.checked=true;await f.event('new-form','submit');assert.ok(f.calls.some(([p,b])=>p==='/auth/register'&&b.confirmed));assert.deepEqual(f.redirects,['/#program']);
});
test('returned proof is cleared from address bar, inspected and never linked before user confirmation',async()=>{
 const f=await ui({incoming:'signed-proof',responses:{'/auth/status':{linked:false,canRegister:true,linkingReady:true},'/auth/link/inspect':{existingEmail:'old@example.test',signInEmail:'new@example.test'},'/auth/link':{linked:true}}});
 assert.equal(f.location.hash,'');assert.equal(f.nodes.get('review').hidden,false);assert.equal(f.nodes.get('existing-email').textContent,'old@example.test');assert.ok(!f.calls.some(([p])=>p==='/auth/link'));
 await f.event('link-form','submit');assert.ok(!f.calls.some(([p])=>p==='/auth/link'));
 f.nodes.get('link-form').fields.confirmed.checked=true;await f.event('link-form','submit');assert.ok(f.calls.some(([p,b])=>p==='/auth/link'&&b.proof==='signed-proof'&&b.confirmed));
});
test('wrong code and repeated immediate resend show feedback without duplicate send requests',async()=>{
 const f=await ui({responses:{'/auth/send':{sent:true},'/auth/verify':{status:401}}});await f.event('email-form','submit');assert.equal(f.nodes.get('resend').disabled,true);
 await f.event('resend');assert.equal(f.calls.filter(([p])=>p==='/auth/send').length,1);
 await f.event('code-form','submit');assert.match(f.nodes.get('code-message').textContent,/הקוד שגוי/);assert.ok(!f.calls.some(([p])=>p==='/auth/register'));
 assert.equal(f.nodes.get('code-message').scrolled,true);
});

test('switch email restores entry and sends the replacement address',async()=>{
 const f=await ui({responses:{'/auth/send':{sent:true}}});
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
 const f=await ui({isolatedStaging:true,incoming:'old-proof',responses:{'/auth/status':{linked:false,canRegister:true,linkingReady:false},'/auth/register':{linked:true}}});
 assert.equal(f.nodes.get('account').hidden,false);assert.equal(f.nodes.get('new-form').hidden,false);
 assert.ok(!f.calls.some(([p])=>p.startsWith('/auth/link')));
 await f.event('new-form','submit');assert.ok(!f.calls.some(([p])=>p==='/auth/register'));
 f.nodes.get('new-form').fields.confirmed.checked=true;await f.event('new-form','submit');
 assert.deepEqual(f.redirects,['/#program']);
});

test('refresh restores code entry from the server challenge and does not send another email',async()=>{
 const f=await ui({responses:{'/auth/pending':{pending:true,email:'resume@example.test',resendAt:Date.now()+30000}}});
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
 const f=await ui({globals,responses:{'/auth/status':{linked:false},'/auth/logout':response}});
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
 const responses={'/auth/send':{sent:true},'/auth/verify':verify};
 if(mode==='status')responses['/auth/status']={authenticated:true,linked:true};
 if(mode==='registration'||mode==='link'){
  responses['/auth/status']={authenticated:true,linked:false,canRegister:true,linkingReady:true};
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

for(const stalled of ['/auth/status','/auth/pending'])test('stalled '+stalled+' unlocks sign-in and allows one manual recheck without sending email',async()=>{
 const timers=new Map();
 const globals={
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},
  clearTimeout(fn){timers.delete(fn);}
 };
 const responses={'/auth/providers':{google:true},'/auth/pending':{pending:true,email:'mobile@example.test',resendAt:Date.now()+60000}};
 let signal;
 responses[stalled]=init=>{
  signal=init.signal;
  const wait=()=>new Promise((_,reject)=>signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
  // Exercise both an unanswered request and a stalled response body.
  return stalled==='/auth/status'?wait():{ok:true,json:wait};
 };
 const f=await ui({responses,globals,isolatedStaging:true});
 assert.equal(f.nodes.get('oauth-google').disabled,true);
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
 responses[stalled]=stalled==='/auth/status'?{status:401}:{pending:true,email:'mobile@example.test',resendAt:Date.now()+60000};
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
 responses['/auth/status']={authenticated:true,linked:true};
 await f.event('retry-signin');
 assert.deepEqual(f.redirects,['/#program']);
 assert.ok(!f.calls.some(([path])=>path==='/auth/pending'));
});
