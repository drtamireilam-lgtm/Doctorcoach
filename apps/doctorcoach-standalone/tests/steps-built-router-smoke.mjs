// Full built standalone app + actual local workerd HTTP service binding and
// static asset routing. Activated router only in this disposable process;
// server background API, review ingress/UI, enrollment and all egress off.
// No provider calls, signed devices, remote resource credentials or health data.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {verifyStepsOfflineConfig} from '../standalone/scripts/verify-steps-offline-build.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),server=path.join(root,'dist/server'),client=path.join(root,'dist/client');
const config=JSON.parse(await readFile(path.join(server,'wrangler.json'),'utf8'));
verifyStepsOfflineConfig(config,{built:true});
const require=createRequire(import.meta.url),fromWrangler=createRequire(require.resolve('wrangler/package.json'));
const {Miniflare}=fromWrangler('miniflare'),{build}=fromWrangler('esbuild');
const origin=config.vars.DC_AUTH_ORIGIN,project='https://syntheticstepslababc.supabase.co';
const compilation=await build({entryPoints:[path.join(root,'standalone/steps-lab-router.ts')],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false});
async function modules(dir){
 const result=[];
 for(const entry of await readdir(dir,{withFileTypes:true})){
  const p=path.join(dir,entry.name);
  if(entry.isDirectory())result.push(...await modules(p));
  else if(/\.m?js$/.test(entry.name))result.push({type:'ESModule',path:p});
 }
 return result;
}
const entries=await modules(server);
entries.sort((a,b)=>a.path===path.join(server,'index.js')?-1:b.path===path.join(server,'index.js')?1:a.path.localeCompare(b.path));
assert.equal(entries[0]?.path,path.join(server,'index.js'));
// Match the existing pinned workerd regression runtime; its binary predates
// the intended remote compatibility date (runtime-smoke.mjs uses this date).
const compatibilityDate='2026-05-15';
const appBindings={...config.vars,DC_SUPABASE_URL:project,DC_STEPS_LAB_IDENTITY_ORIGIN:project,DC_SUPABASE_PUBLIC_KEY:'sb_publishable_synthetic_offline',DC_SESSION_KEY:Buffer.alloc(32,19).toString('base64')};
const router=(name,enabled=true)=>({
 name,compatibilityDate,modules:[{type:'ESModule',path:'router.js',contents:compilation.outputFiles[0].text}],
 bindings:{...config.vars,DC_STEPS_LAB_ROUTER_ENABLED:String(enabled)},serviceBindings:{STEPS_LAB_APP:'synthetic-built-steps-app'}
});
const mf=new Miniflare({workers:[
 router('synthetic-steps-router'),router('synthetic-steps-router-disabled',false),
 {name:'synthetic-built-steps-app',modules:entries,modulesRoot:server,compatibilityDate,compatibilityFlags:config.compatibility_flags,
  d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:appBindings,outboundService:'synthetic-deny-egress',
  assets:{directory:client,routerConfig:{has_user_worker:true}}},
 {name:'synthetic-deny-egress',compatibilityDate,modules:true,script:`
  let denied=0;
  export default {fetch(r){
   if(r.url==='https://steps-offline-fixture.invalid/count')return Response.json({denied});
   denied++;return new Response('All provider egress disabled',{status:503});
  }};`},
]});
try{
 const worker=await mf.getWorker('synthetic-steps-router');
 const get=(p,init={})=>worker.fetch(origin+p,{redirect:'manual',...init});
 for(const asset of ['/manifest.webmanifest','/sw.js','/icons/icon-192-drc-v1.png']){
  const r=await get(asset);assert.equal(r.status,200,asset);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),await readFile(path.join(client,asset.slice(1))),asset);
 }
 for(const [lang,dir] of [['he','rtl'],['en','ltr']]){
  const r=await get('/auth/signin?lang='+lang);assert.equal(r.status,200);
  assert.ok((await r.text()).includes('<html lang="'+lang+'" dir="'+dir+'">'));
 }
 const redirect=await get('/signin-with-chatgpt?lang=en');
 assert.equal(redirect.status,303);assert.equal(new URL(redirect.headers.get('location')).origin,origin);
 const denied=await get('/api/activity',{headers:{'oai-authenticated-user-id':'synthetic-forged','oai-authenticated-user-email':'synthetic@example.test'}});
 assert.equal(denied.status,401);assert.match(denied.headers.get('cache-control'),/no-store/);
 for(const p of ['/api/native-steps/context','/api/native-steps/grant','/api/native-steps/snapshot','/api/native-steps/status','/api/native-steps/release',
  '/api/steps-review/participant/open','/api/steps-review/operator/approve','/steps-review/operator/he','/api/%73teps-review/participant/open']){
  const r=await get(p,{method:'POST',body:'{}',headers:{'content-type':'application/json'}});
  assert.equal(r.status,404,p);assert.match(r.headers.get('cache-control'),/no-store/);
 }
 const off=await mf.getWorker('synthetic-steps-router-disabled');
 assert.equal((await off.fetch(origin+'/manifest.webmanifest')).status,404);
 assert.equal((await worker.fetch('https://different.example.test/manifest.webmanifest')).status,404);
 const egress=await mf.getWorker('synthetic-deny-egress');
 assert.deepEqual(await (await egress.fetch('https://steps-offline-fixture.invalid/count')).json(),{denied:0});
 console.log('PASS: actual local workerd front door → bundled full app and assets; auth pages, forged identity and disabled steps routes, no provider egress.');
}finally{await mf.dispose();}
