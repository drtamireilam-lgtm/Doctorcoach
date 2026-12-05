'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {anatomyModels} from '../lib/anatomy-models';
import {injuryAtlas,injuryGeometry,injuryRegions,generalInjurySource} from '../lib/sports-injury-atlas';
import {modelNervePathway} from '../lib/neuro-pathways';
import {modelNerveInfo} from '../lib/neuro-3d-mapping';
import type {createAnatomyCanvas} from '../lib/anatomy-canvas';
import './anatomy-4.css';
import './sports-injury-atlas.css';
const model=anatomyModels.find(m=>m.id==='detailed')!;
export function SportsInjuryAtlas({language}:{language:'he'|'en'}){
 const he=language==='he',t=(h:string,e:string)=>he?h:e;
 const [region,setRegion]=useState<typeof injuryRegions[number][0]>('shoulder'),[id,setId]=useState(injuryAtlas[0].id),[side,setSide]=useState<'right'|'left'>('right'),[showContext,setShowContext]=useState(true);
 const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading'),[retry,setRetry]=useState(0),[nerveStatus,setNerveStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle'),[picked,setPicked]=useState('');
 const host=useRef<HTMLDivElement>(null),scene=useRef<Awaited<ReturnType<typeof createAnatomyCanvas>>|null>(null);
 const c=injuryAtlas.find(x=>x.id===id)??injuryAtlas[0],g=useMemo(()=>injuryGeometry(c,side,model.structures),[c,side]);
 const nervePath=g.nerve?modelNervePathway(g.nerve):undefined;
 const choose=(next:string)=>{setId(next);setPicked('');setShowContext(true);};
 function chooseRegion(next:typeof region){setRegion(next);choose(injuryAtlas.find(x=>x.region===next)!.id);}
 useEffect(()=>{const abort=new AbortController();setStatus('loading');setNerveStatus('idle');
  import('../lib/anatomy-canvas').then(m=>m.createAnatomyCanvas(host.current!,id=>setPicked(id??''),abort.signal,{model,onTendonPick:id=>setPicked(id??''),onNervePick:name=>setPicked(name)})).then(s=>{if(abort.signal.aborted){s.dispose();return;}scene.current=s;setStatus('ready');}).catch(()=>{if(!abort.signal.aborted)setStatus('error');});
  return()=>{abort.abort();scene.current?.dispose();scene.current=null;};
 },[retry]);
 useEffect(()=>{if(!g.nerve||status!=='ready')return;const s=scene.current;if(!s)return;let active=true;setNerveStatus('loading');s.loadNeuralLayer().then(()=>{if(active)setNerveStatus('ready');}).catch(()=>{if(active)setNerveStatus('error');});return()=>{active=false;};},[g.nerve,status]);
 const focus=()=>{const s=scene.current;if(!s)return;s.setView(c.view==='left'&&side==='left'?'right':c.view??'front');if(g.tendon)s.focusTendon(g.tendon);else s.focusStructures(g.focus);};
 useEffect(()=>{if(status!=='ready')return;scene.current?.updateInjury(g,side,showContext);},[g,side,status,showContext,nerveStatus]);
 useEffect(()=>{if(status==='ready')focus();},[g,status]);
 const coverage=g.coverage==='direct'?t('מודגש מבנה אנטומי תקין הקשור לפציעה; לא מוצג נזק ממשי.','A related healthy anatomical structure is highlighted, not actual damage.'):g.coverage==='marker'?t('נקודת אחיזה משוערת לדוגמה; הגיד אינו מיוצג בנפרד.','Example approximate attachment landmark; the tendon is not separately modeled.'):g.coverage==='nerve'?t('מודגש מסלול העצב הקיים; מקום הלחץ עצמו אינו מודגם.','Available nerve path is highlighted; the compression site itself is not modeled.'):t('הדגשת מבני ייחוס סמוכים בלבד. הרקמה או מקום הפגיעה אינם מיוצגים בנפרד.','Nearby reference structures only. The injured tissue or site is not separately modeled.');
 return <section className="panel care-stack sports-injury-atlas" dir={he?'rtl':'ltr'} data-no-translate data-sports-injury-atlas data-injury-id={c.id} data-injury-coverage={g.coverage} data-status={status}>
  <div className="workspace-heading"><div><span className="eyebrow">DoctorCoach · {t('אנטומיה ולמידה','Anatomy & learning')}</span><h1>{t('אטלס פציעות ספורט','Sports injury atlas')}</h1><p>{t('30 מצבים להיכרות עם האנטומיה. בחרו אזור ופציעה כדי לראות את הקשר למבנה בגוף.','Explore 30 conditions and their anatomy. Choose an area and condition to see related structures.')}</p></div></div>
  <div className="injury-atlas-regions" role="group" aria-label={t('אזור בגוף','Body region')}>{injuryRegions.map(([r,h,e])=><button type="button" key={r} data-injury-region={r} aria-pressed={region===r} onClick={()=>chooseRegion(r)}>{t(h,e)}</button>)}</div>
  <div className="injury-atlas-filters"><label>{t('בחרו פציעה ללמידה','Choose a condition to learn')}<select data-injury-select value={id} onChange={e=>choose(e.target.value)}>{injuryAtlas.filter(x=>x.region===region).map(x=><option key={x.id} value={x.id}>{x.name[language]}</option>)}</select></label><label>{t('צד להמחשה','Illustrated side')}<select data-injury-side value={side} onChange={e=>{setSide(e.target.value as typeof side);setPicked('');}}><option value="right">{t('ימין','Right')}</option><option value="left">{t('שמאל','Left')}</option></select></label></div>
  <div className="injury-atlas-layout">
   <article className="injury-atlas-card" aria-live="polite">
    <span className="eyebrow">{injuryRegions.find(r=>r[0]===region)?.[he?1:2]}</span><h2>{c.name[language]}</h2>
    <strong>{t('איפה בגוף?','Where in the body?')}</strong><p>{c.location[language]}</p>
    <strong>{t('מה המשמעות?','What does it mean?')}</strong><p>{c.explanation[language]}</p>
    <div className="injury-atlas-legend"><span><i className="injury-target"/>{t('מבנה תקין / סימון','Healthy structure / marker')}</span><span><i className="injury-context"/>{t('הקשר אנטומי','Anatomical context')}</span></div>
    <p className="injury-coverage" role="note" data-injury-coverage-note>{coverage}</p>
    {nervePath&&<details><summary>{t('מסלול ותפקיד העצב','Nerve pathway & function')}</summary><p>{nervePath.path[language]}</p><p>{nervePath.function[language]}</p></details>}
    {picked&&<p className="injury-picked" data-injury-picked>{t('נבחר: ','Selected: ')}{model.structures.find(s=>s.id===picked)?.[language]??modelNerveInfo(picked)?.nerve.name[language]??(picked===g.marker?t('נקודת אחיזה משוערת','Approximate attachment landmark'):'')}</p>}
   </article>
   <div className="care-stack injury-atlas-visual">
    <div className="anatomy-viewer-stage anatomy-studio-stage" style={{display:status==='error'?'none':undefined}}><div ref={host} className="anatomy-model-canvas" data-injury-canvas/></div>
    {status==='loading'&&<p role="status">{t('טוענים את המודל…','Loading anatomy model…')}</p>}
    {status==='error'&&<div role="alert"><p>{t('התלת־ממד אינו זמין בדפדפן זה. כרטיסי הלמידה נשארים זמינים.','3D is unavailable in this browser. Learning cards remain accessible.')}</p><button type="button" onClick={()=>setRetry(n=>n+1)}>{t('נסו שוב','Retry')}</button></div>}
    {g.nerve&&nerveStatus==='loading'&&<p role="status">{t('טוענים את העצב…','Loading nerve…')}</p>}{g.nerve&&nerveStatus==='error'&&<p role="status">{t('מסלול העצב לא נטען; אפשר ללמוד מההסבר.','Nerve path could not load; text remains available.')}</p>}
    <div className="anatomy-region-list injury-atlas-controls"><button type="button" disabled={status!=='ready'} onClick={focus}>{t('התמקד באזור','Focus area')}</button><button type="button" disabled={status!=='ready'||g.coverage==='context'} aria-pressed={showContext} onClick={()=>setShowContext(v=>!v)}>{t('מבנים סביבתיים','Anatomical context')}</button>{g.nerve&&<button type="button" disabled={nerveStatus!=='ready'} onClick={()=>scene.current?.focusNeural(true)}>{t('הצג מסלול עצב','Show nerve path')}</button>}<button type="button" disabled={status!=='ready'} onClick={()=>scene.current?.zoom(.75)} aria-label={t('הגדלה','Zoom in')}>+</button><button type="button" disabled={status!=='ready'} onClick={()=>scene.current?.zoom(1.33)} aria-label={t('הקטנה','Zoom out')}>−</button></div>
    <small className="care-muted">{t('אפשר לסובב, להגדיל וללחוץ על המבנים המוצגים.','Rotate, zoom and tap the visible structures.')}</small>
   </div>
  </div>
  <details className="injury-safety"><summary>{t('מידע חשוב ובטיחות','Important safety information')}</summary><p>{t('זהו אטלס לימודי של מצבים נבחרים, ולא כלי אבחון או תוכנית שיקום. לאחר חבלה עם כאב חמור, עיוות, חולשה חדשה או חוסר יכולת לשאת משקל יש לפנות לבדיקה רפואית בהקדם.','This is an educational atlas of selected conditions, not a diagnostic or rehabilitation tool. Severe pain, deformity, new weakness or inability to bear weight after injury warrants prompt medical assessment.')}</p><a href={generalInjurySource} target="_blank" rel="noreferrer">NIAMS · Sports injuries ↗</a>{c.source&&<p><a href={c.source} target="_blank" rel="noreferrer">{t('מקור מקצועי להרחבה','Clinical reading reference')} ↗</a></p>}</details>
  <p className="care-muted">{t('סקירה קלינית של התוכן ממתינה.','Clinical review pending.')}</p>
 </section>;
}
