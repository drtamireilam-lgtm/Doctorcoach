'use client';
import {useEffect,useRef,useState} from 'react';
import {neuralRegions} from '../lib/neural-atlas';
import {modelNerves,modelNerveInfo,initialModelSelection,hasModelMuscle} from '../lib/neuro-3d-mapping';
import {contextCardPlacement,nerveInjuryEffects,type NeuroAnchor} from '../lib/neuro-context-card';
import {NervePathwaySummary} from './nerve-pathway-summary';
import {muscles} from '../lib/anatomy-catalog';
import {useLanguage} from './language-provider';
import type {NeuroScene} from '../lib/neuro-3d-scene';
type Side='both'|'left'|'right';
const catalog=new Map(muscles.map(m=>[m.slug,m]));
export function Neuro3D(){
 const {language}=useLanguage(),he=language==='he',t=(h:string,e:string)=>he?h:e;
 const host=useRef<HTMLDivElement>(null),scene=useRef<NeuroScene|null>(null);
 const [status,setStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle'),[attempt,setAttempt]=useState(0),[selected,setSelected]=useState(''),[selectedMuscle,setSelectedMuscle]=useState(''),[side,setSide]=useState<Side>('both'),[bones,setBones]=useState(true),[musclesVisible,setMuscles]=useState(false),[nerves,setNerves]=useState(true),[origins,setOrigins]=useState(true),[isolate,setIsolate]=useState(false),[relatedOnly,setRelatedOnly]=useState(false),[xray,setXray]=useState(true);
 const [panelOpen,setPanelOpen]=useState(false),[panelTab,setPanelTab]=useState<'muscle'|'origin'|'injury'>('origin'),[anchor,setAnchor]=useState<NeuroAnchor>({x:.5,y:.5,width:0,height:0,visible:false});
 const chosen=modelNerveInfo(selected);
 const closePanel=()=>setPanelOpen(false);
 const selectNerve=(name:string)=>{setSelected(name);setSelectedMuscle('');setNerves(true);setPanelOpen(!!name);setPanelTab('origin');if(!name){setRelatedOnly(false);setIsolate(false);setSide('both');}};
 useEffect(()=>{const sync=()=>{const next=initialModelSelection(window.location.hash);selectNerve(next.selected);setSide(next.side);if(next.selectedMuscle){setSelectedMuscle(next.selectedMuscle);setMuscles(true);setRelatedOnly(true);setIsolate(true);}};sync();window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync);},[]);
 useEffect(()=>{if(!attempt||!host.current)return;const abort=new AbortController();setStatus('loading');import('../lib/neuro-3d-scene').then(m=>m.createNeuroScene(host.current!,abort.signal,(name,pickedSide)=>{selectNerve(name);setSide(pickedSide);},setAnchor)).then(s=>{if(abort.signal.aborted){s.dispose();return;}scene.current=s;setStatus('ready');}).catch(error=>{if(!abort.signal.aborted){console.warn('Neural model load failed:',error);setStatus('error');}});return()=>{abort.abort();scene.current?.dispose();scene.current=null;};},[attempt]);
 useEffect(()=>{scene.current?.update({selected,selectedMuscle,side,bones,muscles:musclesVisible,nerves,origins,isolate,relatedOnly,xray});},[selected,selectedMuscle,side,bones,musclesVisible,nerves,origins,isolate,relatedOnly,xray,status]);
 const nerveName=(r:string,n:string)=>neuralRegions.find(x=>x.id===r)?.nerves.find(x=>x.id===n)?.name[language]??n;
 const label=(name:string)=>{const info=modelNerveInfo(name);return info?.model[0]==='thoracic'?t('עצבים בין־צלעיים (קבוצה)','Intercostal nerves (group)'):info?.nerve.name[language]??name;};
 const showNervesOnly=()=>{setNerves(true);setOrigins(true);setBones(false);setMuscles(false);setRelatedOnly(false);setSelectedMuscle('');};
 const showSupplied=()=>{setSelectedMuscle('');setNerves(true);setMuscles(true);setRelatedOnly(true);setIsolate(true);setXray(true);};
 const showOneMuscle=(slug:string)=>{showSupplied();setSelectedMuscle(slug);};
 const entries=chosen?.supply.filter((p,i,a)=>a.findIndex(x=>x.supply.slug===p.supply.slug&&x.nerve.id===p.nerve.id)===i)??[];
 const visibleSupply=new Set(entries.filter(p=>hasModelMuscle(p.supply.slug)).map(p=>p.supply.slug));
 const placement=contextCardPlacement(anchor,Math.min(255,anchor.height*.52));
 const roots=chosen?.model[0]==='thoracic'?'T1–T11':chosen?.nerve.roots.join(' · ')??'';
 const card=chosen&&panelOpen?<article className="neuro-context-card" data-neuro-supply data-neuro-context-card role="region" aria-label={t('מידע על העצב הנבחר','Selected nerve information')} dir={he?'rtl':'ltr'} style={status==='ready'&&anchor.width?{...placement,right:'auto'}:undefined} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();closePanel();}}}>
  <header className="neuro-context-header"><div><strong>{label(selected)}</strong><small dir="ltr">{roots}</small></div><button type="button" className="neuro-context-close" aria-label={t('סגור כרטיס עצב','Close nerve card')} onClick={closePanel}>×</button></header>
  <div className="neuro-context-tabs" aria-label={t('מידע לפי נושא','Information topics')}>{([['origin',t('מסלול ותפקיד','Path & function')],['muscle',t('שרירים','Muscles')],['injury',t('פגיעה','Injury')]] as const).map(([id,name])=><button type="button" key={id} data-neuro-context-tab={id} aria-pressed={panelTab===id} onClick={()=>setPanelTab(id)}>{name}</button>)}</div>
  <div className="neuro-context-body" data-neuro-context-body>
   {panelTab==='muscle'?<>
    {entries.length===0?<p>{t('לא קיימים שרירים מקושרים. עצב תחושתי אינו מעצבב שריר.','No mapped muscles. Sensory nerves do not supply muscle.')}</p>:<>
     <button className="neuro-context-action" type="button" onClick={showSupplied}>{t('הצג שוב את כל השרירים המעוצבבים','Show all supplied muscles again')}</button>
     <div className="neuro-context-muscles">{entries.map(({nerve,supply})=>{const item=catalog.get(supply.slug),inModel=hasModelMuscle(supply.slug);return <div key={nerve.id+':'+supply.slug} data-neuro-supplied-muscle={supply.slug} className="neuro-context-muscle"><div><strong>{he?item?.name??supply.slug:item?.en??supply.slug}</strong>{supply.note&&<small>{supply.note[language]}</small>}{!inModel&&<small>{t('מידע בלבד — אינו מיוצג במודל','Learning only — not in model')}</small>}</div>{inModel&&<button type="button" aria-label={t('הצג עם העצב','Show with nerve')} aria-pressed={selectedMuscle===supply.slug} onClick={()=>showOneMuscle(supply.slug)}>{selectedMuscle===supply.slug?'✓':t('הצג','Show')}</button>}</div>;})}</div>
     <small>{visibleSupply.size} {t('שרירים מיוצגים במודל','muscles represented in model')}</small>
    </>}
   </>:panelTab==='origin'?<>
    <button className="neuro-context-action" type="button" data-nerve-show-path disabled={status!=='ready'} onClick={()=>{setNerves(true);setOrigins(false);setBones(false);setMuscles(false);setRelatedOnly(false);setSelectedMuscle('');setIsolate(true);scene.current?.focus(true);}}>{t('הצג את מסלול העצב במודל','Show nerve pathway in model')}</button><NervePathwaySummary name={selected} language={language}/><strong>{chosen.region.name[language]}</strong><strong dir="ltr">{roots}</strong><small>{t('המודל מציג את הגאומטריה הקיימת בלבד, לא את כל הענפים.','The model shows available geometry only, not all branches.')}</small>
    <button className="neuro-context-action" type="button" onClick={()=>{setOrigins(true);setNerves(true);scene.current?.reset();}}>{t('הצג שורשים במודל','Show roots in model')}</button><small>{t('רמות שכיחות של תרומה לעצב; אין מעקב אחר סיב בודד.','Usual contributing levels; not individual fiber tracing.')}</small>
   </>:<>
    <p>{nerveInjuryEffects[chosen.nerve.id]?.[language]??t('ייתכנו שינויים בתפקוד בהתאם לסוג העצב והיקף הפגיעה.','Function may change depending on nerve type and extent of injury.')}</p><small>{t('דוגמאות לימודיות בלבד. הביטוי משתנה לפי מיקום וחומרת הפגיעה; לא ניתן לאבחן לפי המודל.','Educational examples only. Findings vary with lesion location and severity; the model cannot diagnose.')}</small>
   </>}
  </div>
 </article>:null;
 return <div className="care-stack" data-neuro-3d data-status={status} onKeyDown={e=>{if(e.key==="Escape"&&panelOpen)closePanel();}}>
 <h2>{t('גוף האדם: עצבים, שרירים ושלד בתלת־ממד','Human body: nerves, muscles & skeleton in 3D')}</h2>
 <p>{t('שכבות אנטומיות מאותו מודל ומנח של Z-Anatomy. אפשר לראות את חוט השדרה, שורשי עצבי השדרה וחלק ממסלולי המקלעת הזרועית, לצד עצבים היקפיים ושרירים נבחרים. הכיסוי חלקי, ואין חיבור גאומטרי רציף לכל ענף מוטורי.','Anatomical layers in a shared source pose from Z-Anatomy: spinal cord, spinal nerve roots, selected brachial plexus pathways, peripheral nerves and muscles. Coverage is partial; not every motor branch is represented by a continuous geometric connection.')}</p>
 <div className="care-actions">{status==='idle'||status==='error'?<button className="button primary" onClick={()=>setAttempt(n=>n+1)}>{status==='error'?t('נסה שוב','Retry'):t('טען את המודל','Load 3D model')}</button>:null}{status==='loading'&&<p role="status">{t('טוען מודל…','Loading model…')}</p>}{status==='error'&&<p role="alert">{t('המודל אינו זמין במכשיר זה. רשימת העצבים והאטלס הדו־ממדי נשארים זמינים.','The model is unavailable on this device. The nerve list and 2D atlas remain available.')}</p>}</div>
 <label className="care-field">{t('בחירת עצב','Select nerve')}<select value={selected} data-neuro-3d-select onChange={e=>selectNerve(e.target.value)}><option value="">{t('כל העצבים הקיימים','All available nerves')}</option>{modelNerves.map(([r,n,name])=><option key={name} value={name}>{r==='thoracic'?t('עצבים בין־צלעיים (קבוצה)','Intercostal nerves (group)'):nerveName(r,n)}{he&&r!=='thoracic'?' · '+name:''}</option>)}</select></label>
 {status!=='ready'&&card}
 <div className="neuro-layer-presets"><button className="button secondary" onClick={showNervesOnly}>{t('עצבים בלבד','Nerves only')}</button><button className="button primary" disabled={!selected} onClick={showSupplied}>{t('עצב + שרירים מעוצבבים','Nerve + supplied muscles')}</button></div>
 <div className="anatomy-region-list neuro-layer-controls">
 <button aria-pressed={bones} onClick={()=>setBones(v=>!v)}>{t('עצמות','Bones')}</button>
 <button aria-pressed={musclesVisible&&!relatedOnly} onClick={()=>{setMuscles(v=>relatedOnly?true:!v);setRelatedOnly(false);setSelectedMuscle('');}}>{t('כל השרירים במודל','All model muscles')}</button>
 <button aria-pressed={nerves} onClick={()=>setNerves(v=>!v)}>{t('עצבים היקפיים','Peripheral nerves')}</button>
 <button aria-pressed={origins} onClick={()=>setOrigins(v=>!v)}>{t('חוט שדרה ושורשים','Spinal cord & roots')}</button>
 <button aria-pressed={xray} onClick={()=>setXray(v=>!v)}>{t('שקיפות עצמות ושרירים','X-ray context')}</button>
 <button disabled={!selected} aria-pressed={!!selected&&isolate} onClick={()=>{setIsolate(v=>!v);setNerves(true);}}>{t('בודד עצב','Isolate nerve')}</button>
 <label>{t('צד','Side')}<select value={side} onChange={e=>setSide(e.target.value as Side)}><option value="both">{t('שניהם','Both')}</option><option value="right">{t('ימין','Right')}</option><option value="left">{t('שמאל','Left')}</option></select></label></div>
 <div className="neuro-context-stage" hidden={status!=='ready'}>
 <div ref={host} className="neuro-3d-stage" aria-label={t('מודל אינטראקטיבי של עצבים ושרירים','Interactive nerve and muscle model')}/>
 {panelOpen&&chosen&&anchor.visible&&<span className="neuro-context-pin" aria-hidden="true" style={{left:(anchor.x*100)+'%',top:(anchor.y*100)+'%'}}/>}
 {status==='ready'&&card}
 {!panelOpen&&chosen&&status==='ready'&&<button className="neuro-context-reopen" type="button" onClick={()=>setPanelOpen(true)}>{t('מידע על העצב','Nerve information')}</button>}
 </div>
 {status==='ready'&&<><div className="care-actions"><button onClick={()=>scene.current?.view('front')}>{t('קדמי','Front')}</button><button onClick={()=>scene.current?.view('back')}>{t('אחורי','Back')}</button><button onClick={()=>scene.current?.view('left')}>{t('צדי','Side')}</button><button disabled={!selected} onClick={()=>scene.current?.focus()}>{t('התמקד בעצב','Focus nerve')}</button><button onClick={()=>scene.current?.reset()}>{t('איפוס תצוגה','Reset view')}</button></div><small>{t('הקש על עצב לפתיחת כרטיס לידו. סובב וצבוט להגדלה, או בחר מהרשימה.','Tap a nerve to open its card nearby. Rotate and pinch to zoom, or use the list.')}</small></>}
 <div className="neuro-key"><span><i style={{background:'#ffbc49'}}/>{t('עצב נבחר','Selected nerve')}</span><span><i style={{background:'#ffd78a'}}/>{t('חוט שדרה ושורשים (הקשר)','Cord & roots (context)')}</span><span><i style={{background:'#43d6bc'}}/>{t('שריר מקושר','Linked muscle')}</span><span><i style={{background:'#74a4e5'}}/>{t('עצבוב חלקי/משתנה','Partial/variable supply')}</span></div>
 <p className="care-muted">{t('הצבע מציין קשר עצבוב מתועד, לא התכווצות פעילה או סיבי עצב מדויקים. שורשים מוצגים כהקשר ולא כמעקב אחר סיב ספציפי. אינו כלי אבחון.','Color shows mapped innervation, not active contraction or precise individual nerve fibers. Roots are shown for context, not exact fiber tracing. Not a diagnostic tool.')}</p>
 <details><summary>{t('מקור ורישיון','Source & license')}</summary><p><a href="https://www.msdmanuals.com/professional/neurologic-disorders/peripheral-nervous-system-and-motor-unit-disorders/mononeuropathies" target="_blank" rel="noreferrer">MSD Manual · Mononeuropathies</a></p><p>Z-Anatomy contributors · adapted by DoctorCoach · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a></p><a href="https://github.com/Z-Anatomy/Models-of-human-anatomy" target="_blank" rel="noreferrer">Z-Anatomy</a> · <a href="/anatomy/neuro-3d-source-and-license.json">{t('מקור ופרטי המודל','Source and asset inventory')}</a></details>
 </div>;
}
