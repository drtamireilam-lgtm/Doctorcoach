'use client';
import {useState} from 'react';
import {broadLearningGroup,diagramX,groups,painPatternDefinitions,painPatternTypes,patternExamples,peripheralOptions,peripheralLearning,rootLandmarks,painReferences} from '../lib/pain-pattern-learning';
import './pain-pattern-learning.css';
type Lang='he'|'en';type Side='left'|'right';type View='front'|'back';type Site=readonly [number,number];
type Mode='examples'|'roots'|'nerves';
function BodyDiagram({language,side,view,origin,points,label}:{language:Lang;side:Side;view:View;origin?:Site;points:readonly Site[];label:string}){
 const he=language==='he',cx=(x:number)=>diagramX(x,view,side);
 return <div className="pain-pattern-diagram" data-pattern-diagram data-pattern-view={view} data-pattern-side={side}>
  <svg viewBox="0 0 200 392" role="img" aria-label={label}>
   <g fill="#263e4a" stroke="#8294a1" strokeWidth="1.5"><ellipse cx="100" cy="28" rx="20" ry="25"/><path d="M89 52 L88 63 Q65 65 48 78 L37 132 L20 182 L8 206 16 220 30 212 42 170 57 126 63 100 65 164 58 188 66 254 66 318 61 372 84 377 91 318 100 214 109 318 116 377 139 372 134 318 134 254 142 188 135 164 137 100 143 126 158 170 170 212 184 220 192 206 180 182 163 132 152 78 Q135 65 112 63 L111 52 Z"/></g>
   {origin&&<circle cx={cx(origin[0])} cy={origin[1]} r="8" stroke="#ffcb6a" strokeWidth="2.5" fill="none" data-pattern-origin/>}
   {points.map(([x,y],i)=><g key={i}><circle cx={cx(x)} cy={y} r="7" fill="#d685d3" opacity=".22"/><circle cx={cx(x)} cy={y} r="4.5" fill="#f0a0e4" stroke="#172630" strokeWidth="1" data-pattern-point/></g>)}
   <g fill="#d8e4ed" fontSize="10" textAnchor="middle"><text x="28" y="18">{view==='front'?'R':'L'}</text><text x="172" y="18">{view==='front'?'L':'R'}</text></g>
  </svg>
  <small>{view==='front'?(he?'מבט קדמי':'Front view'):(he?'מבט אחורי':'Back view')} · {side==='right'?(he?'ימין':'Right'):(he?'שמאל':'Left')}</small>
 </div>;
}
/** Local-only educational selections are intentionally independent of pain reports, their
 * coordinates, notes, severity and account storage. No diagnoses or recommendations. */
