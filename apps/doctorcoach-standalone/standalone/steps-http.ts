import {AuthFailure} from './provider.ts';
import {IdentityError} from '../lib/identity-mapping.ts';
import {TrainingError} from '../lib/training.ts';
import {record} from '../lib/activity.ts';
import {stepsGrantStore} from './steps-grants.ts';
import type {authStore} from './auth-store.ts';

const root='/api/native-steps';
const routes={context:root+'/context',grant:root+'/grant',revoke:root+'/revoke',snapshot:root+'/snapshot',status:root+'/status',release:root+'/release'};
const maxBytes={control:2048,snapshot:32768};

// Reserve this namespace at the gateway even when the LAB flag is off.
// Encoded variants are also reserved but never routed as exact endpoints.
export function isStepsPath(path:string){
 let decoded=path;
 try{decoded=decodeURIComponent(path);}catch{/* malformed encoding cannot match an exact route */}
 return [path,decoded].some(p=>p===root||p.startsWith(root+'/'));
}
export function carriesStepsBearer(req:Request){
 return /dcsteps_/i.test(req.headers.get('authorization')??'');
}
function reply(status:number,body:unknown){
 const headers=new Headers({'Content-Type':'application/json','Cache-Control':'no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
 if(status===429)headers.set('Retry-After','60');
 if(status===405)headers.set('Allow','POST');
 return new Response(JSON.stringify(body),{status,headers});
}
const messages:Record<number,string>={400:'Invalid steps request',401:'Steps authorization required',403:'Same-origin authorization required',404:'Not found',405:'POST required',409:'Steps authorization or revision changed',413:'Steps request too large',415:'JSON required',429:'Too many steps requests. Try later.',503:'Steps service temporarily unavailable'};
const rejected=(status:number)=>reply(status,{error:messages[status]??messages[503]});
export function rejectStepsBearer(){return rejected(401);}

async function boundedJson(req:Request,limit:number){
 if(!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(req.headers.get('content-type')??'')||
    (req.headers.has('content-encoding')&&req.headers.get('content-encoding')?.toLowerCase()!=='identity'))throw new AuthFailure(415);
 const declared=req.headers.get('content-length');
 if(declared!==null){
  if(!/^\d+$/.test(declared))throw new AuthFailure(400);
  if(Number(declared)>limit)throw new AuthFailure(413);
 }
 if(!req.body)throw new AuthFailure(400);
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,raw='';
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>limit)throw new AuthFailure(413);
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();
  return record(JSON.parse(raw));
 }catch(e){
  // Cancel unread data on oversize/invalid input. Never include input in errors.
  await reader.cancel().catch(()=>{});
  if(e instanceof AuthFailure||e instanceof TrainingError)throw e;
  throw new AuthFailure(400);
 }finally{reader.releaseLock();}
}

// Existing D1 auth rate-limit table, segregated by operation. Only the trusted
// Cloudflare connecting-IP header is used (not X-Forwarded-For, body or token).
// Missing/invalid values share a conservative bucket. Derive a separate HMAC
// key (not the AES session key itself) so stored IP bucket IDs are not an
// enumerable plain hash of a low-entropy address. No raw IP/token is persisted.
async function ipBucket(secret:string,ip:string){
 const enc=new TextEncoder(),base=await crypto.subtle.importKey('raw',Uint8Array.from(atob(secret),c=>c.charCodeAt(0)),'HKDF',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(32),info:enc.encode('doctorcoach/native-steps/ip-limit/v1')},base,{name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(ip.toLowerCase()))),b=>b.toString(16).padStart(2,'0')).join('');
}
// One atomic counter statement handles concurrent requests across Workers.
async function limitIp(db:D1Database,op:keyof typeof routes,req:Request,now:()=>number,secret:string){
 const candidate=req.headers.get('cf-connecting-ip')??'',ip=/^[0-9a-f:.]{1,64}$/i.test(candidate)?candidate:'unknown';
 const at=now(),key='steps-'+op+'-ip:'+await ipBucket(secret,ip),max=op==='snapshot'?60:10;
 // Bounded opportunistic cleanup: no reason to retain expired steps rate
 // buckets. Never delete other auth-limit namespaces or live windows.
 await db.prepare("DELETE FROM dc_auth_limits WHERE id IN (SELECT id FROM dc_auth_limits WHERE id>='steps-' AND id<'steps.' AND window_start<=? LIMIT 64)").bind(at-60000).run();
 const row=await db.prepare('INSERT INTO dc_auth_limits(id,window_start,count) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE MIN(count+1,?) END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END RETURNING count')
  .bind(key,at,at-60000,max+1,at-60000,at).first<{count:number}>();
 if(!row||row.count>max)throw new AuthFailure(429);
}

