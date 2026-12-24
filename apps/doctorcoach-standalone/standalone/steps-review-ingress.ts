// Role-specific same-origin LAB request boundary. This module is deliberately
// not attached to the app gateway. The private role service authenticates the
// live host cookie, operator principal and current consent on every RPC.
import {reviewPage} from './steps-review-page.ts';
import {isStepsLabTarget,STEPS_LAB_ORIGIN} from './staging-policy.ts';
export const stepsReviewOrigin=STEPS_LAB_ORIGIN;
type Role='participant'|'operator';
type Platform='healthkit'|'health_connect';
type Observation={platform:Platform;handoff:string;observedFingerprint:string;confirmedLive:true};
type Participant={open(sid:string,platform:Platform,confirmed:true):Promise<unknown>;cancel(sid:string,code:string):Promise<unknown>};
type Operator={approve(sid:string,code:string,observation:Observation):Promise<unknown>};
type Common={enabled:boolean;uiEnabled?:boolean;isolatedLab:boolean;origin:string;limit:(sid:string)=>Promise<void>};
type Settings=Common&({role:'participant';binding:Participant}|{role:'operator';binding:Operator});
class Denied extends Error{readonly status:number;constructor(status:number){super('Steps review denied');this.status=status;}}
const deny=(status:number):never=>{throw new Denied(status);};
const codeOK=(v:unknown):v is string=>typeof v==='string'&&/^dcstepreview_[a-f0-9]{64}$/.test(v);
const platformOK=(v:unknown):v is Platform=>v==='healthkit'||v==='health_connect';
const keys=(v:unknown,expected:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const expiresOK=(v:unknown,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>Date.now()&&v<=Date.now()+max;
const statusText:Record<number,string>={400:'Invalid review request',401:'Review authorization required',403:'Same-origin review required',
 404:'Not found',405:'POST required',409:'Review changed',413:'Review request too large',415:'JSON required',429:'Too many review attempts',503:'Review temporarily unavailable'};
function reply(status:number,value?:unknown){
 const headers=new Headers({'Content-Type':'application/json','Cache-Control':'no-store','Pragma':'no-cache',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
 if(status===429)headers.set('Retry-After','60');
 if(status===405)headers.set('Allow','POST');
 return new Response(JSON.stringify(value??{error:statusText[status]??statusText[503]}),{status,headers});
}
function hostCookie(req:Request){
 const raw=req.headers.get('cookie')??'';
 if(raw.length>8192)return deny(401);
 const matches=raw.split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-dc_session='));
 const sid=matches.length===1?matches[0].slice('__Host-dc_session='.length):'';
 if(!/^[a-f0-9-]{72}$/.test(sid))return deny(401);
 return sid;
}
async function body(req:Request):Promise<unknown>{
 if(!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(req.headers.get('content-type')??'')||
 (req.headers.has('content-encoding')&&req.headers.get('content-encoding')?.toLowerCase()!=='identity'))return deny(415);
 const length=req.headers.get('content-length'),max=2048;
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))return deny(/^\d+$/.test(length)?413:400);
 if(!req.body)return deny(400);
 const rd=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',bytes=0;
 try{
  for(;;){
   const {done,value}=await rd.read();if(done)break;
   bytes+=value.byteLength;if(bytes>max)return deny(413);
   text+=decoder.decode(value,{stream:true});
  }
  if(length!==null&&Number(length)!==bytes)return deny(400);
  return JSON.parse(text+decoder.decode());
 }catch(e){await rd.cancel().catch(()=>{});if(e instanceof Denied)throw e;return deny(400);}
 finally{rd.releaseLock();}
}
function receipt(result:unknown,op:'open'|'cancel'|'approve'){
 if(keys(result,['ok','status'])&&result.ok===false&&typeof result.status==='number'&&[400,401,404,409,429,503].includes(result.status))return deny(result.status);
 if(!keys(result,['ok','receipt'])||result.ok!==true)return deny(503);
 const r=result.receipt;
 if(op==='open'&&keys(r,['code','expiresAt'])&&codeOK(r.code)&&expiresOK(r.expiresAt,90000))return reply(200,{code:r.code,expiresAt:r.expiresAt});
 if(op==='cancel'&&keys(r,['cancelled'])&&r.cancelled===true)return reply(200,{cancelled:true});
 if(op==='approve'&&keys(r,['approved','expiresAt','version'])&&r.approved===true&&expiresOK(r.expiresAt,900000)&&
 typeof r.version==='number'&&Number.isSafeInteger(r.version)&&r.version>0)return reply(200,{approved:true,expiresAt:r.expiresAt,version:r.version});
 return deny(503);
}
export function stepsReviewIngress(settings:Settings){
 return async(req:Request):Promise<Response>=>{
  const url=new URL(req.url),root='/api/steps-review/'+settings.role;
  if(!settings.enabled||!settings.isolatedLab||settings.origin!==stepsReviewOrigin||url.origin!==settings.origin)return reply(404);
  const pageRoot='/steps-review/'+settings.role;
  if(url.pathname===pageRoot+'/en'||url.pathname===pageRoot+'/he'){
   if(!settings.uiEnabled||url.search||url.hash)return reply(404);
   if(req.method!=='GET')return reply(405);
   // GET serves a fixed screen only; cookie shape is not authentication.
   // Live role/session/consent verification is mandatory on each POST.
   try{hostCookie(req);}catch{return reply(401);}
   return reviewPage(settings.role,url.pathname.endsWith('/he')?'he':'en');
  }
  const path=url.pathname,op=path===root+'/open'&&settings.role==='participant'?'open':
   path===root+'/cancel'&&settings.role==='participant'?'cancel':
   path===root+'/approve'&&settings.role==='operator'?'approve':null;
  if(!op)return reply(404);
  if(req.method!=='POST')return reply(405);
  // Strict browser-only contract. Not a proof of human identity/gesture.
  // Cross-origin forms, fetch, preflight and navigation cannot satisfy it.
  // It does not mitigate same-origin XSS or a stolen live session.
  if(url.search||url.hash||req.headers.has('authorization')||req.headers.get('origin')!==settings.origin||
   req.headers.get('sec-fetch-site')!=='same-origin'||!['cors','same-origin'].includes(req.headers.get('sec-fetch-mode')??'')||
   req.headers.get('sec-fetch-dest')!=='empty'||req.headers.get('x-dc-steps-review')!=='1')return reply(403);
  try{
   const sid=hostCookie(req);
   // Shared durable role/session limit before parsing or provider RPC, even
   // for malformed bodies. No caller-supplied IP is trusted or recorded.
   await settings.limit(sid);
   const input=await body(req);
   if(req.signal.aborted)return deny(409);
   if(settings.role==='participant'&&op==='open'){
    if(!keys(input,['platform','confirmed'])||!platformOK(input.platform)||input.confirmed!==true)return deny(400);
    return receipt(await settings.binding.open(sid,input.platform,true),op);
   }
   if(settings.role==='participant'&&op==='cancel'){
    if(!keys(input,['code'])||!codeOK(input.code))return deny(400);
    return receipt(await settings.binding.cancel(sid,input.code),op);
   }
   if(settings.role==='operator'&&op==='approve'){
    if(!keys(input,['code','observation'])||!codeOK(input.code))return deny(400);
    const o=input.observation;
    if(!keys(o,['platform','handoff','observedFingerprint','confirmedLive'])||!platformOK(o.platform)||o.confirmedLive!==true||
     typeof o.handoff!=='string'||o.handoff.length>256||typeof o.observedFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(o.observedFingerprint))return deny(400);
    return receipt(await settings.binding.approve(sid,input.code,{platform:o.platform,handoff:o.handoff,observedFingerprint:o.observedFingerprint,confirmedLive:true}),op);
   }
   return deny(404);
  }catch(e){return reply(e instanceof Denied?e.status:503);}
 };
}
// Global per-role guard caps work and new bucket creation even with many fake
// cookies. One atomic D1 statement per bucket admits at most its fixed-window
// limit across all isolates. Separate role counters; no IP, health data, raw
// session or enrollment code persisted. The separate rate-only schema lives
// in steps-review-rate/0001_rate_only.sql, NOT the application migrations.
// Only the expected rate schema and the local D1 metadata table are allowed.
// A missing table, unknown user object or ordinary app binding fails closed
// before counter writes or role RPC. Deployment must independently confirm
// the actual binding and database ownership.
// SHA-256 of sqlite_master.sql after applying 0001_rate_only.sql verbatim
// (SQLite strips IF NOT EXISTS and the terminal semicolon). Tested against
// both in-memory SQLite and disposable D1. A migration/DDL change needs an
// explicitly reviewed new fingerprint, not a fallback to object names.
const rateDefinitionHash='a2b551c4b9900919d18291253a7b38d9a7aa3f5520bf5bad0b21082e71e1e025';
// Exact stored provider definition observed on the dedicated remote rate D1
// via Cloudflare REST, not a blanket exemption for provider-prefixed tables.
const remoteRateMetadataDefinition="CREATE TABLE _cf_KV (\n        key TEXT PRIMARY KEY,\n        value BLOB\n      ) WITHOUT ROWID";
export function stepsReviewRateLimit(db:D1Database,role:Role,secret:string,now=Date.now){
 const bytes=new TextEncoder();
 let key:Promise<CryptoKey>|undefined;
 async function bump(id:string,at:number,max:number){
  const row=await db.prepare('INSERT INTO dc_steps_review_limits(id,window_start,count) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE MIN(count+1,?) END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END RETURNING count')
   .bind(id,at,at-60000,max+1,at-60000,at).first<{count:number}>();
  if(!row||row.count>max)return deny(429);
 }
 return async(sid:string)=>{
  if(!db||typeof secret!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(secret))return deny(503);
  const raw=Uint8Array.from(atob(secret),c=>c.charCodeAt(0));
  if(raw.byteLength!==32)return deny(503);
  // Recheck before each request, including after schema drift. An allowlist
  // (not a list of known app tables) prevents writes when the rate schema
  // is mistakenly installed alongside an unfamiliar tenant table, view,
  // index or trigger. _cf_METADATA is the exact internal table observed in
  // the disposable D1 runtime. The remote REST schema exposed _cf_KV
  // with this exact stored definition. Never allow arbitrary _cf_* or sqlite_* names.
  // Also verify the exact stored table definition, including its CHECKs and
  // column set, before any write. This is not defense against a concurrent
  // privileged DDL writer or proof of remote DB identity/ownership.
  const schema=await db.prepare(`SELECT CASE WHEN
    EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name='dc_steps_review_limits' AND tbl_name='dc_steps_review_limits')
    AND EXISTS (SELECT 1 FROM sqlite_master WHERE type='index' AND name='sqlite_autoindex_dc_steps_review_limits_1' AND tbl_name='dc_steps_review_limits' AND sql IS NULL)
    AND NOT EXISTS (SELECT 1 FROM sqlite_master WHERE NOT (
      (type='table' AND name='dc_steps_review_limits' AND tbl_name='dc_steps_review_limits')
      OR (type='table' AND name='_cf_METADATA' AND tbl_name='_cf_METADATA')
      OR (type='table' AND name='_cf_KV' AND tbl_name='_cf_KV' AND sql=?)
      OR (type='index' AND name='sqlite_autoindex_dc_steps_review_limits_1' AND tbl_name='dc_steps_review_limits' AND sql IS NULL)
    )) THEN 1 ELSE 0 END AS ready,
    (SELECT sql FROM sqlite_master WHERE type='table' AND name='dc_steps_review_limits' AND tbl_name='dc_steps_review_limits') AS definition`).bind(remoteRateMetadataDefinition).first<{ready:number;definition:string|null}>();
  if(schema?.ready!==1||typeof schema.definition!=='string')return deny(503);
  const definitionHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.encode(schema.definition))),v=>v.toString(16).padStart(2,'0')).join('');
  if(definitionHash!==rateDefinitionHash)return deny(503);
  key??=crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const at=now(),prefix='review-'+role+'-';
  await bump(prefix+'global',at,role==='participant'?60:30);
  await db.prepare("DELETE FROM dc_steps_review_limits WHERE id IN (SELECT id FROM dc_steps_review_limits WHERE id>='review-' AND id<'review.' AND window_start<=? LIMIT 128)").bind(at-60000).run();
  const hash=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',await key,bytes.encode('doctorcoach/review-session/v1/'+role+'/'+sid))),v=>v.toString(16).padStart(2,'0')).join('');
  await bump(prefix+'session:'+hash,at,role==='participant'?10:6);
 };
}
export type ReviewIngressEnv=Cloudflare.Env&{DC_STEPS_OPERATOR_SERVICE_ENABLED?:string;DC_STEPS_REVIEW_INGRESS_ENABLED?:string;DC_STEPS_REVIEW_UI_ENABLED?:string;STEPS_REVIEW_RATE_SECRET?:string;STEPS_REVIEW_RATE_DB?:D1Database};
export function ingressSettings(env:ReviewIngressEnv,role:Role):Common{
 return {uiEnabled:env.DC_STEPS_REVIEW_UI_ENABLED==='true',isolatedLab:isStepsLabTarget(env),origin:env.DC_AUTH_ORIGIN??'',
  enabled:env.DC_STEPS_BACKGROUND_API_ENABLED==='true'&&env.DC_STEPS_OPERATOR_SERVICE_ENABLED==='true'&&env.DC_STEPS_REVIEW_INGRESS_ENABLED==='true'&&!!env.STEPS_REVIEW_RATE_DB,
  limit:stepsReviewRateLimit(env.STEPS_REVIEW_RATE_DB!,role,env.STEPS_REVIEW_RATE_SECRET??'')};
}
export type {Participant,Operator};
