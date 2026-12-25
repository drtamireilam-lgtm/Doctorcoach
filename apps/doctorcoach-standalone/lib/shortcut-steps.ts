import {healthConsentGuard} from './consent-server.ts';
import {fail,integer,localDate,record,timezone} from './activity.ts';
import {privateJson} from './private-json.ts';

export const shortcutOrigin='https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev';
const lifetime=30*86400000;
const active=`EXISTS(SELECT 1 FROM dc_identity_principals WHERE id=? AND state='active')
 AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)
 AND NOT EXISTS(SELECT 1 FROM dc_managed_users WHERE user_id=? AND status<>'active')`;
const guard=(owner:string)=>{
 const consent=healthConsentGuard(owner);
 return {sql:active+' AND '+consent.sql,args:[owner,owner,owner,...consent.args]};
};
function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
async function digest(key:string){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))));}
type Source={id:string;owner_id:string;generation:string;platform:string;timezone:string;enabled:number;version:number;revision:number;last_sync_at:string|null;payload_json:string|null};
export async function issueShortcut(db:D1Database,owner:string,body:unknown){
 const p=record(body);
 if(p.accountScope!==owner||p.consent!==true)fail('Review step permissions and account',403);
 const zone=timezone(p.timezone),access=guard(owner);
 const current=await db.prepare('SELECT * FROM activity_connections WHERE owner_id=? ORDER BY enabled DESC,created_at DESC,id DESC LIMIT 1').bind(owner).first<Source>();
 if(current){
  const expected=record(p.expectedSource);
  if(expected.id!==current.id||expected.generation!==current.generation||expected.version!==current.version)fail('Steps source changed',409);
 }else if(p.expectedSource!==null)fail('Steps source changed',409);
 if(current?.enabled&&(current.platform!=='apple_shortcuts'||current.timezone!==zone))fail('Disconnect the existing source first',409);
 const prior=current?.enabled?current:null;
 const id=prior?.id??crypto.randomUUID(),generation=prior?.generation??crypto.randomUUID();
 const key='dc1.'+id+'.'+hex(crypto.getRandomValues(new Uint8Array(32)));
 const expires=Date.now()+lifetime;
 // Only a fingerprint is retained. Every consent transition increments the
 // source version and invalidates the outstanding key, even after re-accept.
 const payload=JSON.stringify({hash:await digest(key),expires,grantVersion:(prior?.version??0)+1});
 const result=prior?await db.prepare(`UPDATE activity_connections SET payload_json=?,version=version+1,status='awaiting_shortcut'
  WHERE id=? AND owner_id=? AND enabled=1 AND version=? AND generation=? AND ${access.sql} RETURNING id`)
  .bind(payload,id,owner,prior.version,generation,...access.args).first():
  await db.prepare(`INSERT INTO activity_connections(id,owner_id,platform,generation,status,timezone,created_at,payload_json)
  SELECT ?,?,'apple_shortcuts',?,'awaiting_shortcut',?,?,? WHERE ${access.sql}
  AND NOT EXISTS(SELECT 1 FROM activity_connections WHERE owner_id=? AND enabled=1)
  AND (SELECT id FROM activity_connections WHERE owner_id=? ORDER BY created_at DESC,id DESC LIMIT 1) IS ?
  RETURNING id`).bind(id,owner,generation,zone,new Date().toISOString(),payload,...access.args,owner,owner,current?.id??null).first();
 if(!result)fail('Account or consent changed',409);
 return {key,expires,id};
}
function boundary(day:string,zone:string,after:boolean){
 const mid=Date.parse(day+'T00:00:00Z')/1000;
 let lo=mid-172800,hi=mid+172800;
 while(lo<hi){const m=Math.floor((lo+hi)/2),d=localDate(m*1000,zone);if(d<day||after&&d===day)lo=m+1;else hi=m;}
 return new Date(lo*1000).toISOString();
}
const denied=()=>privateJson({ok:false,error:'Reconnect the shortcut in DoctorCoach.'},{status:403});
export async function receiveShortcut(db:D1Database,req:Request){
 const url=new URL(req.url);
 if(req.method!=='POST'||url.origin!==shortcutOrigin||url.pathname!=='/shortcuts/steps'||url.search||req.headers.has('origin')||req.headers.has('cookie'))return denied();
 const key=req.headers.get('X-DoctorCoach-Key')??'';
 if(!/^dc1\.[a-f0-9-]{36}\.[0-9a-f]{64}$/.test(key))return denied();
 const c=await db.prepare("SELECT * FROM activity_connections WHERE id=? AND platform='apple_shortcuts' AND enabled=1").bind(key.split('.')[1]).first<Source>();
 if(!c?.payload_json)return denied();
 const grant=JSON.parse(c.payload_json);
 if(grant.hash!==await digest(key)||grant.grantVersion!==c.version||!Number.isSafeInteger(grant.expires)||grant.expires<=Date.now())return denied();
 const invalid=()=>privateJson({ok:false,error:'Send only date (yyyy-MM-dd) and steps (a whole number for today).'},{status:400});
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!req.body)return invalid();
 let steps:number,date:string;
 try{
  let text='';const reader=req.body.getReader(),decoder=new TextDecoder();
  while(true){const x=await reader.read();if(x.done)break;if(x.value.length+text.length>512){void reader.cancel();return invalid();}text+=decoder.decode(x.value);}
  const p=record(JSON.parse(text));
  if(Object.keys(p).sort().join(',')!=='date,steps'||p.date!==localDate(Date.now(),c.timezone)||typeof p.date!=='string')return invalid();
  date=p.date;steps=integer(typeof p.steps==='string'&&/^\d{1,6}$/.test(p.steps)?Number(p.steps):p.steps,0,150000);
 }catch{return invalid();}
 const owner=c.owner_id,access=guard(owner);
 const now=new Date().toISOString();
 if(localDate(Date.now(),c.timezone)!==date||Date.now()>=grant.expires)return invalid();
 const day={date,steps,timezone:c.timezone,observedAt:now,startAt:boundary(date,c.timezone,false),endAt:boundary(date,c.timezone,true),partial:true,method:'shortcut_daily_total',provenance:['apple-shortcuts:single-source']};
 const next=JSON.stringify({...grant,grantVersion:c.version+1});
 // One daily total, never a delta. Use a single D1 batch; a revoked or
 // superseded source cannot write even if it changed during body parsing.
 const [result]=await db.batch([
  db.prepare(`UPDATE activity_connections SET version=version+1,revision=revision+1,status='connected',last_sync_at=?,payload_json=?
    WHERE id=? AND generation=? AND owner_id=? AND enabled=1 AND version=? AND payload_json=? AND ${access.sql}
    AND (last_sync_at IS NULL OR last_sync_at<=?) RETURNING id`)
    .bind(now,next,c.id,c.generation,owner,c.version,c.payload_json,...access.args,new Date(Date.now()-5000).toISOString()),
  db.prepare(`INSERT INTO activity_step_days(owner_id,connection_id,generation,activity_date,timezone,payload_json,revision)
    SELECT ?,?,?,?,?,?,? WHERE changes()=1
    ON CONFLICT(owner_id,connection_id,generation,activity_date,timezone) DO UPDATE SET payload_json=excluded.payload_json,revision=excluded.revision`)
    .bind(owner,c.id,c.generation,date,c.timezone,JSON.stringify(day),c.revision+1)
 ]);
 if(!result.results?.length&&!result.meta?.changes)return privateJson({ok:false,error:'Wait a few seconds. Check the connection and permissions.'},{status:409});
 return privateJson({ok:true});
}
