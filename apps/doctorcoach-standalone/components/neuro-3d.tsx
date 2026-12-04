'use client';
import {useEffect,useRef,useState} from 'react';
import {neuralRegions,nerveAtlasHref} from '../lib/neural-atlas';
import {modelNerves,modelNerveInfo,initialModelSelection,hasModelMuscle} from '../lib/neuro-3d-mapping';
import {anatomyHash,learningCard} from '../lib/anatomy-learning';
import {muscles} from '../lib/anatomy-catalog';
import {useLanguage} from './language-provider';
import type {NeuroScene} from '../lib/neuro-3d-scene';
type Side='both'|'left'|'right';
const catalog=new Map(muscles.map(m=>[m.slug,m]));
export function Neuro3D(){
 const {language}=useLanguage(),he=language==='he',t=(h:string,e:string)=>he?h:e;
 const host=useRef<HTMLDivElement>(null),scene=useRef<NeuroScene|null>(null);
 const [status,setStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle'),[attempt,setAttempt]=useState(0),[selected,setSelected]=useState(''),[selectedMuscle,setSelectedMuscle]=useState(''),[side,setSide]=useState<Side>('both'),[bones,setBones]=useState(true),[musclesVisible,setMuscles]=useState(false),[nerves,setNerves]=useState(true),[origins,setOrigins]=useState(true),[isolate,setIsolate]=useState(false),[relatedOnly,setRelatedOnly]=useState(false),[xray,setXray]=useState(true);
 const chosen=modelNerveInfo(selected);
 const selectNerve=(name:string)=>{setSelected(name);setSelectedMuscle('');setNerves(true);if(!name){setRelatedOnly(false);setIsolate(false);}};
 useEffect(()=>{const sync=()=>{const next=initialModelSelection(window.location.hash);selectNerve(next.selected);setSide(next.side);if(next.selectedMuscle){setSelectedMuscle(next.selectedMuscle);setMuscles(true);setRelatedOnly(true);setIsolate(true);}};sync();window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync);},[]);
 useEffect(()=>{if(!attempt||!host.current)return;const abort=new AbortController();setStatus('loading');import('../lib/neuro-3d-scene').then(m=>m.createNeuroScene(host.current!,abort.signal,(name,pickedSide)=>{selectNerve(name);setSide(pickedSide);})).then(s=>{if(abort.signal.aborted){s.dispose();return;}scene.current=s;setStatus('ready');}).catch(error=>{if(!abort.signal.aborted){console.warn('Neural model load failed:',error);setStatus('error');}});return()=>{abort.abort();scene.current?.dispose();scene.current=null;};},[attempt]);
 useEffect(()=>{scene.current?.update({selected,selectedMuscle,side,bones,muscles:musclesVisible,nerves,origins,isolate,relatedOnly,xray});},[selected,selectedMuscle,side,bones,musclesVisible,nerves,origins,isolate,relatedOnly,xray,status]);
 const nerveName=(r:string,n:string)=>neuralRegions.find(x=>x.id===r)?.nerves.find(x=>x.id===n)?.name[language]??n;
 const label=(name:string)=>{const info=modelNerveInfo(name);return info?.model[0]==='thoracic'?t('עצבים בין־צלעיים (קבוצה)','Intercostal nerves (group)'):info?.nerve.name[language]??name;};
 const showNervesOnly=()=>{setNerves(true);setOrigins(true);setBones(false);setMuscles(false);setRelatedOnly(false);setSelectedMuscle('');};
 const showSupplied=()=>{setSelectedMuscle('');setNerves(true);setMuscles(true);setRelatedOnly(true);setIsolate(true);setXray(true);};
 const showOneMuscle=(slug:string)=>{showSupplied();setSelectedMuscle(slug);};
 const entries=chosen?.supply.filter((p,i,a)=>a.findIndex(x=>x.supply.slug===p.supply.slug&&x.nerve.id===p.nerve.id)===i)??[];
 const visibleSupply=new Set(entries.filter(p=>hasModelMuscle(p.supply.slug)).map(p=>p.supply.slug));
 return <div className="care-stack" data-neuro-3d data-status={status}>
 <h2>{t('גוף האדם: עצבים, שרירים ושלד בתלת־ממד','Human body: nerves, muscles & skeleton in 3D')}</h2>
 <p>{t('שכבות אנטומיות מאותו מודל ומנח של Z-Anatomy. אפשר לראות את חוט השדרה, שורשי עצבי השדרה וחלק ממסלולי המקלעת הזרועית, לצד עצבים היקפיים ושרירים נבחרים. הכיסוי חלקי, ואין חיבור גאומטרי רציף לכל ענף מוטורי.','Anatomical layers in a shared source pose from Z-Anatomy: spinal cord, spinal nerve roots, selected brachial plexus pathways, peripheral nerves and muscles. Coverage is partial; not every motor branch is represented by a continuous geometric connection.')}</p>
 <div className="care-actions">{status==='idle'||status==='error'?<button className="button primary" onClick={()=>setAttempt(n=>n+1)}>{status==='error'?t('נסה שוב','Retry'):t('טען את המודל','Load 3D model')}</button>:null}{status==='loading'&&<p role="status">{t('טוען מודל…','Loading model…')}</p>}{status==='error'&&<p role="alert">{t('המודל אינו זמין במכשיר זה. רשימת העצבים והאטלס הדו־ממדי נשארים זמינים.','The model is unavailable on this device. The nerve list and 2D atlas remain available.')}</p>}</div>
 <label className="care-field">{t('בחירת עצב','Select nerve')}<select value={selected} data-neuro-3d-select onChange={e=>selectNerve(e.target.value)}><option value="">{t('כל העצבים הקיימים','All available nerves')}</option>{modelNerves.map(([r,n,name])=><option key={name} value={name}>{r==='thoracic'?t('עצבים בין־צלעיים (קבוצה)','Intercostal nerves (group)'):nerveName(r,n)}{he&&r!=='thoracic'?' · '+name:''}</option>)}</select></label>
 <div className="neuro-layer-presets"><button className="button secondary" onClick={showNervesOnly}>{t('עצבים בלבד','Nerves only')}</button><button className="button primary" disabled={!selected} onClick={showSupplied}>{t('עצב + שרירים מעוצבבים','Nerve + supplied muscles')}</button></div>
 <div className="anatomy-region-list neuro-layer-controls">
 <button aria-pressed={bones} onClick={()=>setBones(v=>!v)}>{t('עצמות','Bones')}</button>
 <button aria-pressed={musclesVisible&&!relatedOnly} onClick={()=>{setMuscles(v=>relatedOnly?true:!v);setRelatedOnly(false);setSelectedMuscle('');}}>{t('כל השרירים במודל','All model muscles')}</button>
 <button aria-pressed={nerves} onClick={()=>setNerves(v=>!v)}>{t('עצבים היקפיים','Peripheral nerves')}</button>
 <button aria-pressed={origins} onClick={()=>setOrigins(v=>!v)}>{t('חוט שדרה ושורשים','Spinal cord & roots')}</button>
 <button aria-pressed={xray} onClick={()=>setXray(v=>!v)}>{t('שקיפות עצמות ושרירים','X-ray context')}</button>
 <button disabled={!selected} aria-pressed={!!selected&&isolate} onClick={()=>{setIsolate(v=>!v);setNerves(true);}}>{t('בודד עצב','Isolate nerve')}</button>
 <label>{t('צד','Side')}<select value={side} onChange={e=>setSide(e.target.value as Side)}><option value="both">{t('שניהם','Both')}</option><option value="right">{t('ימין','Right')}</option><option value="left">{t('שמאל','Left')}</option></select></label></div>
 <div ref={host} className="neuro-3d-stage" hidden={status!=='ready'} aria-label={t('מודל אינטראקטיבי של עצבים ושרירים','Interactive nerve and muscle model')}/>
 {status==='ready'&&<><div className="care-actions"><button onClick={()=>scene.current?.view('front')}>{t('קדמי','Front')}</button><button onClick={()=>scene.current?.view('back')}>{t('אחורי','Back')}</button><button onClick={()=>scene.current?.view('left')}>{t('צדי','Side')}</button><button disabled={!selected} onClick={()=>scene.current?.focus()}>{t('התמקד בעצב','Focus nerve')}</button><button onClick={()=>scene.current?.reset()}>{t('איפוס תצוגה','Reset view')}</button></div><small>{t('הקש על עצב גלוי לבחירתו, סובב וצבוט להגדלה. אפשר גם לבחור מהרשימה.','Tap a visible nerve to select it, rotate and pinch to zoom, or use the list.')}</small></>}
 <div className="neuro-key"><span><i style={{background:'#ffbc49'}}/>{t('עצב נבחר','Selected nerve')}</span><span><i style={{background:'#ffd78a'}}/>{t('חוט שדרה ושורשים (הקשר)','Cord & roots (context)')}</span><span><i style={{background:'#43d6bc'}}/>{t('שריר מקושר','Linked muscle')}</span><span><i style={{background:'#74a4e5'}}/>{t('עצבוב חלקי/משתנה','Partial/variable supply')}</span></div>
 {chosen&&<article className="neural-selected care-stack" data-neuro-supply>
 <h3>{label(selected)}</h3>
 {chosen.model[0]!=='thoracic'?<><strong dir="ltr">{chosen.nerve.roots.join(' · ')}</strong><p>{chosen.nerve.description[language]}</p></>:<p>{t('קבוצת עצבים בין־צלעיים T1–T11. המודל אינו מפריד בין רמות; האטלס הלימודי מפרט כל רמה בנפרד.','Intercostal nerve group T1–T11. The geometry does not distinguish each level; the educational atlas lists them separately.')}</p>}
 <h4>{t('שרירים המקבלים עצבוב (כולל ענפי משנה)','Muscles supplied (including branches)')}</h4>
 {selectedMuscle&&<button className="button secondary" onClick={showSupplied}>{t('הצג שוב את כל השרירים המעוצבבים','Show all supplied muscles again')}</button>}
 {entries.length===0?<p>{t('אין שרירים מקושרים לעצב זה במיפוי הקיים. עצב תחושתי יכול שלא לעצבב שריר.','No muscle links are mapped for this nerve. A sensory nerve may not supply muscle.')}</p>:<>
 <p>{visibleSupply.size} {t('שרירים או חלקי שרירים זמינים בשכבה התלת־ממדית. האחרים זמינים במידע הלימודי בלבד.','muscles or muscle parts are available in the 3D layer; others appear in learning content only.')}</p>
 <div className="neuro-muscle-supply">{entries.map(({nerve,supply})=>{const item=catalog.get(supply.slug),card=learningCard(supply.slug);return <div key={nerve.id+':'+supply.slug} className="neural-path-link" data-neuro-supplied-muscle={supply.slug}><div><strong>{he?item?.name??supply.slug:item?.en??supply.slug}</strong><small>{nerve.name[language]} · {hasModelMuscle(supply.slug)?t('מיוצג במודל','In model'):t('מידע בלבד','Learning only')}</small>{supply.note&&<small>{supply.note[language]}</small>}</div>{hasModelMuscle(supply.slug)&&<button className="button secondary" aria-pressed={selectedMuscle===supply.slug} onClick={()=>showOneMuscle(supply.slug)}>{t('הצג עם העצב','Show with nerve')}</button>}{card&&<a href={anatomyHash({region:card.region,muscle:supply.slug,side,view:card.view})}>{t('כרטיס השריר','Muscle card')}</a>}</div>;})}</div></>}
 <a className="button secondary" href={chosen.model[0]==='thoracic'?nerveAtlasHref('thoracic'):nerveAtlasHref(chosen.region.id,chosen.nerve.id,undefined,side)}>{t('פתח באטלס המקלעות ובמיפוי השרירים','Open linked pathway and muscle map')}</a>
 </article>}
 <p className="care-muted">{t('הצבע מציין קשר עצבוב מתועד, לא התכווצות פעילה או סיבי עצב מדויקים. שורשים מוצגים כהקשר ולא כמעקב אחר סיב ספציפי. אינו כלי אבחון.','Color shows mapped innervation, not active contraction or precise individual nerve fibers. Roots are shown for context, not exact fiber tracing. Not a diagnostic tool.')}</p>
 <details><summary>{t('מקור ורישיון','Source & license')}</summary><p>Z-Anatomy contributors · adapted by DoctorCoach · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a></p><a href="https://github.com/Z-Anatomy/Models-of-human-anatomy" target="_blank" rel="noreferrer">Z-Anatomy</a> · <a href="/anatomy/neuro-3d-source-and-license.json">{t('מקור ופרטי המודל','Source and asset inventory')}</a></details>
 </div>;
}