export function stepsHttp(db:D1Database,auth:ReturnType<typeof authStore>,settings:{origin:string;enabled:boolean;now:()=>number;rateSecret:string}){
 const grants=stepsGrantStore(db,auth,true);
 return async(req:Request,sid:string)=>{
  const url=new URL(req.url);
  if(!settings.enabled||url.protocol!=='https:')return rejected(404);
  const op=(Object.keys(routes) as Array<keyof typeof routes>).find(k=>routes[k]===url.pathname);
  if(!op)return rejected(404);
  if(req.method!=='POST')return rejected(405);
  if(url.search)return rejected(400);
  try{
   if(op==='snapshot'||op==='status'||op==='release'){
    // This route has no ambient browser authentication. A valid capability is
    // the sole authority. In particular, never select an owner from a cookie.
    if(req.headers.has('cookie')||req.headers.has('origin')||req.headers.has('referer')||
       Array.from(req.headers.keys()).some(k=>k.startsWith('sec-fetch-')))throw new AuthFailure(400);
    const matched=/^Bearer (dcsteps_[0-9a-f]{64})$/i.exec(req.headers.get('authorization')??'');
    if(!matched||!/^dcsteps_[0-9a-f]{64}$/.test(matched[1]))throw new AuthFailure(401);
    await limitIp(db,op,req,settings.now,settings.rateSecret);
    const body=await boundedJson(req,op==='snapshot'?maxBytes.snapshot:maxBytes.control);
    if(op==='snapshot')return reply(200,await grants.syncSnapshot(matched[1],body));
    if(op==='status')return reply(200,await grants.reportStatus(matched[1],body));
    if(Object.keys(body).length!==0)throw new AuthFailure(400);
    return reply(200,await grants.release(matched[1]));
   }
   // Browser JS must never obtain or choose a usable background credential.
   // Header checks are defense-in-depth only; the pinned key signature binds
   // the native-generated secret digest to the exact owner/session/source.
   // Context is authenticated metadata only; header checks do not attest
   // a device or authorize enrollment. No session proof/hash is returned.
   if(op==='grant'||op==='context'){
    if(req.headers.has('origin')||req.headers.has('referer')||Array.from(req.headers.keys()).some(k=>k.startsWith('sec-fetch-')))throw new AuthFailure(403);
    if(req.headers.has('authorization'))throw new AuthFailure(400);
    if(!sid)throw new AuthFailure(401);
    await limitIp(db,op,req,settings.now,settings.rateSecret);
    const body=await boundedJson(req,maxBytes.control);
    if(op==='context')return reply(200,await grants.foregroundContext(sid,body));
    return reply(200,await grants.issueNative(sid,body,settings.origin,settings.now));
   }
   // Browser revocation remains same-origin and requires the verified cookie.
   if(req.headers.get('origin')!==settings.origin||
      (req.headers.has('sec-fetch-site')&&req.headers.get('sec-fetch-site')!=='same-origin'))throw new AuthFailure(403);
   if(req.headers.has('authorization'))throw new AuthFailure(400);
   if(!sid)throw new AuthFailure(401);
   await limitIp(db,op,req,settings.now,settings.rateSecret);
   const body=await boundedJson(req,maxBytes.control);
   if(Object.keys(body).length!==2||Object.keys(body).some(k=>!['connectionId','generation'].includes(k))||
      typeof body.connectionId!=='string'||typeof body.generation!=='string')throw new AuthFailure(400);
   await grants.revoke(sid,body.connectionId,body.generation);
   return reply(200,{revoked:true});
  }catch(e){
   // Do not leak provider/SQL errors, credentials, owner IDs or health payloads.
   // Blocked/deleted/invalid mapped identity is terminal, not a
   // retryable service outage. Keep unrelated provider/DB failures at 503.
   const status=e instanceof IdentityError&&[401,403,404].includes(e.status)?401:
    e instanceof AuthFailure||e instanceof TrainingError?e.status:503;
   return rejected(Object.hasOwn(messages,status)?status:503);
  }
 };
}
