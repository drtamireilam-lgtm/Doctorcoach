'use client';
import {useMemo,useState} from 'react';
import {Activity,ChevronDown} from 'lucide-react';
import type {TrainingSession} from '../lib/training';
import {progressMuscleMap,type MuscleGroupId} from '../lib/progress-muscle-map';
import {exerciseMuscleName} from '../lib/anatomy-training';
import {WorkoutMuscleMapContent} from './workout-muscle-map';
type Range={start:string;end:string};
type Report=ReturnType<typeof progressMuscleMap>;
type Group=Report['groups'][number];
const roles=['primary','secondary','stabilizer'] as const;
const roleColors={primary:'#f39b38',secondary:'#58b7ff',stabilizer:'#bc8cff'};
const neutral='var(--dc-border,var(--line))';
type Shape={group:MuscleGroupId;d:string};
const common:Shape[]=[
 {group:'neck',d:'M53 29h14l2 13-9 5-9-5z'},
 {group:'shoulders',d:'M47 40Q29 36 25 51L31 64 43 58zM73 40Q91 36 95 51L89 64 77 58z'},
 {group:'arms',d:'M25 56L19 80 13 112 23 116 34 85 38 65zM95 56L101 80 107 112 97 116 86 85 82 65z'},
 {group:'lower-leg',d:'M34 161Q31 179 34 202L30 214 43 218 49 204 51 165zM86 161Q89 179 86 202L90 214 77 218 71 204 69 165z'},
];
const front:Shape[]=[
 ...common,
 {group:'chest',d:'M43 45Q53 42 58 47L58 68Q47 70 35 63zM77 45Q67 42 62 47L62 68Q73 70 85 63z'},
 {group:'core',d:'M40 68L58 72 58 104 44 107 38 87zM80 68L62 72 62 104 76 107 82 87z'},
 {group:'hips',d:'M44 104L57 107 53 123 35 120zM76 104L63 107 67 123 85 120z'},
 {group:'quads',d:'M35 121Q44 116 51 125L51 159 34 161 30 141zM85 121Q76 116 69 125L69 159 86 161 90 141z'},
 {group:'adductors',d:'M53 119L59 129 54 157 49 154zM67 119L61 129 66 157 71 154z'},
];
const back:Shape[]=[
 ...common,
 {group:'back',d:'M43 43Q50 40 58 46L58 104 43 105 36 72zM77 43Q70 40 62 46L62 104 77 105 84 72z'},
 {group:'hips',d:'M42 106Q54 100 58 110L58 126Q47 134 36 123zM78 106Q66 100 62 110L62 126Q73 134 84 123z'},
 {group:'hamstrings',d:'M36 126Q45 131 54 129L52 161 34 161 30 142zM84 126Q75 131 66 129L68 161 86 161 90 142z'},
];
function Body({view,groups,selected,he}:{view:'front'|'back';groups:Group[];selected:MuscleGroupId;he:boolean}){
 const peak=Math.max(1,...groups.map(g=>g.counts.primary));
 const shade=(id:MuscleGroupId)=>{const c=groups.find(g=>g.id===id)?.counts;if(!c)return neutral;if(c.primary)return c.primary/peak>=.67?'#c86510':c.primary/peak>=.34?'#f39b38':'#f9ca8e';return c.secondary?roleColors.secondary:c.stabilizer?roleColors.stabilizer:neutral;};
 return <figure className="dc-muscle-figure"><svg viewBox="0 0 120 230" aria-hidden="true"><ellipse cx="60" cy="17" rx="13" ry="15" fill={neutral}/><path d="M53 28L48 38 32 39Q24 40 20 56L12 89 7 115 14 122 25 117 38 84 36 103 29 124 28 144 31 164 29 198 24 215 40 222 49 210 54 165 60 137 66 165 71 210 80 222 96 215 91 198 89 164 92 144 91 124 84 103 82 84 95 117 106 122 113 115 108 89 100 56Q96 40 88 39L72 38 67 28Z" fill={neutral} opacity=".55"/>{(view==='front'?front:back).map(({group,d},i)=><path key={group+i} data-muscle-region={group} fill={shade(group)} d={d} stroke={selected===group?'currentColor':'var(--dc-surface,var(--raised))'} strokeWidth={selected===group?1.7:0.8} strokeLinejoin="round"/>)}</svg><figcaption>{view==='front'?(he?'מבט קדמי':'Front'):(he?'מבט אחורי':'Back')}</figcaption></figure>;
}
export function ProgressMuscleMap({history,current,previous,currentComplete,previousComplete,language}:{history:readonly TrainingSession[];current:Range;previous:Range;currentComplete:boolean;previousComplete:boolean;language:'he'|'en'}){
 const he=language==='he',t=(he:string,en:string)=>language==='he'?he:en;
 const [selected,setSelected]=useState<MuscleGroupId|null>(null),[showAll,setShowAll]=useState(false),[detailsOpen,setDetailsOpen]=useState(false);
 const report=useMemo(()=>progressMuscleMap(history,current,previous,currentComplete,previousComplete),[history,current.start,current.end,previous.start,previous.end,currentComplete,previousComplete]);
 const sorted=[...report.groups].filter(g=>g.id!=='other'||roles.some(r=>g.counts[r]>0)||roles.some(r=>g.previous[r]>0)).sort((a,b)=>b.counts.primary-a.counts.primary||b.counts.secondary-a.counts.secondary||b.counts.stabilizer-a.counts.stabilizer);
 const active=sorted.find(g=>g.id===selected)??sorted[0];
 const label=(group:Group)=>he?group.he:group.en;
 const visible=showAll?sorted:sorted.slice(0,5);
 const noPrimary=sorted.filter(g=>g.counts.primary===0&&g.id!=='other');
 const signed=(n:number)=>(n>0?'+':'')+n;
 const roleLabel={primary:t('עיקריים','Primary'),secondary:t('מסייעים','Assisting'),stabilizer:t('מייצבים','Stabilizing')};
 const hasWork=report.current.mappedSets>0;
 return <section className="dc-period-muscles" data-no-translate aria-label={t('מפת הגוף האישית','Personal muscle map')}>
  <header className="dc-muscle-header"><div><span>{t('לפי התקופה שנבחרה למעלה','For the selected period above')}</span><h3>{t('מפת הגוף שלי','My muscle map')}</h3></div><Activity size={24} aria-hidden="true"/></header>
  <div className="dc-muscle-kpis"><div><strong data-muscle-kpi="sessions">{report.current.sessions}</strong><small>{t('אימונים מתועדים','Recorded workouts')}</small></div><div><strong data-muscle-kpi="sets">{report.current.workingSets}</strong><small>{t('סטי עבודה שבוצעו','Completed working sets')}</small></div><div><strong data-muscle-kpi="mapped">{report.current.mappedSets}</strong><small>{t('סטים עם מיפוי','Mapped sets')}</small></div></div>
  {(!currentComplete||report.current.unmappedSets>0||report.current.result.invalidResults>0||report.current.result.invalidDates>0)&&<p className="dc-muscle-notice" role="status">{t('המפה מתארת רק את ההיסטוריה והמיפוי הזמינים.','The map describes only available history and mappings.')}{report.current.unmappedSets>0&&<> {report.current.unmappedSets} {t('סטים ללא מיפוי אינם משויכים לקבוצה.','unmapped sets are not assigned to a group.')}</>}{report.current.result.invalidResults>0&&<> {report.current.result.invalidResults} {t('רשומות תרגיל לא תקינות הוחרגו.','invalid exercise records excluded.')}</>}{report.current.result.invalidDates>0&&<> {report.current.result.invalidDates} {t('רשומות עם תאריך לא תקין הוחרגו.','invalid date records excluded.')}</>}</p>}
  <div className="dc-muscle-visual" data-muscle-map-visual><Body view="front" groups={report.groups} selected={active.id} he={he}/><Body view="back" groups={report.groups} selected={active.id} he={he}/></div>
  <div className="dc-muscle-legend"><span><i style={{background:roleColors.primary}}/>{t('עבודה עיקרית','Primary work')}</span><span><i style={{background:roleColors.secondary}}/>{t('מסייע','Assisting')}</span><span><i style={{background:roleColors.stabilizer}}/>{t('מייצב','Stabilizing')}</span><span><i style={{background:neutral}}/>{t('ללא תיעוד ממופה','No mapped work')}</span></div>
  <p className="dc-progress-context">{t('התרשים סכמטי לפי קבוצות; גוון כתום כהה יותר מציין יותר סטים עיקריים מתועדים ביחס לקבוצות אחרות בתקופה.','Schematic group map; darker orange represents more recorded primary sets relative to other groups in this period.')}</p>
  {hasWork?<><div className="dc-muscle-group-heading"><h4>{t('קבוצות השרירים','Muscle groups')}</h4><small>{t('בחרו קבוצה לפירוט','Select a group for details')}</small></div>
   <div className="dc-muscle-groups">{visible.map(g=><button type="button" key={g.id} data-muscle-group={g.id} aria-pressed={active.id===g.id} onClick={()=>setSelected(g.id)}><span><strong>{label(g)}</strong><small>{t('עיקריים / מסייעים / מייצבים','Primary / assisting / stabilizing')}</small></span><span className="dc-muscle-counts"><bdi dir="ltr">{g.counts.primary} / {g.counts.secondary} / {g.counts.stabilizer}</bdi>{g.primaryChange!==null&&<small><bdi dir="ltr">{signed(g.primaryChange)}</bdi> {t('עיקריים','primary')}</small>}</span></button>)}</div>
   {sorted.length>5&&<button type="button" className="button secondary dc-muscle-expand" aria-expanded={showAll} onClick={()=>{if(showAll&&!sorted.slice(0,5).some(g=>g.id===selected))setSelected(null);setShowAll(!showAll)}}>{showAll?t('הצגת פחות קבוצות','Show fewer groups'):t('כל קבוצות השרירים','All muscle groups')+' ('+sorted.length+')'}<ChevronDown size={16} aria-hidden="true"/></button>}
   <article className="dc-muscle-selected" data-muscle-selected={active.id}><h4>{label(active)}</h4><div className="dc-muscle-kpis">{roles.map(role=><div key={role}><strong><bdi>{active.counts[role]}</bdi></strong><small>{roleLabel[role]}</small></div>)}</div>
    {active.primaryChange===null?<p className="dc-progress-context">{t('אין בסיס מספיק להשוואת התקופות.','A complete period comparison is unavailable.')}</p>:<p>{t('סטים עיקריים בתקופה הקודמת:','Previous period primary sets:')} <bdi>{active.previous.primary}</bdi> · {t('הפרש:','Difference:')} <bdi dir="ltr">{signed(active.primaryChange)}</bdi></p>}
    {active.rows.length?<details><summary>{t('פירוט השרירים בקבוצה','Muscle-level details')}</summary><div className="dc-muscle-detail-rows">{active.rows.map(row=><div key={row.key}><span>{exerciseMuscleName({...row,role:'primary'},language)}</span><strong><bdi dir="ltr">{row.counts.primary} / {row.counts.secondary} / {row.counts.stabilizer}</bdi></strong></div>)}</div></details>:<p>{t('לא נמצאה עבודה ממופה בקבוצה בתקופה זו.','No mapped work in this group during the period.')}</p>}
   </article>
   {noPrimary.length>0&&<div className="dc-muscle-low"><strong>{t('קבוצות ללא סטים עיקריים מתועדים','Groups without recorded primary sets')}</strong><p>{noPrimary.map(label).join(' · ')}</p><small>{t('אין בכך קביעה שחסר אימון או שיש צורך לשנות את התוכנית.','This does not imply insufficient training or a need to change the program.')}</small></div>}
   <details className="dc-muscle-full" onToggle={e=>setDetailsOpen(e.currentTarget.open)}><summary>{t('מפת שרירים מפורטת ותלת־ממד','Detailed muscle map and 3D view')}</summary>{detailsOpen&&<WorkoutMuscleMapContent key={current.start+':'+current.end} items={report.current.result.actualItems} days={report.current.result.days} initialDay="week" completedView={{label:current.start+' – '+current.end}} language={language}/>}</details>
  </>:<p className="dc-muscle-notice" role="status">{t('אין עדיין סטי עבודה ממופים בטווח התאריכים הזה.','There are no mapped working sets in this date range yet.')}</p>}
  <p className="dc-progress-context">{t('כל סט נספר פעם אחת בכל קבוצת שרירים לפי התפקיד הגבוה ביותר שמופה לתרגיל. ייתכן שסט אחד יופיע בכמה קבוצות. הספירה אינה מדידת הפעלה, עומס פיזיולוגי או התאוששות; חימום, מתיחות ואירובי אינם נכללים.','A set is counted once per muscle group using its strongest mapped exercise role. A set may appear in multiple groups. Counts are not measured activation, physiological load or recovery; warmups, stretching and cardio are excluded.')}</p>
 </section>;
}