export function PainPatternLearning({language,locationArea,defaultOpen=false}:{language:Lang;locationArea?:string;defaultOpen?:boolean}){
 const he=language==='he',t=(h:string,e:string)=>he?h:e;
 const [mode,setMode]=useState<Mode>('examples'),[group,setGroup]=useState('all'),[example,setExample]=useState(''),[root,setRoot]=useState('C6'),[nerve,setNerve]=useState('median'),[side,setSide]=useState<Side>('right'),[path,setPath]=useState(false);
 const hint=broadLearningGroup(locationArea),selected=patternExamples.find(x=>x.id===example),landmark=rootLandmarks.find(p=>p[0]===root)!,peripheral=peripheralLearning(nerve)!;
 function chooseGroup(value:string){setGroup(value);setExample('');setMode('examples');setPath(false);}
 function chooseMode(value:Mode){setMode(value);setPath(false);}
 const options=patternExamples.filter(x=>group==='all'||x.group===group);
 const view:View=mode==='examples'?selected?.view??'front':mode==='roots'?landmark[5]==='back'?'back':'front':peripheral.view;
 const points:readonly Site[]=mode==='examples'?selected?.felt??[]:mode==='roots'?landmark[5]==='text'?[]:[[Number(landmark[3]),Number(landmark[4])]]:peripheral.points;
 const title=mode==='examples'?selected?.name[language]??t('בחרו דוגמה','Choose an example'):mode==='roots'?root+' · '+landmark[he?1:2]:peripheral.name[language];
 return <details className="panel care-stack pain-pattern-learning" data-pain-pattern-learning open={defaultOpen||undefined}>
  <summary>{t('לימוד: כאב מקומי, מוקרן ותחושה עצבית','Learn: local pain, referred pain & nerve sensation')}</summary>
  <div className="care-stack pain-pattern-content">
   <p>{t('בחרו דוגמה לימודית, שורש עצב או עצב היקפי. זו מפה נפרדת מהדיווח שלכם; אין התאמה אוטומטית בין סימון כאב לאבחנה.','Choose an educational example, spinal root or peripheral nerve. This is separate from your report; pain markings are never automatically matched to a diagnosis.')}</p>
   {hint&&<button type="button" data-pattern-area-hint onClick={()=>chooseGroup(hint)}>{t('לימוד באזור שסומן: ','Explore marked body area: ')}{groups.find(x=>x[0]===hint)?.[he?1:2]}</button>}
   <div className="pain-pattern-tabs" role="group" aria-label={t('תצוגת לימוד','Learning view')}>
    {([['examples',t('השוואת כאב','Pain examples')],['roots',t('דרמטומים','Dermatomes')],['nerves',t('עצבים היקפיים','Peripheral nerves')]] as const).map(([id,label])=><button key={id} type="button" data-pattern-tab={id} aria-pressed={mode===id} onClick={()=>chooseMode(id)}>{label}</button>)}
   </div>
   <div className="pain-pattern-controls">
    {mode==='examples'?<><label>{t('אזור ללמידה','Learning region')}<select data-pattern-region value={group} onChange={e=>chooseGroup(e.target.value)}><option value="all">{t('כל האזורים','All regions')}</option>{groups.map(([id,h,en])=><option key={id} value={id}>{t(h,en)}</option>)}</select></label><label>{t('בחרו דוגמה (לא אבחנה)','Choose example (not diagnosis)')}<select data-pattern-example value={example} onChange={e=>{setExample(e.target.value);setPath(false);}}><option value="">{t('בחרו דוגמה…','Choose an example…')}</option>{options.map(x=><option key={x.id} value={x.id}>{x.name[language]}</option>)}</select></label></>:mode==='roots'?<label>{t('בחרו רמת שדרה','Select spinal level')}<select data-pattern-root value={root} onChange={e=>setRoot(e.target.value)}>{rootLandmarks.map(p=><option key={p[0]} value={p[0]}>{p[0]} · {p[he?1:2]}</option>)}</select></label>:<label>{t('בחרו עצב היקפי','Select peripheral nerve')}<select data-pattern-nerve value={nerve} onChange={e=>{setNerve(e.target.value);setPath(false);}}>{peripheralOptions.map(n=><option key={n.id} value={n.id}>{n.name[language]}</option>)}</select></label>}
    <label>{t('צד להמחשה','Illustrated side')}<select data-pattern-side-select value={side} onChange={e=>setSide(e.target.value as Side)}><option value="right">{t('ימין','Right')}</option><option value="left">{t('שמאל','Left')}</option></select></label>
   </div>
   <div className="pain-pattern-layout"><BodyDiagram language={language} side={side} view={view} points={points} origin={mode==='examples'?selected?.source:undefined} label={title}/>
    <article className="pain-pattern-info" aria-live="polite">
     <h3>{title}</h3>
     {mode==='examples'?(selected?<><strong>{painPatternTypes.find(x=>x[0]===selected.kind)?.[he?1:2]}</strong><p>{painPatternDefinitions[selected.kind][language]}</p><p>{selected.description[language]}</p>{selected.root&&<button type="button" data-pattern-root-link onClick={()=>{setRoot(selected.root!);chooseMode('roots');}}>{t('השוו לנקודת ייחוס','Compare with reference landmark')} · {selected.root}</button>}{selected.nerve&&<button type="button" data-pattern-nerve-link onClick={()=>{setNerve(selected.nerve!);chooseMode('nerves');}}>{t('הציגו פיזור תחושה של העצב','Show nerve sensory territory')}</button>}</>:<p>{t('בחרו דוגמה כדי להשוות בין מקור אפשרי לבין המקום שבו התחושה מורגשת.','Select an example to compare a possible source with where a sensation is felt.')}</p>):mode==='roots'?<><strong>{t('נקודת תחושה מייצגת','Representative sensory landmark')}</strong><p>{landmark[he?1:2]}</p><p>{t('דרמטום הוא אזור עור הקשור לשורש עצב. הנקודה כאן אינה גבול דרמטום ואינה ניבוי של כאב.','A dermatome is a skin territory associated with a spinal root. This point is not a dermatome boundary or pain prediction.')}</p>{landmark[5]==='text'&&<p>{t('אזור זה מתואר במילים בלבד.','This region is described in words only.')}</p>}</>:<><p>{peripheral.description[language]}</p>{!peripheral.points.length&&<p>{t('סוליית כף הרגל אינה נראית בצללית זו; הפיזור מתואר במילים בלבד.','The sole is not visible in this silhouette; distribution is described in words only.')}</p>}<strong dir="ltr">{peripheral.roots.join(' · ')}</strong><p>{t('פיזור תחושתי של עצב היקפי אינו דרמטום. ייתכן שעצב אחד מקבל סיבים מכמה שורשים.','A peripheral nerve territory is not a dermatome. A nerve may receive fibres from several spinal levels.')}</p>{peripheral.pathway&&<><button type="button" data-pattern-path aria-expanded={path} onClick={()=>setPath(x=>!x)}>{path?t('הסתר מסלול ותפקיד','Hide pathway & function'):t('הצג מסלול ותפקיד','Show pathway & function')}</button>{path&&<div className="care-stack" data-pattern-path-content><p>{peripheral.pathway.path[language]}</p><p>{peripheral.pathway.function[language]}</p></div>}</>}</>}
     <div className="pain-pattern-key">{mode==='examples'&&<span><i className="pattern-source"/>{t('מקור בדוגמה','Example source')}</span>}<span><i/>{mode==='examples'?t('מקום תחושה בדוגמה','Example felt location'):t('נקודות תחושה מייצגות','Representative sensory sites')}</span></div>
     <small>{t('איור סכמטי בלבד. הנקודות אינן מסלול עצב, גבולות עור מדויקים או הוכחה לפגיעה.','Schematic only. Points are not nerve courses, exact skin boundaries or evidence of injury.')}</small>
    </article>
   </div>
   <details className="pain-pattern-definitions"><summary>{t('מה ההבדל בין סוגי הכאב?','How do pain patterns differ?')}</summary>{painPatternTypes.map(([id,h,en])=><p key={id}><strong>{t(h,en)}: </strong>{painPatternDefinitions[id][language]}</p>)}</details>
   <details><summary>{t('בטיחות ומקורות','Safety & references')}</summary><p>{t('אין להשתמש במפה כדי לשלול בעיה רפואית. חולשה חדשה, אובדן תחושה מתקדם או הפרעה חדשה בשליטה בסוגרים מחייבים הערכה דחופה; בכאב גב עם הפרעה בסוגרים יש לפנות מיד לטיפול רפואי.','Do not use this map to rule out a medical problem. New weakness, progressive sensory loss or new bladder/bowel dysfunction requires urgent assessment; back pain with bladder/bowel dysfunction requires immediate medical care.')}</p>{selected&&mode==='examples'&&<p><a href={selected.sourceUrl} target="_blank" rel="noreferrer">{t('מקור לדוגמה','Example reference')} ↗</a></p>}<p><a href={painReferences.terminology} target="_blank" rel="noreferrer">IASP · Pain terminology ↗</a></p><p><a href={painReferences.sensory} target="_blank" rel="noreferrer">ISNCSCI · Sensory landmarks ↗</a></p><p><a href={painReferences.safety} target="_blank" rel="noreferrer">{t('מקור בטיחות','Safety reference')} ↗</a></p></details>
   <small className="care-muted">{t('סקירה קלינית ממתינה. בחירות לימודיות אינן נשמרות בדיווח הכאב, בתיק או בתוכנית האימון.','Clinical review pending. Educational selections are not saved to the pain report, health file or training plan.')}</small>
  </div>
 </details>;
}
