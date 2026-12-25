'use client';
import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {ACTIVITY_SOURCE_READ_CONFLICT,INVALID_LOCAL_DAY_WINDOW,type ActivityFeed} from '../lib/activity';
import {invalidateNativeActivity,nativeActivityObservation,nativeActivityRequest,nativeActivityTransport} from '../lib/native-activity-client';
import {createActivityRecoveryQueue,createForegroundActivityFence} from '../lib/activity-recovery-queue';
import {ShortcutSteps} from './shortcut-steps';
import {useLanguage} from './language-provider';

const subscribeNativeAvailability=()=>()=>{};
const visible=()=>document.visibilityState==='visible',online=()=>navigator.onLine!==false;
class ActivityRequestError extends Error{
 constructor(message:string,readonly status:number){super(message);}
}
function invalidateScope(scope:string){
 // A disappearing native surface must not prevent clearing private UI state.
 // The server independently checks accountScope and live authorization.
 try{invalidateNativeActivity(scope);}catch{/* best-effort native cancellation */}
}
async function activityRequest(body?:unknown,clientId?:string,signal?:AbortSignal):Promise<ActivityFeed>{
 const response=await fetch('/api/activity'+(clientId?'?clientId='+encodeURIComponent(clientId):''),{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store',signal});
 const result=await response.json().catch(()=>null) as (ActivityFeed&{error?:string})|null;if(!response.ok||!result)throw new ActivityRequestError(result?.error??'Activity data is unavailable.',response.status);return result;
}
const nativeLabels:Record<string,[string,string]>={awaiting_shortcut:['ממתין להפעלת הקיצור','Waiting for shortcut'],shortcut_expired:['יש לחדש את המפתח','Renew shortcut key'],'collection-paused':['קריאת צעדים מושהית','Step collection paused'],unavailable:['פלטפורמת הבריאות אינה זמינה','Health platform unavailable'],'provider-required':['נדרשת התקנה או עדכון של Health Connect','Install or update Health Connect'],'permission-required':['נדרשת הרשאה בהגדרות הבריאות','Health permission required'],'no-readable-data':['לא התקבלו נתונים קריאים; בדקו הרשאות ומקורות','No readable data; check permissions and sources'],'day-window-mismatch':['לא ניתן לאמת את גבולות היום','Day boundaries could not be verified'],error:['הסנכרון לא הצליח','Sync failed'],connected:['מחובר','Connected'],no_readable_data:['לא התקבלו נתונים','No readable data'],disconnected:['מנותק','Disconnected'],awaiting_permission:['ממתין להרשאה','Awaiting permission'],awaiting_native_permission:['ממתין להרשאת המכשיר','Awaiting device permission'],not_connected:['לא מחובר','Not connected']};

export function ActivityDashboard(props:{clientId?:string;expanded?:boolean}){
 // A coach changing trainees must get a fresh component even when the viewer
 // account and both trainee goal versions are identical.
 return <ActivityDashboardView key={props.clientId===undefined?'self':'client:'+props.clientId} {...props}/>;
}
function ActivityDashboardView({clientId,expanded=false}:{clientId?:string;expanded?:boolean}){
 const {language}=useLanguage(),en=language==='en',t=(he:string,english:string)=>en?english:he;
 const [feed,setFeed]=useState<ActivityFeed|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[nativeState,setNativeState]=useState(''),[consentScope,setConsentScope]=useState<string|null>(null);
 const nativeAvailable=useSyncExternalStore(subscribeNativeAvailability,()=>!!nativeActivityTransport(),()=>false);
 const current=useRef<ActivityFeed|null>(null),alive=useRef(true),lock=useRef(false),abort=useRef<AbortController|null>(null);
 const recovery=useRef<ReturnType<typeof createActivityRecoveryQueue>|null>(null);
 const foregroundOperation=useRef<{controller:AbortController;fence:ReturnType<typeof createForegroundActivityFence>}|null>(null);
 const clearScope=useCallback(()=>{
  recovery.current?.cancel();
  const previous=current.current;current.current=null;setFeed(null);setConsentScope(null);setNativeState('');
  if(previous&&!clientId)invalidateScope(previous.accountScope);
 },[clientId]);
 // Shared data must not be retained as an offline cache. A hidden tab or
 // connectivity loss retires pending shared reads (or goal acknowledgements).
 // The server may already have applied a mutation; the next read is canonical.
 const suspendSharedView=useCallback(()=>{
  if(!clientId)return;
  abort.current?.abort();abort.current=null;lock.current=false;
  clearScope();setBusy(false);setError('');
 },[clientId,clearScope]);
 const accept=useCallback((next:ActivityFeed,controller:AbortController)=>{
  if(!alive.current||controller.signal.aborted||abort.current!==controller)return false;
  if(clientId&&(document.visibilityState!=='visible'||navigator.onLine===false)){suspendSharedView();return false;}
  if(current.current&&current.current.accountScope!==next.accountScope)clearScope();
  if(!clientId&&next.collectionAllowed!==true){
   setConsentScope(null);setNativeState('');
   if(current.current?.collectionAllowed===true)invalidateScope(current.current.accountScope);
  }
  current.current=next;setFeed(next);return true;
 },[clearScope,clientId,suspendSharedView]);
 const failRequest=useCallback((e:unknown,controller:AbortController,nativeFailure=false)=>{
  if(!alive.current||controller.signal.aborted)return;
  if(e instanceof ActivityRequestError&&(e.status===401||e.status===403||e.status===409&&(e.message==='Activity account changed'||e.message===ACTIVITY_SOURCE_READ_CONFLICT)))clearScope();
  else if(nativeFailure)setNativeState(e instanceof Error&&e.message===INVALID_LOCAL_DAY_WINDOW?'day-window-mismatch':'error');
  setError((e as Error).message);
 },[clearScope]);
 // Serialize refreshes alongside source/goal mutations and native reads. A
 // delayed GET must not replace a newer private feed or reset a revision.
 const begin=useCallback(()=>{
  if(lock.current||!alive.current)return null;
  lock.current=true;setBusy(true);setError('');const controller=new AbortController();abort.current=controller;return controller;
 },[]);
 const finish=useCallback((controller:AbortController)=>{
  if(abort.current!==controller)return;abort.current=null;lock.current=false;
  if(alive.current){setBusy(false);recovery.current?.settled();}
 },[]);
 const reload=useCallback(async()=>{
  if(clientId&&(document.visibilityState!=='visible'||navigator.onLine===false)){suspendSharedView();return;}
  const controller=begin();if(!controller)return;
  // A new authorization check supersedes the previous shared snapshot.
  if(clientId)clearScope();
  try{const next=await activityRequest(undefined,clientId,controller.signal);accept(next,controller);}
  catch(e){failRequest(e,controller);}finally{finish(controller);}
 },[accept,begin,clearScope,clientId,failRequest,finish,suspendSharedView]);
 const mutate=async(body:Record<string,unknown>)=>{
  if(clientId&&(document.visibilityState!=='visible'||navigator.onLine===false)){suspendSharedView();return false;}
  const saved=current.current;if(!saved)return false;const controller=begin();if(!controller)return false;
  if(clientId)clearScope();
  try{const next=await activityRequest({...body,...(clientId&&body.action==='goal'?{clientId}:{}),accountScope:saved.accountScope},undefined,controller.signal);
   return accept(next,controller)&&next.accountScope===saved.accountScope;
  }catch(e){failRequest(e,controller);return false;}finally{finish(controller);}
 };
 const synchronize=useCallback(async(connectScope?:string)=>{
  const saved=current.current,connect=connectScope!==undefined;
  if(!saved||clientId||!visible()||!online()||!nativeActivityTransport()||connect&&connectScope!==saved.accountScope||!connect&&(saved.connection?.platform==='apple_shortcuts'||!saved.connection||saved.connection.status==='disconnected'))return;
  const controller=begin();if(!controller)return;
  const fence=createForegroundActivityFence(controller,visible,online);
  foregroundOperation.current={controller,fence};
  const currentForeground=()=>alive.current&&abort.current===controller&&fence.current();
  try{
   if(!currentForeground())return;
   const fresh=await activityRequest(undefined,undefined,controller.signal);
   if(!currentForeground()||!accept(fresh,controller)||fresh.accountScope!==saved.accountScope||fresh.collectionAllowed!==true)return;
   if(!connect&&fresh.connection?.platform==='apple_shortcuts')return;
   if(!connect&&(!fresh.connection||fresh.connection.status==='disconnected'))return;
   if(!currentForeground())return;
   await nativeActivityRequest({command:'bind',accountScope:fresh.accountScope},undefined,window,60000,controller.signal);
   if(!currentForeground())return;
   const read=async(source:ActivityFeed,command:'connect'|'sync')=>{
    // A connect may present actual OS permission/installation UI. Do not
    // treat its temporary loss of visibility as consent withdrawal, but
    // never use its result for a mutation unless the page is foreground.
    fence.permissionPrompt(command==='connect');
    try{return await nativeActivityRequest({command,accountScope:source.accountScope,connection:source.connection?{id:source.connection.id,generation:source.connection.generation}:undefined,revision:(source.connection?.revision??0)+1},undefined,window,60000,controller.signal);}
    finally{fence.permissionPrompt(false);}
   };
   let result=await read(fresh,connect?'connect':'sync');
   if(!currentForeground())return;
   let observation=nativeActivityObservation(result,connect||fresh.connection?.platform==='apple_shortcuts'?undefined:fresh.connection?.platform);setNativeState(result.status);
   let connected=fresh;
   // A failed explicit attempt to connect a different platform must not
   // relabel the existing source's status or revoke its active grant.
   if(connect&&!observation&&fresh.connection?.platform!==result.platform)return;
   if(connect&&observation){
    if(!currentForeground())return;
    const expectedSource=fresh.connection?{id:fresh.connection.id,generation:fresh.connection.generation,version:fresh.connection.version}:null;
    connected=await activityRequest({action:'connect',accountScope:fresh.accountScope,expectedSource,platform:observation.platform,timezone:observation.timezone,consent:true},undefined,controller.signal);
    if(!currentForeground()||!accept(connected,controller)||connected.accountScope!==fresh.accountScope||connected.collectionAllowed!==true||!connected.connection||connected.connection.status==='disconnected')return;
    // The permission/zone probe preceded source rotation. Discard its count
    // and capture a new observation only after receiving the new version.
    result=await read(connected,'sync');
    if(!currentForeground())return;
    if(connected.connection.platform==='apple_shortcuts')return;
    observation=nativeActivityObservation(result,connected.connection.platform);setNativeState(result.status);
   }
   if(!currentForeground()||!connected.connection||connected.connection.status==='disconnected')return;
   const source={accountScope:connected.accountScope,connectionId:connected.connection.id,generation:connected.connection.generation,version:connected.connection.version};
   if(result.status!=='ok'){
    const updated=await activityRequest({action:'read-status',...source,status:result.status},undefined,controller.signal);
    if(currentForeground())accept(updated,controller);return;
   }
   if(observation){const updated=await activityRequest({action:'sync',...source,revision:connected.connection.revision+1,timezone:observation.timezone,days:observation.days},undefined,controller.signal);if(currentForeground())accept(updated,controller);}else accept(connected,controller);
  }catch(e){failRequest(e,controller,true);}
  finally{if(foregroundOperation.current?.controller===controller)foregroundOperation.current=null;finish(controller);}
 },[accept,begin,clientId,failRequest,finish]);
 useEffect(()=>{alive.current=true;const timer=setTimeout(()=>void reload(),0);return()=>{clearTimeout(timer);alive.current=false;abort.current?.abort();abort.current=null;lock.current=false;if(current.current&&!clientId)invalidateScope(current.current.accountScope);};},[reload,clientId]);
 const scope=feed?.accountScope,connectionId=feed?.connection?.id;
 useEffect(()=>{if(scope&&connectionId&&!clientId){const timer=setTimeout(()=>void synchronize(),0);return()=>clearTimeout(timer);}},[scope,connectionId,clientId,synchronize]);
 // Re-read the OS aggregate after visible connectivity recovery. No health
 // payload is persisted in the browser, and the normal scope/revision gates
 // still apply. OS/network events are best effort; the timer is a fallback.
 useEffect(()=>{
  const visibleOnline=()=>visible()&&online();
  const queue=createActivityRecoveryQueue(()=>alive.current&&!lock.current&&visibleOnline(),()=>{
   const connection=current.current?.connection;
   // Coach/PWA/disconnected views cannot read the OS, but still revalidate
   // access on return and connectivity recovery instead of retaining stale data.
   if(clientId||!nativeActivityTransport()||!connection||connection.platform==='apple_shortcuts'||connection.status==='disconnected')void reload();
   else void synchronize();
  });
  recovery.current=queue;
  const suspend=()=>{suspendSharedView();foregroundOperation.current?.fence.suspend();};
  const open=()=>{
   if(!visibleOnline()){suspend();return;}
   // Online/visible recovery while a request owns the lock is not lost.
   // The exact request's settlement drains at most one pending refresh.
   queue.request();
  };
  const timer=setInterval(open,300000);document.addEventListener('visibilitychange',open);window.addEventListener('online',open);window.addEventListener('offline',suspend);
  return()=>{queue.cancel();if(recovery.current===queue)recovery.current=null;clearInterval(timer);document.removeEventListener('visibilitychange',open);window.removeEventListener('online',open);window.removeEventListener('offline',suspend);};
 },[clientId,reload,synchronize,suspendSharedView]);
 const status=!clientId&&feed&&feed.collectionAllowed!==true?'collection-paused':nativeState&&nativeState!=='ok'?nativeState:feed?.connection?.status??'not_connected',label=clientId&&!feed?t('גישה לצעדים משותפים אינה מאומתת כרגע','Shared step access is not currently verified'):nativeLabels[status]?.[en?1:0]??status,steps=feed?.summary.today??null,target=feed?.goal?.dailyTarget??null;
 const display=(n:number|null)=>n===null?'—':new Intl.NumberFormat(en?'en-US':'he-IL').format(n);
 const days=feed?.days.slice().sort((a,b)=>b.date.localeCompare(a.date))??[];
 return <section className="panel activity-card" data-no-translate dir={en?'ltr':'rtl'} aria-label={t('צעדים ופעילות יומית','Steps and daily activity')}>
  <div className="section-heading compact"><h2>{t('הצעדים שלך','Your steps')}</h2><span className="care-pill" role="status">{label}</span></div>
  <div className="activity-step-total"><strong>{display(steps)}</strong><span>{target!==null?` / ${display(target)}`:feed?t(' ללא יעד שנקבע',' No goal set'):''}</span></div>
  {steps!==null&&target!==null&&<><progress max={target} value={Math.min(steps,target)} aria-label={t('התקדמות ליעד הצעדים','Step goal progress')}/><p>{Math.round(steps/target*100)}% {t('מהיעד האישי','of your personal goal')}</p></>}
  <p>{t('ממוצע בשבעת הימים האחרונים','Average over the last seven days')}: {display(feed?.summary.weeklyAverage??null)} · {display(feed?.summary.observedDays??null)} {t('ימים עם נתונים','days with data')}{feed?.goal?.weeklyTarget!=null?` · ${t('יעד ממוצע','Average target')}: ${display(feed.goal.weeklyTarget)}`:''}</p>
  <p className="care-muted">{t('הממוצע משתמש רק בימים עם נתונים ועשוי לכלול את היום החלקי. נתונים חסרים אינם אפס.','The average uses observed days only and may include today’s partial data. Missing data is not zero.')}</p>
  <small>{t('סנכרון מוצלח אחרון','Last successful sync')}: {feed?.connection?.lastSyncAt?new Date(feed.connection.lastSyncAt).toLocaleString(en?'en-US':'he-IL'):'—'}</small>
  {['permission-required','provider-required','unavailable','error','day-window-mismatch','no-readable-data','no_readable_data'].includes(status)&&<p className="care-muted">{t('סכומים שסונכרנו בעבר מוצגים עם זמן הסנכרון האחרון; הגישה הנוכחית אינה מאומתת.','Previously synced totals retain their last sync time; current read access is not confirmed.')}</p>}
  {!clientId&&feed&&feed.collectionAllowed!==true&&<p className="care-muted" role="status">{t('קריאת צעדים מושהית. יש לעדכן את הסכמות האפליקציה בתיק שלי. נתונים קודמים נשמרים.','Step collection paused. Update the app consents in My File. Previous data is retained.')}</p>}
  {feed?.connection&&<p className="care-muted">{feed.connection.platform==='apple_shortcuts'?'Apple Shortcuts':feed.connection.platform==='healthkit'?'Apple Health':'Health Connect'} · {feed.connection.timezone}</p>}
  {clientId&&feed&&<ActivityGoals key={feed.accountScope+':'+(feed.goal?.version??0)} feed={feed} busy={busy} onSave={mutate}/>}
  {days.some(d=>d.boundaryChange)&&<p className="care-muted">{t('אזור הזמן השתנה. חלונות יום חופפים אינם מחוברים לסכום אחד.','Timezone changed. Overlapping day windows are not added together.')}</p>}
  {!clientId&&feed&&<ShortcutSteps key={feed.accountScope} feed={feed} en={en} busy={busy} refresh={reload}/>}
  {!clientId&&<details className="activity-settings"><summary>{t('חיבור, יעד ושיתוף','Connection, goals and sharing')}</summary>
   {!nativeAvailable&&<p>{t('סנכרון אוטומטי דורש את אפליקציית DoctorCoach למכשיר תומך. גרסת הדפדפן אינה יכולה לקרוא Apple Health או Health Connect.','Automatic sync requires the DoctorCoach mobile app on a supported device. The browser cannot read Apple Health or Health Connect.')}</p>}
   <label className="activity-consent"><input type="checkbox" checked={!!feed&&consentScope===feed.accountScope} disabled={busy||feed?.collectionAllowed!==true} onChange={e=>setConsentScope(e.target.checked?feed?.accountScope??null:null)}/>{t('אני מאשר/ת קריאת סכומי צעדים יומיים בלבד. שיתוף למאמן דורש אישור נפרד.','I authorize reading daily step totals only. Coach sharing requires separate consent.')}</label>
   <div className="care-actions"><button type="button" className="button primary" disabled={!nativeAvailable||busy||feed?.collectionAllowed!==true||consentScope!==feed.accountScope} onClick={()=>{if(consentScope)void synchronize(consentScope);}}>{status==='provider-required'?t('התקנה או עדכון של Health Connect','Install or update Health Connect'):t('חיבור פלטפורמת הבריאות','Connect health platform')}</button><button type="button" className="button secondary" disabled={!nativeAvailable||busy||feed?.collectionAllowed!==true||feed?.connection?.platform==='apple_shortcuts'||!feed.connection||feed.connection.status==='disconnected'} onClick={()=>void synchronize()}>{t('סנכרון עכשיו','Sync now')}</button>{feed?.connection&&feed.connection.status!=='disconnected'&&<button type="button" className="text-button danger-text" disabled={busy} onClick={async()=>{const c=current.current?.connection;if(c&&await mutate({action:'disconnect',connectionId:c.id,generation:c.generation})){if(current.current)invalidateScope(current.current.accountScope);setNativeState('');setConsentScope(null);}}}>{t('ניתוק מקור הצעדים','Disconnect steps source')}</button>}</div>
   {feed&&<><ActivityGoals key={feed.accountScope+':'+(feed.goal?.version??0)} feed={feed} busy={busy} onSave={mutate}/><ActivitySharing key={feed.accountScope+':'+JSON.stringify(feed.shares)} feed={feed} busy={busy} onSave={mutate}/></>}
  </details>}
  {expanded&&<details open><summary>{t('מגמת 30 יום','30-day trend')}</summary>{!days.length?<p>{t('לא התקבלו נתונים','No data received')}</p>:<div className="table-scroll"><table className="weekly-table"><thead><tr><th>{t('תאריך','Date')}</th><th>{t('צעדים','Steps')}</th><th>{t('כיסוי','Coverage')}</th><th>{t('אזור זמן','Timezone')}</th></tr></thead><tbody>{days.map(d=><tr key={d.date+':'+d.timezone}><td>{d.date}</td><td>{display(d.steps)}</td><td>{d.partial?t('חלקי','Partial'):t('יום מלא','Full day')}</td><td>{d.timezone}</td></tr>)}</tbody></table></div>}</details>}
  {error&&<p className="care-error" role="alert">{error===ACTIVITY_SOURCE_READ_CONFLICT?t('מקור הצעדים השתנה בזמן הטעינה. יש לרענן את הנתונים לפני המשך הפעולה.','The steps source changed while loading. Refresh the data before continuing.'):status==='day-window-mismatch'&&error===INVALID_LOCAL_DAY_WINDOW?t('ייתכן שכללי אזור הזמן במכשיר ובאפליקציה שונים. צעדים חדשים לא נשמרו. עדכנו את המערכת ונסו לסנכרן שוב.','The device and app may use different timezone rules. No new steps were saved. Update the system and try syncing again.'):en?error:'לא ניתן להשלים את הפעולה. בדקו את החיבור, ההרשאות והערכים, ורעננו לפני ניסיון נוסף.'}</p>}<button type="button" className="text-button" disabled={busy} onClick={()=>void reload()}>{t('רענון נתונים','Refresh data')}</button>
 </section>;
}

function ActivityGoals({feed,busy,onSave}:{feed:ActivityFeed;busy:boolean;onSave:(body:Record<string,unknown>)=>Promise<boolean>}){const {language}=useLanguage(),en=language==='en';const [daily,setDaily]=useState(feed.goal?.dailyTarget?.toString()??''),[weekly,setWeekly]=useState(feed.goal?.weeklyTarget?.toString()??'');return <div className="care-form activity-goals"><h3>{en?'Personal activity goal':'יעד פעילות אישי'}</h3><p>{en?'Choose a goal suited to your plan with professional guidance when needed. No automatic increases.':'בחרו יעד המתאים לתוכנית שלכם, בהכוונה מקצועית לפי הצורך. אין העלאה אוטומטית של היעד.'}</p><div className="cardio-fields"><label>{en?'Daily steps target (optional)':'יעד צעדים יומי (רשות)'}<input type="number" min={1} max={1000000} step={1} value={daily} onChange={e=>setDaily(e.target.value)}/></label><label>{en?'Weekly average target (optional)':'יעד ממוצע שבועי (רשות)'}<input type="number" min={1} max={1000000} step={1} value={weekly} onChange={e=>setWeekly(e.target.value)}/></label></div><button type="button" className="button secondary" disabled={busy} onClick={()=>void onSave({action:'goal',dailyTarget:daily===''?null:Number(daily),weeklyTarget:weekly===''?null:Number(weekly),version:feed.goal?.version??0})}>{en?'Save goal':'שמירת יעד'}</button></div>;}

function ActivitySharing({feed,busy,onSave}:{feed:ActivityFeed;busy:boolean;onSave:(body:Record<string,unknown>)=>Promise<boolean>}){const {language}=useLanguage(),en=language==='en';const [email,setEmail]=useState(''),[steps,setSteps]=useState(false),[cardio,setCardio]=useState(false),[heartRate,setHeartRate]=useState(false);return <div className="care-form activity-sharing"><h3>{en?'Explicit coach sharing':'שיתוף מפורש למאמן'}</h3><p>{en?'Only an existing authorized coach can receive the scopes you select. Heart rate needs its own permission.':'רק מאמן מורשה שמקושר אליכם יכול לקבל את התחומים שבחרתם. דופק דורש הרשאה נפרדת.'}</p>{feed.shares.map(share=><div className="care-row" key={share.coachEmail}><span>{share.coachEmail} · {share.steps?(en?'steps ':'צעדים '):''}{share.cardio?(en?'cardio ':'אירובי '):''}{share.heartRate?(en?'heart rate':'דופק'):''}</span><button type="button" className="text-button danger-text" disabled={busy} onClick={()=>void onSave({action:'share',coachEmail:share.coachEmail,steps:false,cardio:false,heartRate:false,version:share.version})}>{en?'Revoke':'ביטול שיתוף'}</button></div>)}<label>{en?'Coach account email':'כתובת חשבון המאמן'}<input type="email" autoComplete="off" value={email} onChange={e=>setEmail(e.target.value)}/></label><div className="activity-scope-options">{[['steps',steps,setSteps,en?'Steps':'צעדים'],['cardio',cardio,setCardio,en?'Cardio summaries':'סיכומי אירובי'],['heart',heartRate,setHeartRate,en?'Heart rate':'דופק']].map(([key,checked,set,label])=><label key={String(key)}><input type="checkbox" checked={checked as boolean} onChange={e=>(set as (v:boolean)=>void)(e.target.checked)}/>{label as string}</label>)}</div><button type="button" className="button secondary" disabled={busy||!email||!steps&&!cardio&&!heartRate} onClick={()=>void onSave({action:'share',coachEmail:email,steps,cardio,heartRate,version:feed.shares.find(s=>s.coachEmail.toLowerCase()===email.trim().toLowerCase())?.version??0})}>{en?'Save sharing permissions':'שמירת הרשאות שיתוף'}</button></div>;}
