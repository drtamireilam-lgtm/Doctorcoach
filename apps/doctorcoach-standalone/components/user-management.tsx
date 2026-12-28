'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useLanguage} from './language-provider';
import type {ManagedUser,ManagedRole,GuidanceMode} from '../standalone/user-management';
type Data={users:ManagedUser[];coaches:{user_id:string;display_name:string}[];hasMore:boolean;coachesTruncated:boolean;permission:'owner'|'secretary';viewerId:string};
type Draft={guidanceMode:GuidanceMode|null;userId:string;version:number;role:ManagedRole|null;approval:'pending'|'approved';status:'active'|'inactive';coachId:string|null};
type Event={operation_id:string;actor_id:string;action:string;before_json:string|null;after_json:string|null;created_at:number;result:string};
const roles:ManagedRole[]=['trainee','coach','physician','dietitian'];
// Keep identifying search terms and audit targets out of request URLs.
function readManagement(body:
 | {action:'search';search:string;filter:string;page:number;expectedViewerId?:string}
 | {action:'history';userId:string;page:number;expectedViewerId:string}
){
 return fetch('/api/user-management',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify(body)});
}
export function UserManagement(){
 const {language}=useLanguage();
 const [expired,setExpired]=useState(false);
 const expire=useCallback(()=>setExpired(true),[]);
 // Unmount the whole session, including searches, audit history and any open dialog.
 if(expired)return <section className="user-management" dir={language==='en'?'ltr':'rtl'}>
  <p role="alert">{language==='en'?'Management permission required. Reload and verify your account.':'נדרשת הרשאת ניהול. טענו מחדש ובדקו באיזה חשבון אתם.'}</p>
  <button className="button secondary" onClick={()=>window.location.reload()}>{language==='en'?'Reload':'טעינה מחדש'}</button>
 </section>;
 return <ManagementSession expire={expire}/>;
}
function ManagementSession({expire}:{expire:()=>void}){
 const {language}=useLanguage(),en=language==='en',t=(he:string,english:string)=>en?english:he;
 const guidanceName=(mode:GuidanceMode|null|undefined)=>mode?({coached:t('עם מאמן','Coached'),independent:t('עצמאי','Independent'),awaiting_assignment:t('ממתין לשיוך','Awaiting Assignment')}[mode]):t('טרם הוגדר','Not configured');
 const roleName=(role:string|null)=>({trainee:t('מתאמן','Trainee'),coach:t('מאמן','Coach'),physician:t('רופא','Physician'),dietitian:t('תזונאי','Dietitian')}[role??'']??t('ממתין לשיוך תפקיד','Pending Role Assignment'));
 const [data,setData]=useState<Data|null>(null),[search,setSearch]=useState(''),[filter,setFilter]=useState('all'),[page,setPage]=useState(0),[loading,setLoading]=useState(true),[notice,setNotice]=useState(''),[error,setError]=useState(''),[draft,setDraft]=useState<Draft|null>(null),[target,setTarget]=useState<ManagedUser|null>(null),[confirmation,setConfirmation]=useState<'update'|'secretary'|null>(null),[busy,setBusy]=useState(false),[events,setEvents]=useState<Event[]|null>(null),[historyPage,setHistoryPage]=useState(0),[historyMore,setHistoryMore]=useState(false),[historyUser,setHistoryUser]=useState<ManagedUser|null>(null);
 const dialog=useRef<HTMLDialogElement>(null),saving=useRef(false),loadSequence=useRef(0),operation=useRef<string|null>(null),viewer=useRef<string|null>(null);
 const historySequence=useRef(0);
 const denied=useCallback((response:Response)=>{
  if(response.status!==401&&response.status!==403)return false;
  expire();
  return true;
 },[expire]);
 const load=useCallback(async()=>{
  const seq=++loadSequence.current;
  historySequence.current++;
  setLoading(true);setError('');
  try{
   const response=search.trim()
    ?await readManagement({action:'search',search,filter,page,expectedViewerId:viewer.current??undefined})
    :await fetch('/api/user-management?'+new URLSearchParams({filter,page:String(page)}),{cache:'no-store'});
   if(denied(response))return;
   const body=await response.json() as Data&{error?:string};
   if(seq!==loadSequence.current)return;
   if(!response.ok)throw Error(body.error??String(response.status));
   if(!body.viewerId||(viewer.current&&viewer.current!==body.viewerId)){expire();return;}
   viewer.current=body.viewerId;
   setData(body);
  }catch(e){
   if(seq===loadSequence.current){
    historySequence.current++;
    setData(null);setDraft(null);setTarget(null);setEvents(null);setConfirmation(null);setError((e as Error).message);
   }
  }finally{if(seq===loadSequence.current)setLoading(false);}
 },[search,filter,page,denied,expire]);
 const invalidate=useCallback(()=>{loadSequence.current++;historySequence.current++;},[]);
 useEffect(()=>{const timer=setTimeout(()=>void load(),200);return()=>{clearTimeout(timer);invalidate();};},[load,invalidate]);
 useEffect(()=>{const refresh=()=>{setData(null);setConfirmation(null);void load();};const visible=()=>{if(document.visibilityState==='visible')refresh();};window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',visible);return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible);};},[load]);
 useEffect(()=>{if(confirmation)dialog.current?.showModal();else dialog.current?.close();},[confirmation]);
 async function history(user:ManagedUser,nextPage=0){
  const seq=++historySequence.current;
  setError('');
  try{
   if(!viewer.current){expire();return;}
   const r=await readManagement({action:'history',userId:user.user_id,page:nextPage,expectedViewerId:viewer.current});
   if(denied(r))return;
   const body=await r.json() as {viewerId:string;events:Event[];hasMore:boolean;error:string};
   if(seq!==historySequence.current)return;
   if(!r.ok)throw Error(body.error);
   if(!viewer.current||body.viewerId!==viewer.current){expire();return;}
   setEvents(body.events);setHistoryUser(user);setHistoryPage(nextPage);setHistoryMore(body.hasMore);
  }catch(e){if(seq===historySequence.current)setError((e as Error).message);}
 }
 function edit(user:ManagedUser){setTarget(user);setDraft({guidanceMode:user.guidance_mode,userId:user.user_id,version:user.version,role:user.role,approval:user.approval==='pending'?'pending':'approved',status:user.status,coachId:user.coach_id});setNotice('');setError('');}
 function confirm(action:'update'|'secretary'){operation.current=crypto.randomUUID();setConfirmation(action);}
 async function save(){if(saving.current||!data?.viewerId||!target||!draft||!confirmation)return;saving.current=true;setBusy(true);setError('');const action=confirmation;try{const body=action==='update'?{action,...draft,confirmed:true,operationId:operation.current}:{action,userId:target.user_id,version:target.version,secretary:!target.secretary,confirmed:true,operationId:operation.current};const r=await fetch('/api/user-management',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,expectedViewerId:data.viewerId})});if(denied(r))return;const result=await r.json() as {error?:string};if(!r.ok){if(r.status===409){setConfirmation(null);setDraft(null);setTarget(null);await load();}throw Error(result.error??String(r.status));}setConfirmation(null);setDraft(null);setTarget(null);setEvents(null);setNotice(t('השינוי נשמר','Changes saved'));await load();}catch(e){setError((e as Error).message);}finally{saving.current=false;setBusy(false);}}
 const coachName=(id:string|null)=>id?(data?.coaches.find(c=>c.user_id===id)?.display_name??data?.users.find(u=>u.coach_id===id)?.coach_name??id):t('ללא שיוך','Unassigned');
 const auditFields=(json:string)=>JSON.parse(json) as Record<string,unknown>;
 const auditValue=(key:string,value:unknown):string=>key==='guidance_mode'?guidanceName(value as GuidanceMode|null):key==='role'?roleName(value as string|null):key==='coach_id'?coachName(value as string|null):key==='status'?statusName(String(value)):key==='approval'?approvalName(String(value)):value?t('כן','Yes'):t('לא','No');
 const statusName=(value:string)=>value==='active'?t('פעיל','Active'):t('לא פעיל','Inactive');
 const approvalName=(value:string)=>value==='pending'?t('ממתין לאישור','Pending'):value==='legacy'?t('משתמש קיים','Existing user'):t('מאושר','Approved');
 return <section className="user-management" dir={en?'ltr':'rtl'}><div className="workspace-heading"><div><h1>{t('ניהול משתמשים ומתאמנים','Users & Trainees Management')}</h1><p>{t('תפקידים, אישורים ושיוך למאמנים','Roles, approvals and coach assignments')}</p></div></div>
 <div className="panel um-controls"><label>{t('חיפוש לפי שם או אימייל','Search name or email')}<input type="search" maxLength={100} value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label><label>{t('סינון','Filter')}<select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}>{['all','pending',...roles,'inactive'].map(v=><option key={v} value={v}>{v==='all'?t('כולם','All'):v==='pending'?t('ממתינים לאישור','Pending approval'):v==='inactive'?t('לא פעילים','Inactive'):roleName(v)}</option>)}</select></label><button className="button secondary" disabled={loading||busy} onClick={()=>void load()}>{t('רענון','Refresh')}</button></div>
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}{loading&&<p role="status">{t('טוען משתמשים…','Loading users…')}</p>}
 {data&&<><div className="um-table panel" role="region" tabIndex={0} aria-label={t('רשימת משתמשים — ניתן לגלול אופקית','User list — horizontally scrollable')}><table><caption className="sr-only">{t('משתמשים רשומים','Registered users')}</caption><thead><tr>{[t('שם מלא','Full name'),t('אימייל','Email'),t('תפקיד מקצועי','Professional role'),t('אופן הליווי','Guidance mode'),t('מאמן אחראי','Responsible Coach'),t('סטטוס','Status'),t('תאריך הצטרפות','Joined'),t('עריכה','Edit')].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead><tbody>{data.users.map(u=><tr key={u.user_id} data-user-id={u.user_id}><td data-label={t('שם מלא','Full name')}>{u.display_name}</td><td data-label={t('אימייל','Email')} dir="ltr">{u.email}</td><td data-label={t('תפקיד מקצועי','Professional role')}>{roleName(u.role)}{u.owner===1&&<small> · {t('בעלים','Owner')}</small>}{u.secretary===1&&<small> · {t('מזכירה מורשית','Administrative secretary')}</small>}</td><td data-label={t('אופן הליווי','Guidance mode')}>{u.role==='trainee'?guidanceName(u.guidance_mode):'—'}</td><td data-label={t('מאמן אחראי','Responsible Coach')}>{coachName(u.coach_id)}</td><td data-label={t('סטטוס','Status')}><strong>{approvalName(u.approval)}</strong><br/>{statusName(u.status)}</td><td data-label={t('תאריך הצטרפות','Joined')}>{new Date(u.joined_at).toLocaleDateString(en?'en-GB':'he-IL')}</td><td><button className="text-button" disabled={busy||u.can_edit===false} onClick={()=>edit(u)} aria-label={t('עריכת ','Edit ')+u.display_name}>{t('עריכה','Edit')}</button><button className="text-button" onClick={()=>void history(u)}>{t('היסטוריה','History')}</button></td></tr>)}</tbody></table>{data.users.length===0&&<p>{t('לא נמצאו משתמשים','No users found')}</p>}</div><div className="um-pagination"><button className="button secondary" disabled={page===0||loading} onClick={()=>setPage(p=>p-1)}>{t('הקודם','Previous')}</button><span>{page+1}</span><button className="button secondary" disabled={!data.hasMore||loading} onClick={()=>setPage(p=>p+1)}>{t('הבא','Next')}</button></div></>}
 {data&&draft&&target&&<section className="panel um-editor" aria-label={t('עריכת משתמש','Edit user')}><h2>{target.display_name}</h2><p dir="ltr">{target.email}</p><fieldset disabled={busy}><legend>{t('תפקיד מקצועי אחד','One professional role')}</legend><div className="um-roles">{roles.map(role=><label key={role}><input type="radio" name="professional-role" checked={draft.role===role} onChange={()=>setDraft({...draft,role,guidanceMode:role==='trainee'?draft.guidanceMode:null,coachId:role==='trainee'?draft.coachId:null})}/>{roleName(role)}</label>)}</div></fieldset>
 <div className="um-controls"><label>{t('אישור משתמש','User approval')}<select aria-label={t('אישור משתמש','User approval')} disabled={busy} value={draft.approval} onChange={e=>setDraft({...draft,approval:e.target.value as Draft['approval'],guidanceMode:e.target.value!=='approved'&&draft.guidanceMode==='coached'?'awaiting_assignment':draft.guidanceMode,coachId:e.target.value==='approved'?draft.coachId:null})}><option value="pending">{t('ממתין לאישור','Pending')}</option><option value="approved">{t('מאושר','Approved')}</option></select></label><label>{t('סטטוס','Status')}<select disabled={busy} value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value as Draft['status'],guidanceMode:e.target.value!=='active'&&draft.guidanceMode==='coached'?'awaiting_assignment':draft.guidanceMode,coachId:e.target.value==='active'?draft.coachId:null})}><option value="active">{t('פעיל','Active')}</option><option value="inactive">{t('לא פעיל','Inactive')}</option></select></label>
 {draft.role==='trainee'&&<label>{t('אופן הליווי','Guidance mode')}<select aria-label={t('אופן הליווי','Guidance mode')} value={draft.guidanceMode??''} disabled={busy} onChange={e=>{const mode=e.target.value as GuidanceMode;setDraft({...draft,guidanceMode:mode,coachId:mode==='coached'?draft.coachId:null});}}><option value="" disabled>{t('בחר אופן ליווי — ללא שינוי אוטומטי','Choose guidance — no automatic classification')}</option>{(['coached','independent','awaiting_assignment'] as GuidanceMode[]).map(mode=><option key={mode} value={mode} disabled={mode==='coached'&&(draft.approval!=='approved'||draft.status!=='active')}>{guidanceName(mode)}</option>)}</select></label>}
 {draft.role==='trainee'&&draft.guidanceMode==='coached'&&<label>{t('מאמן אחראי','Responsible Coach')}<select aria-label={t('מאמן אחראי','Responsible Coach')} disabled={busy||draft.approval!=='approved'||draft.status!=='active'} value={draft.coachId??''} onChange={e=>setDraft({...draft,coachId:e.target.value||null})}><option value="">{t('ללא שיוך','Unassigned')}</option>{draft.coachId&&!data?.coaches.some(c=>c.user_id===draft.coachId)&&<option value={draft.coachId}>{coachName(draft.coachId)}</option>}{data?.coaches.map(c=><option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}</select></label>}</div>
 {draft.role==='trainee'&&<p className="um-entitlement" role="status">{t('מצב הגישה העצמאית הנוכחי: ','Current independent eligibility: ')}{target.independent_eligible===1?t('זכאות בתוקף. בחירת אופן הליווי אינה מאריכה אותה.','Active eligibility. Selecting guidance does not extend it.'):t('נדרשת הפעלת מסלול. הבחירה אינה מעניקה מנוי או תקופת ניסיון.','Plan activation required. Selecting guidance grants no membership or trial.')}</p>}
 {data?.coachesTruncated&&<p role="alert">{t('רשימת המאמנים ארוכה מדי. יש לצמצם לפני שיוך נוסף.','Coach list exceeds the supported selection size.')}</p>}
 <div className="um-actions"><button className="button primary" disabled={busy||!draft.role||(draft.role==='trainee'&&((!draft.guidanceMode&&target.role!=='trainee')||(draft.guidanceMode==='coached'&&!draft.coachId)))} onClick={()=>confirm('update')}>{t('סקירה ואישור','Review changes')}</button><button className="button secondary" disabled={busy} onClick={()=>{setDraft(null);setTarget(null);}}>{t('ביטול','Cancel')}</button>{data?.permission==='owner'&&<button className="button secondary" disabled={busy||target.approval==='pending'||target.status!=='active'} onClick={()=>confirm('secretary')}>{target.secretary?t('ביטול הרשאת מזכירה','Revoke secretary permission'):t('הענקת הרשאת מזכירה','Grant secretary permission')}</button>}</div></section>}
 <dialog ref={dialog} className="panel um-dialog" onCancel={e=>{if(busy)e.preventDefault();else setConfirmation(null);}} aria-labelledby="um-confirm-title"><h2 id="um-confirm-title">{t('אישור ושמירה','Confirm and save')}</h2><p>{target?.display_name} · {target?.email}</p><p><bdi>{target?.user_id}</bdi></p>{confirmation==='secretary'?<p>{target?.secretary?t('ביטול הרשאת מזכירה לחשבון זה','Revoke secretary permission for this account'):t('הענקת הרשאת מזכירה לחשבון זה','Grant secretary permission for this account')}</p>:draft&&target&&<table><thead><tr><th>{t('שדה','Field')}</th><th>{t('קודם','Before')}</th><th>{t('חדש','After')}</th></tr></thead><tbody>{[[t('תפקיד','Role'),roleName(target.role),roleName(draft.role)],[t('אישור','Approval'),approvalName(target.approval),approvalName(draft.approval)],[t('סטטוס','Status'),statusName(target.status),statusName(draft.status)],[t('אופן הליווי','Guidance mode'),guidanceName(target.guidance_mode),guidanceName(draft.guidanceMode)],[t('מאמן','Coach'),coachName(target.coach_id),coachName(draft.coachId)]].map(row=><tr key={row[0]}>{row.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table>}{error&&<p role="alert">{error}</p>}<div className="um-actions"><button className="button secondary" disabled={busy} onClick={()=>setConfirmation(null)}>{t('ביטול','Cancel')}</button><button className="button primary" disabled={busy} onClick={()=>void save()}>{busy?t('שומר…','Saving…'):t('אישור ושמירה','Confirm and save')}</button></div></dialog>
 {data&&events&&<section className="panel"><h2>{t('היסטוריה אדמיניסטרטיבית','Administrative history')} · {historyUser?.display_name}</h2>{events.length===0&&<p>{t('אין שינויים מתועדים','No recorded changes')}</p>}{events.map(e=><article key={e.operation_id}><p>{new Date(e.created_at).toLocaleString(en?'en-GB':'he-IL')} · {e.action==='user_update'?t('עדכון משתמש','User updated'):e.action==='secretary_grant'?t('הענקת הרשאת מזכירה','Secretary granted'):e.action==='secretary_revoke'?t('ביטול הרשאת מזכירה','Secretary revoked'):t('פעולה נדחתה','Denied action')} · {e.result==='success'?t('נשמר','Saved'):t('נדחה','Denied')}</p><small>{t('מזהה מבצע: ','Actor ID: ')}{e.actor_id}</small>{e.before_json&&e.after_json&&<dl className="um-audit-values">{Object.entries(auditFields(e.after_json)).map(([key,value])=><div key={key}><dt>{{guidance_mode:t('אופן הליווי','Guidance mode'),role:t('תפקיד','Role'),approval:t('אישור','Approval'),status:t('סטטוס','Status'),coach_id:t('מאמן','Coach'),secretary:t('הרשאת מזכירה','Secretary permission')}[key]??key}</dt><dd>{auditValue(key,auditFields(e.before_json!)[key])} → {auditValue(key,value)}</dd></div>)}</dl>}</article>)}<div className="um-actions"><button className="button secondary" disabled={historyPage===0} onClick={()=>historyUser&&void history(historyUser,historyPage-1)}>{t('הקודם','Previous')}</button><button className="button secondary" disabled={!historyMore} onClick={()=>historyUser&&void history(historyUser,historyPage+1)}>{t('הבא','Next')}</button><button className="button secondary" onClick={()=>{historySequence.current++;setEvents(null);setHistoryUser(null);}}>{t('סגירה','Close')}</button></div></section>}
 </section>;
}
