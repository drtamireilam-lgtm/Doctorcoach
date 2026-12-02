'use client';
import {useState} from 'react';
import {Target,ChevronDown,Trophy} from 'lucide-react';
import {useLanguage} from './language-provider';
import {careRequest,useCareResource,useCareAction} from '../hooks/use-care';
import {cardioChoices,type GoalBundle,type GoalKind,type GoalView} from '../lib/smart-goals';
import {shiftCalendarDay} from '../lib/training-calendar';
import {requestId} from '../lib/request-id';
import {exercises} from '../lib/content';
const endpoint='/api/personal-goals',catalog=new Map(exercises.map(e=>[e.id,e]));
type Props={ownerId?:string;clientId?:string;workspaceId?:string};
const kindLabels:Record<GoalKind,[string,string]>={strength:['כוח · משקל שבוצע','Strength · recorded load'],workouts:['התמדה · אימונים מתועדים','Consistency · recorded workouts'],duration:['סיבולת · משך פעילות','Endurance · activity duration'],distance:['סיבולת · מרחק פעילות','Endurance · activity distance'],rom:['שיקום · טווח תנועה','Recovery · range of motion']};
const stateLabels:Record<GoalView['progress']['state'],[string,string]>={pending:['ממתין לאישור שלך','Awaiting acceptance'],archived:['בארכיון','Archived'],upcoming:['טרם התחיל','Upcoming'],'no-data':['טרם נמדד','Not recorded yet'],'in-progress':['בתהליך','In progress'],achieved:['היעד הושג','Target reached'],ended:['תקופת היעד הסתיימה','Goal period ended']};
const number=(n:number,en:boolean)=>new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:2}).format(n);
const unit=(kind:GoalKind,en:boolean)=>({strength:en?'kg':'ק״ג',workouts:en?'workouts':'אימונים',duration:en?'min':'דק׳',distance:en?'m':'מ׳',rom:'°'}[kind]);
function title(g:GoalView,b:GoalBundle,en:boolean){
 if(g.kind==='strength'){const c=b.strength.find(c=>c.key===g.selector.exerciseId),e=catalog.get(g.selector.exerciseId??'');return (en?c?.labelEn??e?.en??c?.label:c?.label??e?.name)??kindLabels.strength[en?1:0];}
 if(g.kind==='duration'||g.kind==='distance'){const c=cardioChoices(g.kind).find(c=>c.key===g.selector.activityId);return (en?c?.labelEn:c?.label)??kindLabels[g.kind][en?1:0];}
 if(g.kind==='rom')return [g.selector.region,g.selector.side,g.selector.motion,g.selector.response,g.selector.episodeId?(en?'Episode ':'אירוע מעקב ')+g.selector.episodeId.slice(0,6):''].filter(Boolean).join(' · ');
 return kindLabels.workouts[en?1:0];
}
export function SmartGoals(props:Props){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[open,setOpen]=useState(!props.clientId);
 return <section className="panel dc-goals-shell" data-no-translate dir={en?'ltr':'rtl'} data-smart-goals><header className="dc-goals-heading"><div><span className="eyebrow">Smart Goals 13.0</span><h3><Target size={21}/> {props.clientId?t('יעדים משותפים','Shared goals'):t('היעדים שלי','My goals')}</h3></div>{props.clientId&&<button type="button" className="button secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?t('סגירה','Close'):t('פתיחת יעדים','Open goals')} <ChevronDown size={16}/></button>}</header>{open&&<GoalBody key={(props.clientId??props.ownerId??'self')+':'+(props.workspaceId??'')} {...props}/>}</section>;
}
function GoalBody({ownerId,clientId,workspaceId}:Props){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const url=endpoint+(clientId?'?client='+encodeURIComponent(clientId)+(workspaceId?'&workspace='+encodeURIComponent(workspaceId):''):'');
 const r=useCareResource<GoalBundle>(url),action=useCareAction(),[all,setAll]=useState(false),[creating,setCreating]=useState(false),[editing,setEditing]=useState<string|null>(null);
 const b=r.error?null:r.data;
 if(r.loading&&!b)return <p role="status">{t('טוענים יעדים…','Loading goals…')}</p>;
 if(!b||b.ownerId!==(clientId??ownerId??b.ownerId)||b.coach!==!!clientId)return <p role="status" className="care-muted">{t('יעדים אינם זמינים כרגע.','Goals are currently unavailable.')} <button type="button" className="text-button" onClick={()=>void r.reload()}>{t('רענון','Refresh')}</button></p>;
 async function write(p:object){if(!b)return false;const ok=await action.run(()=>careRequest(endpoint,{...p,expectedOwnerId:b.ownerId,clientId,workspaceId}),t('היעד עודכן.','Goal updated.'));await r.reload();return !!ok;}
 const current=b.goals.filter(g=>g.status!=='archived'),ordered=[...current].sort((a,b)=>Number(b.status==='proposed')-Number(a.status==='proposed')||Number(a.progress.state==='achieved')-Number(b.progress.state==='achieved'));
 const visible=all?ordered:ordered.slice(0,3);
 return <div className="dc-goals-content">
  <p className="care-muted">{b.coach?t('הצעת יעדים לכוח ולהתמדה בתוכנית ששויכה על ידך. המתאמן מאשר את ההצעה לפני הפעלתה.','Propose strength and consistency targets for your assigned program. The trainee must accept.'):t('הגדירו מה חשוב לכם. ההתקדמות מתעדכנת מהאימונים והמדידות שנשמרו.','Set what matters to you. Progress updates from saved workouts and measurements.')}</p>
  {!current.length&&<p>{t('עדיין אין יעדים פעילים.','No active goals yet.')}</p>}
  {visible.map(g=><article key={g.id} className="dc-goal-card" data-goal={g.kind} data-goal-state={g.progress.state}>
   <div className="dc-goal-heading"><strong><bdi>{title(g,b,en)}</bdi></strong><span className="care-pill" data-goal-badge={g.progress.state}>{g.progress.state==='pending'&&b.coach?t('ממתין לאישור המתאמן','Awaiting trainee acceptance'):stateLabels[g.progress.state][en?1:0]}</span></div>
   <p><bdi>{g.startDay} – {g.endDay}</bdi>{g.shared&&<> · {t('יעד משותף','Shared goal')}</>}</p>
   {g.status==='active'&&<><strong className="dc-goal-value"><bdi>{g.progress.current===null?'—':number(g.progress.current,en)} / {number(g.target,en)} {unit(g.kind,en)}</bdi></strong>
   {g.progress.percent!==null&&<><div className="dc-coach-bar" role="progressbar" aria-label={t('התקדמות ביחס ליעד','Progress toward target')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(g.progress.percent)}><i style={{width:g.progress.percent+'%'}}/></div><div className="dc-goal-milestones">{[25,50,75,100].map(n=><span key={n} data-achieved={g.progress.milestone!==null&&g.progress.milestone>=n}>{n}%</span>)}</div></>}
   {g.progress.achievementDay&&<p className="dc-goal-achievement"><Trophy size={16}/> {t('הושג לפי תיעוד','Reached in saved records')} · <bdi>{g.progress.achievementDay}</bdi></p>}
   {g.progress.partial&&<p className="care-muted">{t('היסטוריה חלקית; מוצגים רק נתונים זמינים.','Limited history; available data only.')}</p>}
   {g.kind==='rom'&&<small>{t('לפי המדידה האחרונה המתאימה בלבד. אין בכך אישור רפואי.','Latest matching measurement only; not medical clearance.')}</small>}</>}
   {g.status==='proposed'&&<p>{t('יעד מוצע:','Proposed target:')} <bdi>{number(g.target,en)} {unit(g.kind,en)}</bdi></p>}
   {g.shared&&!g.shareAvailable&&<p className="care-muted">{g.status==='proposed'?t('השיוך השתנה. לא ניתן לאשר יעד זה.','Assignment changed; this goal cannot be accepted.'):t('התוכנית המקורית אינה משותפת עוד למאמן. מוצג התיעוד הקיים בלבד.','The original program is no longer shared with the coach. Recorded history only.')}</p>}
   <div className="dc-goal-actions">
   {!b.coach&&g.status==='proposed'&&g.shareAvailable&&<button type="button" className="button primary" disabled={action.busy||g.endDay<b.today} onClick={()=>void write({action:'accept',id:g.id,version:g.version})}>{t('אישור יעד','Accept goal')}</button>}
   {!b.coach&&!g.shared&&g.status==='active'&&g.endDay>=b.today&&<button type="button" className="button secondary" disabled={action.busy} onClick={()=>setEditing(v=>v===g.id?null:g.id)}>{t('עריכה','Edit')}</button>}
   <button type="button" className="button secondary" disabled={action.busy} onClick={()=>{if(window.confirm(t('להעביר את היעד לארכיון?','Archive this goal?')))void write({action:'archive',id:g.id,version:g.version,confirmed:true});}}>{g.status==='proposed'&&!b.coach?t('דחייה','Decline'):t('ארכיון','Archive')}</button></div>
   {editing===g.id&&<GoalEditor key={g.id+':'+g.version} bundle={b} existing={g} busy={action.busy} onSave={async p=>{if(await write(p))setEditing(null);}}/>}
  </article>)}
  {ordered.length>3&&<button type="button" className="button secondary" onClick={()=>setAll(v=>!v)}>{all?t('פחות יעדים','Fewer goals'):t('כל היעדים','All goals')+' ('+ordered.length+')'}</button>}
  {b.canCreate&&<button type="button" className="button primary" disabled={action.busy} onClick={()=>setCreating(v=>!v)}>{creating?t('ביטול','Cancel'):b.coach?t('הצעת יעד חדש','Propose a goal'):t('הגדרת יעד חדש','Set a new goal')}</button>}
  {creating&&<GoalEditor bundle={b} busy={action.busy} onSave={async p=>{if(await write(p))setCreating(false);}}/>}
  {b.goals.some(g=>g.status==='archived')&&<details><summary>{t('יעדים בארכיון','Archived goals')}</summary>{b.goals.filter(g=>g.status==='archived').map(g=><p key={g.id}>{title(g,b,en)} · <bdi>{number(g.target,en)} {unit(g.kind,en)}</bdi></p>)}</details>}
  {action.error&&<p role="alert">{action.error}</p>}{action.message&&<p role="status">{action.message}</p>}
  <small className="care-muted">{t('מדדים מתוך תיעוד בלבד. יעדים אינם משנים תוכנית אימונים או קובעים כשירות רפואית.','Recorded metrics only. Goals do not change a training program or determine medical clearance.')}</small>
 </div>;
}
function GoalEditor({bundle:b,busy,existing,onSave}:{bundle:GoalBundle;busy:boolean;existing?:GoalView;onSave:(p:object)=>Promise<void>}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const [kind,setKind]=useState<GoalKind>(existing?.kind??'workouts'),[choice,setChoice]=useState(''),[target,setTarget]=useState(existing?String(existing.target):''),[start,setStart]=useState(existing?.startDay??b.today),[end,setEnd]=useState(existing?.endDay??shiftCalendarDay(b.today,30)),[id]=useState(()=>requestId());
 const options=kind==='strength'?b.strength:kind==='rom'?b.rom:kind==='duration'||kind==='distance'?cardioChoices(kind):[];
 const valid=!!target&&Number.isFinite(Number(target))&&Number(target)>0&&(kind==='workouts'||!!existing||options.some(o=>o.key===choice))&&!!start&&!!end&&end>=start&&end>=b.today;
 return <div className="dc-goal-editor care-stack">
  {!existing&&<label className="care-field">{t('סוג יעד','Goal type')}<select value={kind} onChange={e=>{setKind(e.target.value as GoalKind);setChoice('');setTarget('')}} disabled={busy}>{(b.coach?['strength','workouts'] as const:['strength','workouts','duration','distance','rom'] as const).map(k=><option key={k} value={k}>{kindLabels[k][en?1:0]}</option>)}</select></label>}
  {!existing&&kind!=='workouts'&&<label className="care-field">{t('מדד למעקב','Measurement to track')}<select value={choice} onChange={e=>setChoice(e.target.value)} disabled={busy}><option value="">{t('בחרו מדד','Choose a measurement')}</option>{options.map(o=><option key={o.key} value={o.key}>{en?o.labelEn??o.label:o.label}</option>)}</select></label>}
  {!existing&&kind==='rom'&&!options.length&&<p>{t('יש לתעד מדידת טווח תנועה באזור השיקום תחילה.','Record a range-of-motion measurement in recovery first.')}</p>}
  <label className="care-field">{t('ערך היעד','Target')} ({unit(kind,en)})<input type="number" min={kind==='workouts'?1:0.01} step={kind==='workouts'?1:'any'} value={target} onChange={e=>setTarget(e.target.value)} disabled={busy}/></label>
  {!existing&&<label className="care-field">{t('תחילת מעקב','Tracking start')}<input type="date" value={start} min={shiftCalendarDay(b.today,-365)} max={shiftCalendarDay(b.today,365)} onChange={e=>setStart(e.target.value)} disabled={busy}/></label>}
  <label className="care-field">{t('תאריך יעד','Target date')}<input type="date" value={end} min={start>b.today?start:b.today} max={shiftCalendarDay(b.today,365)} onChange={e=>setEnd(e.target.value)} disabled={busy}/></label>
  <small>{kind==='strength'?t('משקל כולל מרבי שנרשם בסט שבוצע, לא e1RM.','Best recorded total load on a completed set, not e1RM.'):kind==='workouts'&&b.coach?t('אימוני כוח מתועדים מהתוכנית הנוכחית בלבד.','Recorded strength workouts from the current plan only.'):kind==='duration'||kind==='distance'?t('הביצוע הטוב ביותר בפעילות אחת בתקופה.','Best single recorded activity in the period.'):kind==='rom'?t('מעקב אחר ערך מדידה שנבחר, לא המלצה טיפולית.','Tracking a selected measurement, not treatment advice.'):t('ספירת אימונים מתועדים בתקופה.','Count of recorded workouts in the period.')}</small>
  <button type="button" className="button primary" disabled={busy||!valid} onClick={()=>void onSave(existing?{action:'edit',id:existing.id,version:existing.version,target:Number(target),endDay:end}:{action:'create',id,version:0,kind,choice,target:Number(target),startDay:start,endDay:end})}>{b.coach?t('שמירת הצעה','Save proposal'):t('שמירת יעד','Save goal')}</button>
 </div>;
}
