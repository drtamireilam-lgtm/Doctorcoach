'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {useLoadUnit} from './load-unit-picker';
import {fromKg} from '../lib/load-units';
import {effortName,effortValue} from '../lib/effort';
import {exercises} from '../lib/content';
import {decisionKinds,decisionPriority,type ClientDecision,type DecisionKind,type DecisionPage,type DecisionReason,type ExerciseDecision} from '../lib/coach-training-decisions';

const labels:Record<DecisionKind,[string,string]>={decline:['בירידה','Declining'],plateau:['תקוע','Plateau'],progressing:['מתקדם','Progressing'],stable:['יציב','Stable'],unknown:['אין מסקנה','No conclusion']};
const reasons:Record<DecisionReason,[string,string]>={
 decline:['ירידה חוזרת בביצועים או עלייה במאמץ — לבחון התאמה ושבוע קל יותר.','Repeated decline or rising effort — review the dose and consider a lighter week.'],
 plateau:['ללא שיפור למרות מאמץ חוזר מעל היעד או חוסר בחזרות — לבחון התאמה.','No improvement despite repeated above-target effort or rep shortfalls — review the dose.'],
 progressing:['שיפור במשקל, בחזרות או במאמץ באימונים תואמים — ניתן לבחון התקדמות.','Improved load, reps or effort in comparable workouts — consider progression.'],
 stable:['ביצועים עקביים במאמץ תקין ביחס ליעד — להמשיך לעקוב.','Consistent performance within target effort — continue monitoring.'],
 insufficient:['אין מספיק אימונים תואמים לאורך זמן.','Not enough comparable workouts over time.'],
 incompatible:['ההשוואה אינה אמינה עקב שינוי מינון, נתונים חסרים או נתוני ביצוע לא תואמים.','Comparison is unreliable due to changed prescription, missing or incompatible records.'],
 unsupported:['נדרשים נתוני חזרות, משקל חיצוני כולל ויעד מאמץ תואמים.','Comparable reps, total external load and effort targets are required.'],
 mixed:['התוצאות מעורבות או שעדיין אין דפוס מספיק ברור.','Results are mixed or the pattern is not yet clear.'],
 stale:['אין אימון תואם ב־21 הימים האחרונים.','No comparable workout in the last 21 days.'],
 'history-limit':['יותר מ־50 אימונים בתווך הנבדק; דרושה סקירה פרטנית.','More than 50 workouts in the review window; individual review needed.'],
};
const catalogue=new Map(exercises.map(i=>[i.id,i]));
const ordered=(items:ExerciseDecision[])=>items.slice().sort((a,b)=>decisionPriority[a.kind]-decisionPriority[b.kind]||a.dayId.localeCompare(b.dayId));
export function CoachDecisionLabel(){const en=useLanguage().language==='en';return <span data-no-translate>{en?'Training decisions':'החלטות אימון'}</span>}
function Status({kind,en}:{kind:DecisionKind;en:boolean}){return <span className="dc-decision-status" data-kind={kind}><span aria-hidden="true" className="dc-decision-dot"/>{labels[kind][en?1:0]}</span>}
function exerciseName(item:ExerciseDecision,en:boolean){const c=catalogue.get(item.exerciseId);return (en?item.nameEn??item.name??c?.en:item.name??c?.name)??item.exerciseId;}
function ExerciseReview({item,en}:{item:ExerciseDecision;en:boolean}){
 const unit=useLoadUnit(),t=(h:string,e:string)=>en?e:h,fmt=(n:number)=>new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:2}).format(n);
 return <article className="dc-decision-exercise" data-exercise-status={item.kind}>
  <div className="dc-decision-row"><strong><bdi>{exerciseName(item,en)}</bdi> · {t('יום','Day')} {item.dayId}{item.side!=='both'&&(' · '+(item.side==='left'?t('שמאל','Left'):t('ימין','Right')))}</strong><Status kind={item.kind} en={en}/></div>
  <p>{reasons[item.reason][en?1:0]}</p>
  {!!item.evidence.length&&<details><summary>{t('נתוני ההשוואה','Comparison data')} ({item.evidence.length})</summary><ul className="dc-decision-evidence">{item.evidence.map(e=><li key={e.day}><strong><bdi>{e.day}</bdi></strong><span><bdi>{fmt(fromKg(e.minWeight,unit))}{e.minWeight!==e.maxWeight?'–'+fmt(fromKg(e.maxWeight,unit)):''} {unit}</bdi> · {e.reps} {t('חזרות בסך הכול','total reps')}</span><span><bdi>{effortName(item.scale)} {fmt(effortValue(e.meanRpe,item.scale)!)}</bdi> {t('ממוצע','mean')} · <bdi>{e.hardSets}/{e.sets}</bdi> {t('סטים מעל מאמץ היעד או בחוסר חזרות','sets above target effort or short')}</span></li>)}</ul></details>}
 </article>
}
const matches=(c:ClientDecision,k:DecisionKind)=>c.kind===k||c.exercises.some(e=>e.kind===k);
export function CoachDecisionDashboard({endpoint,roster,onOpen}:{endpoint:string;roster:{id:string;name:string}[];onOpen:(id:string)=>void}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const [page,setPage]=useState(0),[filter,setFilter]=useState<DecisionKind|'all'>('all'),[query,setQuery]=useState('');
 const r=useCareResource<DecisionPage>(endpoint+'&page='+page),names=new Map(roster.map(c=>[c.id,c.name]));
 // Never continue showing a prior snapshot after failed revalidation or while
 // a new page is being loaded. Intersect with the currently authorized roster.
 const rows=r.loading||r.error?null:r.data;
 const clients=(rows?.clients??[]).filter(c=>names.has(c.clientId)).sort((a,b)=>decisionPriority[a.kind]-decisionPriority[b.kind]||names.get(a.clientId)!.localeCompare(names.get(b.clientId)!));
 const visible=clients.filter(c=>(filter==='all'||matches(c,filter))&&names.get(c.clientId)!.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
 return <section className="panel dc-decision-board" data-coach-decisions data-no-translate dir={en?'ltr':'rtl'} aria-label={t('לוח החלטות אימון','Training decision board')}>
  <header className="dc-decision-row"><div><span className="eyebrow">Smart Training 5.5</span><h2>{t('לוח החלטות אימון','Training decision board')}</h2></div><button type="button" className="button secondary" disabled={r.loading} onClick={()=>void r.reload()}>{t('רענון','Refresh')}</button></header>
  <p>{t('מי דורש תשומת לב? השוואת אימונים שהושלמו בתוכנית הפעילה בלבד.','Who needs attention? Compare completed workouts in the current assigned program only.')}</p>
  {r.loading?<p role="status">{t('מנתחים ביצועים שנשמרו…','Reviewing saved performance…')}</p>:r.error?<p role="alert">{t('לא ניתן לטעון נתונים עדכניים. אפשר לנסות לרענן.','Current results unavailable. Try refreshing.')}</p>:rows?<><div className="dc-decision-filters" role="group" aria-label={t('סינון לפי מגמה','Filter by trend')}>
   <button type="button" className="button secondary" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>{t('הכול','All')} <strong>{clients.length}</strong></button>
   {decisionKinds.map(k=><button type="button" key={k} className="button secondary" data-decision-filter={k} aria-pressed={filter===k} onClick={()=>setFilter(k)}><Status kind={k} en={en}/><strong>{clients.filter(c=>matches(c,k)).length}</strong></button>)}
  </div><small>{t('מתאמן יכול להופיע בכמה מגמות. הספירה מתייחסת לעמוד הנוכחי.','A trainee can have several trends. Counts refer to the current page.')}</small>
  <label className="care-field">{t('חיפוש בעמוד','Search this page')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)} /></label>
  <div className="dc-decision-list" role="list">{visible.map(c=>{
   const list=ordered(c.exercises),featured=list.find(e=>filter==='all'?true:e.kind===filter)??list[0];
   return <article className="dc-decision-client" role="listitem" key={c.clientId} data-client-status={c.kind}>
    <div className="dc-decision-row"><h3><bdi>{names.get(c.clientId)}</bdi></h3><Status kind={c.kind} en={en}/></div>
    {featured?<p><strong><bdi>{exerciseName(featured,en)}</bdi> · {t('יום','Day')} {featured.dayId}</strong> — {reasons[featured.reason][en?1:0]}</p>:<p>{c.reason==='no-program'?t('אין תוכנית פעילה משויכת במסגרת זו.','No active assigned program in this workspace.'):t('אין תרגילי התנגדות עיקריים בתוכנית.','No main resistance exercises in the program.')}</p>}
    {!!list.length&&<><div className="dc-decision-counts">{decisionKinds.filter(k=>list.some(e=>e.kind===k)).map(k=><span key={k}><Status kind={k} en={en}/> <bdi>{list.filter(e=>e.kind===k).length}</bdi></span>)}</div><details><summary>{t('כל התרגילים והסיבות','All exercises and reasons')} ({list.length})</summary><div className="dc-decision-exercises">{list.map(e=><ExerciseReview item={e} en={en} key={e.key}/>)}</div></details></>}
    <button type="button" className="button secondary" onClick={()=>onOpen(c.clientId)}>{t('פתיחת תיק המתאמן','Open trainee file')}</button>
   </article>
  })}</div>
  {!visible.length&&<p role="status">{t('לא נמצאו מתאמנים התואמים לסינון בעמוד זה.','No matching trainees on this page.')}</p>}
  {(page>0||rows.total>rows.pageSize)&&<div className="dc-decision-row"><button className="button secondary" type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>{t('הקודם','Previous')}</button><span>{t('עמוד','Page')} {page+1}{rows.total>0?' / '+Math.ceil(rows.total/rows.pageSize):''}</span><button type="button" className="button secondary" disabled={(page+1)*rows.pageSize>=rows.total} onClick={()=>setPage(p=>p+1)}>{t('הבא','Next')}</button></div>}
  </>:null}
  <small>{t('הסימונים הם כלי עזר המבוסס על דיווחים, לא אבחון, אישור רפואי או שינוי אוטומטי בתוכנית.','Trends are a decision aid based on reports, not a diagnosis, medical clearance or automatic program change.')}</small>
 </section>
}
