import {healthConsentGuard,requireHealthConsent} from './consent-server.ts';
import {ACTIVITY_SOURCE_READ_CONFLICT,fail,record,integer,timezone,parseDays,requireNativeReportingWindow,localDate,type ActivityFeed,type ActivityDay,type ActivityPlatform} from './activity.ts';
type User={userId:string;email:string};
type Row={id:string;platform:ActivityPlatform|'apple_shortcuts';status:string;timezone:string;last_sync_at:string|null;version:number;generation:string;revision:number;enabled:number;payload_json:string;daily_target:number|null;weekly_target:number|null;coach_email:string;steps:number;cardio:number;heart_rate:number;effective_at:string};
// Used by both foreground and scoped background snapshot writers inside
// their atomic connection UPDATE. A higher revision cannot make a delayed
// reading newer. Zone changes must also be newer than disjoint stored days.
export function stepObservationFreshnessGuard(serialized:string,zone:string){
 return {sql:`NOT EXISTS(
    SELECT 1 FROM json_each(?) incoming JOIN activity_step_days previous
      ON previous.owner_id=activity_connections.owner_id
      AND previous.connection_id=activity_connections.id
      AND previous.generation=activity_connections.generation
      AND previous.activity_date=json_extract(incoming.value,'$.date')
    WHERE julianday(json_extract(previous.payload_json,'$.observedAt'))>
          julianday(json_extract(incoming.value,'$.observedAt'))
  ) AND (timezone=? OR NOT EXISTS(
    SELECT 1 FROM activity_step_days previous
    WHERE previous.owner_id=activity_connections.owner_id
      AND previous.connection_id=activity_connections.id
      AND previous.generation=activity_connections.generation
      AND julianday(json_extract(previous.payload_json,'$.observedAt'))>
        (SELECT MAX(julianday(json_extract(value,'$.observedAt'))) FROM json_each(?))
  ))`,args:[serialized,zone,serialized]};
}
export function activityStore(db:D1Database){
 const relationship=(owner:string,email:string,viewerId?:string)=>{const consent=healthConsentGuard(owner);return {sql:`(EXISTS(SELECT 1 FROM care_connections c JOIN care_staff s ON s.email=c.staff_email WHERE c.client_id=? AND c.staff_email=? AND c.active=1 AND c.scope='care' AND s.active=1 AND s.role='coach') OR EXISTS(SELECT 1 FROM workspace_clients m JOIN coach_workspaces w ON w.id=m.workspace_id WHERE m.client_id=? AND m.state='active' AND w.owner_email=? ${viewerId?'AND w.owner_id=?':''} AND w.state='active' AND w.license_until>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND ${consent.sql}`,args:[owner,email.toLowerCase(),owner,email.toLowerCase(),...(viewerId?[viewerId]:[]),...consent.args]};};
 const accessGuard=(user:User,owner:string)=>{
  if(user.userId===owner)return {sql:'1=1',args:[] as string[]};
  const g=relationship(owner,user.email,user.userId);
  return {sql:`EXISTS(SELECT 1 FROM activity_shares WHERE owner_id=? AND coach_email=? AND steps=1 AND ${g.sql})`,args:[owner,user.email.toLowerCase(),...g.args]};
 };
 async function allowed(user:User,owner:string){if(user.userId===owner)return;const g=accessGuard(user,owner);const row=await db.prepare(`SELECT 1 WHERE ${g.sql}`).bind(...g.args).first();if(!row)fail('Activity access denied',403);}
 // Revalidate the exact source (including absence) AND access in a single
 // final SQL read. A disconnected/replaced source or intervening revision
 // must not return its old rows as though they were currently accessible.
 // This is a read linearization point, not a claim that permissions cannot
 // change again after the response leaves the database.
 async function confirmFeedState(user:User,owner:string,c:Row|null,foreground:boolean){
  const access=accessGuard(user,owner);
  const latest='SELECT id,generation,version,revision,enabled FROM activity_connections WHERE owner_id=? ORDER BY enabled DESC,created_at DESC,id DESC LIMIT 1';
  const current=c?`EXISTS(SELECT 1 FROM (${latest}) WHERE id=? AND generation=? AND version=? AND revision=? AND enabled=?)`:`NOT EXISTS(${latest})`;
  const currentArgs=c?[owner,c.id,c.generation,c.version,c.revision,c.enabled]:[owner];
  const eligibility=foreground&&user.userId===owner?healthConsentGuard(owner):null;
  const checked=await db.prepare(`SELECT CASE WHEN (${access.sql}) THEN 1 ELSE 0 END AS allowed,
    CASE WHEN (${current}) THEN 1 ELSE 0 END AS source_current
    ${eligibility?`, CASE WHEN (${eligibility.sql}) THEN 1 ELSE 0 END AS collection_allowed`:''}`)
   .bind(...access.args,...currentArgs,...(eligibility?.args??[]))
   .first<{allowed:number;source_current:number;collection_allowed?:number}>();
  if(!checked?.allowed)fail('Activity access denied',403);
  if(!checked.source_current)fail(ACTIVITY_SOURCE_READ_CONFLICT,409);
  return eligibility?{collectionAllowed:checked.collection_allowed===1}:{};
 }
 async function feed(user:User,owner=user.userId,foreground=false):Promise<ActivityFeed>{await allowed(user,owner);const c=await db.prepare('SELECT * FROM activity_connections WHERE owner_id=? ORDER BY enabled DESC,created_at DESC,id DESC LIMIT 1').bind(owner).first<Row>();const rows=c?.enabled?await db.prepare('SELECT payload_json FROM activity_step_days WHERE owner_id=? AND connection_id=? AND generation=? ORDER BY activity_date DESC,revision DESC').bind(owner,c.id,c.generation).all<Row>():{results:[]};const dates=new Set<string>();const days=rows.results.map(r=>JSON.parse(r.payload_json) as ActivityDay).filter(d=>{if(dates.has(d.date))return false;dates.add(d.date);return true;}).slice(0,35).map((d,i,all)=>({...d,...(all.some((other,j)=>Math.abs(i-j)===1&&other.timezone!==d.timezone)?{boundaryChange:true}:{})}));const goalRows=await db.prepare('SELECT * FROM activity_step_goals WHERE owner_id=? ORDER BY version').bind(owner).all<Row>();const g=goalRows.results.at(-1);const shares=user.userId===owner?(await db.prepare('SELECT * FROM activity_shares WHERE owner_id=?').bind(owner).all<Row>()).results:[];if(c?.enabled&&c.platform==='apple_shortcuts'){const shortcut=JSON.parse(c.payload_json||'{}');if(shortcut.grantVersion!==c.version||!(shortcut.expires>Date.now()))c.status='shortcut_expired';}const eligibility=await confirmFeedState(user,owner,c,foreground);const today=localDate(Date.now(),c?.timezone??'UTC'),cutoff=new Date(Date.parse(today+'T00:00:00Z')-6*86400000).toISOString().slice(0,10);const observed:ActivityDay[]=[];for(const d of days.filter(d=>d.date>=cutoff&&d.date<=today&&d.steps!==null)){if(!observed.some(other=>d.startAt<other.endAt&&d.endAt>other.startAt))observed.push(d);}return {accountScope:user.userId,...eligibility,connection:c?{id:c.id,platform:c.platform,status:c.status,timezone:c.timezone,lastSyncAt:c.last_sync_at,version:c.version,generation:c.generation,revision:c.revision}:null,days,goal:g?{dailyTarget:g.daily_target,weeklyTarget:g.weekly_target,version:g.version}:null,goals:goalRows.results.map(g=>({dailyTarget:g.daily_target,weeklyTarget:g.weekly_target,effectiveAt:g.effective_at,version:g.version})),shares:shares.map(s=>({coachEmail:s.coach_email,steps:!!s.steps,cardio:!!s.cardio,heartRate:!!s.heart_rate,version:s.version})),summary:{today:days.find(d=>d.date===today)?.steps??null,weeklyAverage:observed.length?observed.reduce((n,d)=>n+d.steps!,0)/observed.length:null,observedDays:observed.length}};}
 // Public owner feed exposes only collection eligibility. The same final
 // read verifies the live source, sharing and (for the owner) app consent.
 async function foregroundFeed(user:User,owner=user.userId){return feed(user,owner,true);}
 // Internal historical contracts can still exercise mutate directly. Every
 // browser/WebView API mutation must go through mutateForeground, so an old
 // cached client without a pre-read version fails closed.
 async function mutate(user:User,input:unknown,foreground=false){const p=record(input);if(p.accountScope!==user.userId)fail('Activity account changed',409);const owner=p.action==='goal'&&typeof p.clientId==='string'?p.clientId:user.userId;const now=new Date().toISOString();if(p.action==='connect'){
  if(p.consent!==true)fail('Explicit activity source consent required');
  if(p.platform!=='healthkit'&&p.platform!=='health_connect')fail('Invalid platform');
  const zone=timezone(p.timezone),id=crypto.randomUUID(),generation=crypto.randomUUID(),consent=healthConsentGuard(owner);
  await requireHealthConsent(db,owner);
  // Recheck current app consent inside BOTH statements of the atomic source
  // rotation. For the browser path, require the exact source state captured
  // before the native probe. An intervening disconnect/rotation cannot be
  // silently undone. changes() is the direct UPDATE count in this same batch.
  let expected={sql:'1=1',args:[] as (string|number)[]};
  if(foreground){
   if(p.expectedSource===null)expected={sql:'NOT EXISTS(SELECT 1 FROM activity_connections WHERE owner_id=?)',args:[owner]};
   else {
    const source=record(p.expectedSource);
    if(typeof source.id!=='string'||typeof source.generation!=='string')fail('Invalid expected activity source');
    const version=integer(source.version,1,2147483647);
    expected={sql:`EXISTS(SELECT 1 FROM (SELECT id,generation,version FROM activity_connections
      WHERE owner_id=? ORDER BY enabled DESC,created_at DESC,id DESC LIMIT 1)
      WHERE id=? AND generation=? AND version=?)`,args:[owner,source.id,source.generation,version]};
   }
  }
  await db.batch([
   db.prepare(`UPDATE activity_connections SET enabled=0,status='disconnected',revoked_at=?,version=version+1 WHERE owner_id=? AND enabled=1 AND (${consent.sql}) AND (${expected.sql})`).bind(now,owner,...consent.args,...expected.args),
   db.prepare(`INSERT INTO activity_connections(id,owner_id,platform,generation,status,timezone,created_at) SELECT ?,?,?,?,'awaiting_native_permission',?,?
     WHERE (${consent.sql}) AND (changes()=1 OR (${expected.sql})) AND NOT EXISTS(SELECT 1 FROM activity_connections WHERE owner_id=? AND enabled=1)`).bind(id,owner,p.platform,generation,zone,now,...consent.args,...expected.args,owner)
  ]);
  if(!await db.prepare('SELECT 1 FROM activity_connections WHERE owner_id=? AND id=? AND generation=? AND enabled=1').bind(owner,id,generation).first()){
   await requireHealthConsent(db,owner);fail('Connection or consent changed',409);
  }
 }
 else if(p.action==='disconnect'){const row=await db.prepare("UPDATE activity_connections SET enabled=0,status='disconnected',revoked_at=?,version=version+1 WHERE owner_id=? AND id=? AND generation=? RETURNING id").bind(now,owner,p.connectionId,p.generation).first();if(!row)fail('Connection changed',409);}
 else if(p.action==='sync'){
  await requireHealthConsent(db,owner);
  const consent=healthConsentGuard(owner);
  const c=await db.prepare('SELECT * FROM activity_connections WHERE owner_id=? AND id=? AND generation=? AND enabled=1').bind(owner,p.connectionId,p.generation).first<Row>();
  if(!c||c.platform==='apple_shortcuts')fail('Connection revoked or changed',409);
  const revision=integer(p.revision,1,2147483647),days=parseDays(p.days,c.platform as ActivityPlatform),currentTimezone=p.timezone===undefined?c.timezone:timezone(p.timezone);
  if(foreground&&p.timezone===undefined)fail('Native reporting timezone required');
  if(p.timezone!==undefined)requireNativeReportingWindow(days,currentTimezone);
  // Unreadable does not mean measured zero or successful collection. The
  // separate version-checked read-status action preserves previous totals.
  if(!days.some(d=>d.steps!==null))fail('No readable activity steps',409);
  const payload=JSON.stringify({timezone:currentTimezone,days});
  if(foreground){
   const version=integer(p.version,1,2147483647);
   // A lost acknowledgement after exactly one successful version increment
   // can be recognized without touching storage. Any intervening transition
   // (including revoke/reconsent) makes the old read obsolete.
   if(version+1===c.version&&revision===c.revision&&c.payload_json===payload&&c.status==='connected')return feed(user,owner,foreground);
   if(version!==c.version||revision!==c.revision+1)fail('Activity read version changed',409);
  }
  if(revision<c.revision||revision===c.revision&&c.payload_json!==payload)fail('Activity revision conflict',409);
  const gate=`EXISTS(SELECT 1 FROM activity_connections WHERE owner_id=? AND id=? AND generation=? AND enabled=1 AND revision=? AND payload_json=? ${foreground?"AND version=? AND status='connected'":''}) AND (${consent.sql})`,
   args=[owner,c.id,c.generation,revision,payload,...(foreground?[c.version+1]:[]),...consent.args],fresh=stepObservationFreshnessGuard(JSON.stringify(days),currentTimezone);
  // Recheck the version observed by the server as well as current app consent
  // and freshness. A consent/source transition during the request cannot be
  // overwritten by a higher revision. Exact acknowledged retries still work.
  await db.batch([
   db.prepare(`UPDATE activity_connections SET revision=?,payload_json=?,last_sync_at=?,status='connected',timezone=?,version=version+1
      WHERE owner_id=? AND id=? AND generation=? AND enabled=1 AND version=? AND revision<? AND (${fresh.sql}) AND (${consent.sql})`)
    .bind(revision,payload,now,currentTimezone,owner,c.id,c.generation,c.version,revision,...fresh.args,...consent.args),
   ...days.map(d=>db.prepare(`INSERT INTO activity_step_days(owner_id,connection_id,generation,activity_date,timezone,payload_json,revision) SELECT ?,?,?,?,?,?,? WHERE ${gate}
     ON CONFLICT(owner_id,connection_id,generation,activity_date,timezone) DO UPDATE SET payload_json=excluded.payload_json,revision=excluded.revision`)
    .bind(owner,c.id,c.generation,d.date,d.timezone,JSON.stringify(d),revision,...args))
  ]);
  const accepted=await db.prepare(`SELECT 1 WHERE ${gate}`).bind(...args).first();
  if(!accepted){await requireHealthConsent(db,owner);fail('Activity revision or consent changed',409);}
 }
 else if(p.action==='read-status'){
  if(!['permission-required','provider-required','unavailable','error','no-readable-data'].includes(p.status as string))fail('Invalid activity read status');
  const version=integer(p.version,1,2147483647);
  const consent=foreground?healthConsentGuard(owner):{sql:'1=1',args:[]};
  if(foreground)await requireHealthConsent(db,owner);
  const row=await db.prepare(`UPDATE activity_connections SET status=?,version=version+1 WHERE platform<>'apple_shortcuts' AND owner_id=? AND id=? AND generation=? AND enabled=1 AND version=? AND (${consent.sql}) RETURNING id`).bind(p.status,owner,p.connectionId,p.generation,version,...consent.args).first();
  if(!row)fail('Connection or read status changed',409);
 }
 else if(p.action==='goal'){const daily=p.dailyTarget===null?null:integer(p.dailyTarget,1),weekly=p.weeklyTarget===null?null:integer(p.weeklyTarget,1),version=integer(p.version);const guard=owner===user.userId?{sql:'1=1',args:[] as string[]}:relationship(owner,user.email,user.userId);await allowed(user,owner);const row=await db.prepare(`INSERT INTO activity_step_goals(owner_id,version,daily_target,weekly_target,author_id,author_role,effective_at) SELECT ?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(version) FROM activity_step_goals WHERE owner_id=?),0)=? AND ${guard.sql} ${owner===user.userId?'':"AND EXISTS(SELECT 1 FROM activity_shares WHERE owner_id=? AND coach_email=? AND steps=1)"} RETURNING version`).bind(owner,version+1,daily,weekly,user.userId,owner===user.userId?'owner':'coach',now,owner,version,...guard.args,...(owner===user.userId?[]:[owner,user.email.toLowerCase()])).first();if(!row)fail('Goal version or access changed',409);}
 else if(p.action==='share'){if(typeof p.coachEmail!=='string'||!/^\S+@\S+\.\S+$/.test(p.coachEmail))fail('Invalid coach email');for(const k of ['steps','cardio','heartRate'])if(typeof p[k]!=='boolean')fail('Explicit scopes required');const email=p.coachEmail.toLowerCase(),v=integer(p.version),g=relationship(owner,email);const row=await db.prepare(`INSERT INTO activity_shares(owner_id,coach_email,steps,cardio,heart_rate,version,updated_at) SELECT ?,?,?,?,?,?,? WHERE COALESCE((SELECT version FROM activity_shares WHERE owner_id=? AND coach_email=?),0)=? AND (?=0 OR ${g.sql}) ON CONFLICT(owner_id,coach_email) DO UPDATE SET steps=excluded.steps,cardio=excluded.cardio,heart_rate=excluded.heart_rate,version=excluded.version,updated_at=excluded.updated_at WHERE activity_shares.version=? RETURNING version`).bind(owner,email,p.steps?1:0,p.cardio?1:0,p.heartRate?1:0,v+1,now,owner,email,v,p.steps||p.cardio||p.heartRate?1:0,...g.args,v).first();if(!row)fail('Share version or coach relationship changed',409);}
 else fail('Invalid activity action');return feed(user,owner,foreground);}
 async function sharedScopes(user:User,owner:string){if(user.userId===owner)return {steps:true,cardio:true,heartRate:true};const g=relationship(owner,user.email,user.userId);const share=await db.prepare(`SELECT steps,cardio,heart_rate FROM activity_shares WHERE owner_id=? AND coach_email=? AND ${g.sql}`).bind(owner,user.email.toLowerCase(),...g.args).first<Row>();return {steps:!!share?.steps,cardio:!!share?.cardio,heartRate:!!share?.heart_rate};}
 async function mutateForeground(user:User,input:unknown){return mutate(user,input,true);}
 return {feed,mutate,sharedScopes,foregroundFeed,mutateForeground};
}
