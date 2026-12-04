'use client';
import {modelNerveInfo,modelNerves} from '../lib/neuro-3d-mapping';
import {nerveInjuryEffects,contextCardPlacement,type NeuroAnchor} from '../lib/neuro-context-card';
import {NervePathwaySummary} from './nerve-pathway-summary';
import {muscles} from '../lib/anatomy-catalog';
import type {AnatomyModel} from '../lib/anatomy-models';
import type {NeuralLayerOptions} from '../lib/anatomy-neural-layer';
import type {CSSProperties} from 'react';
const catalog=new Map(muscles.map(m=>[m.slug,m]));
export type NerveTab='muscle'|'origin'|'injury';
type Props={language:'he'|'en';value:NeuralLayerOptions;status:'idle'|'loading'|'ready'|'error';onChange:(patch:Partial<NeuralLayerOptions>)=>void;onPick:(name:string)=>void;onFocus:()=>void;onRetry:()=>void;onOnly:()=>void;onOpen:()=>void};
export function DetailedNeuralControls({language,value,status,onChange,onPick,onFocus,onRetry,onOnly,onOpen}:Props){
 const he=language==='he',t=(h:string,e:string)=>he?h:e;
 return <section className="care-stack tendon-toolbar" data-detailed-neural-toolbar>
  <p>{t('לחצו על עצב במודל או בחרו מהרשימה כדי לראות את המסלול והתפקיד שלו.','Tap a nerve or choose from the list to see its pathway and function.')}</p>
  {status==='loading'&&<p role="status">{t('טוען ומיישר את שכבת העצבים…','Loading and aligning nerve layer…')}</p>}
  {status==='error'&&<p role="alert">{t('שכבת התלת־ממד לא נטענה. אפשר להמשיך ללמוד דרך רשימת העצבים.','The 3D layer could not load. You can still use the nerve information list.')} <button type="button" onClick={onRetry}>{t('נסה שוב','Retry')}</button></p>}
  <label>{t('בחירת עצב','Select nerve')}<select data-detailed-neural-select value={value.selected} onChange={e=>onPick(e.target.value)}><option value="">{t('כל העצבים','All nerves')}</option>{modelNerves.map(([r,n,name])=>{const info=modelNerveInfo(name);return <option key={name} value={name}>{r==='thoracic'?t('עצבים בין־צלעיים (קבוצה)','Intercostal nerves (group)'):info?.nerve.name[language]??name}{he?' · '+name:''}</option>})}</select></label>
  <div className="anatomy-region-list atlas-neural-basic"><button type="button" aria-pressed={value.context==='bones'} onClick={()=>onChange({context:value.context==='bones'?'none':'bones'})}>{t('הוסף שלד','Add skeleton')}</button><button type="button" disabled={!value.selected} aria-pressed={value.context==='related'} onClick={()=>onChange({context:'related',selectedMuscle:'',isolate:true,nerves:true,xray:true})}>{t('עצב ושרירים מקושרים','Nerve & linked muscles')}</button><button type="button" disabled={status!=='ready'||!value.selected} onClick={onFocus}>{t('התמקד בעצב','Focus nerve')}</button><button type="button" disabled={!value.selected} onClick={()=>onPick('')}>{t('כל העצבים','All nerves')}</button><button type="button" disabled={!value.selected} onClick={onOpen}>{t('מידע על העצב','Nerve information')}</button></div>
  <details className="atlas-advanced-neural" data-neural-advanced><summary>{t('אפשרויות תצוגה נוספות','More display options')}</summary>
  <div className="anatomy-region-list" role="group" aria-label={t('שכבות עצביות','Neural layers')}>
   <button type="button" aria-pressed={value.nerves} onClick={()=>onChange({nerves:!value.nerves})}>{t('עצבים היקפיים','Peripheral nerves')}</button><button type="button" aria-pressed={value.origins} onClick={()=>onChange({origins:!value.origins})}>{t('חוט שדרה ושורשים','Spinal cord & roots')}</button><button type="button" aria-pressed={value.xray} onClick={()=>onChange({xray:!value.xray})}>{t('שקיפות מבנים','Translucent context')}</button>
   <button type="button" aria-pressed={value.isolate} disabled={!value.selected} onClick={()=>onChange({isolate:!value.isolate,nerves:true})}>{t('בודד עצב','Isolate nerve')}</button>
  </div>
  <div className="anatomy-region-list" role="group" aria-label={t('הקשר אנטומי','Anatomical context')}>
   <button type="button" aria-pressed={value.context==='none'} onClick={onOnly}>{t('עצבים בלבד','Nerves only')}</button>
   <label>{t('צד','Side')}<select data-detailed-neural-side value={value.side} onChange={e=>onChange({side:e.target.value as NeuralLayerOptions['side']})}><option value="both">{t('שניהם','Both')}</option><option value="right">{t('ימין','Right')}</option><option value="left">{t('שמאל','Left')}</option></select></label>

  </div>
  <small>{t('המסלולים הותאמו בקירוב למנח השלד. מיועד ללמידה ולא לאבחון.','Source paths are approximately registered to the skeleton. Educational, not diagnostic.')}</small>
  <small>{t('מקור מסלולי העצבים:','Nerve path source:')} <a href="https://github.com/Z-Anatomy/Models-of-human-anatomy" target="_blank" rel="noreferrer">Z-Anatomy</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a> · {t('עיבוד והתאמת מנח DoctorCoach','Pose registration by DoctorCoach')}</small>
  </details>
 </section>;
}
export function DetailedNeuralCard({language,value,tab,onTab,onClose,onChange,model,anchor,onFocusPath,inline=false}:{language:'he'|'en';value:NeuralLayerOptions;tab:NerveTab;onTab:(t:NerveTab)=>void;onClose:()=>void;onChange:(patch:Partial<NeuralLayerOptions>)=>void;model:AnatomyModel;anchor:NeuroAnchor;onFocusPath:()=>void;inline?:boolean}){
 const info=modelNerveInfo(value.selected);if(!info)return null;
 const he=language==='he',t=(h:string,e:string)=>he?h:e;
 const entries=info.supply.filter((p,i,a)=>a.findIndex(x=>x.supply.slug===p.supply.slug&&x.nerve.id===p.nerve.id)===i);
 const represented=new Set(model.structures.filter(s=>s.layer==='muscle'&&s.learningId).map(s=>s.learningId));
 const style:CSSProperties|undefined=inline?undefined:anchor.width?{...contextCardPlacement(anchor,Math.min(290,anchor.height*.65)),right:'auto'}:undefined;
 const roots=info.model[0]==='thoracic'?'T1–T11':info.nerve.roots.join(' · ');
 return <article className={'tendon-context-card detailed-neural-card'+(inline?' detailed-neural-inline':'')} data-detailed-neural-card role="region" aria-label={t('מידע על העצב','Nerve information')} dir={he?'rtl':'ltr'} style={style} onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
  <header><div><strong>{info.model[0]==='thoracic'?t('עצבים בין־צלעיים','Intercostal nerves'):info.nerve.name[language]}</strong><small dir="ltr">{roots}</small></div><button type="button" aria-label={t('סגור כרטיס עצב','Close nerve card')} onClick={onClose}>×</button></header>
  <div className="tendon-context-tabs">{([['origin',t('מסלול ותפקיד','Path & function')],['muscle',t('שרירים','Muscles')],['injury',t('פגיעה','Injury')]] as const).map(([id,label])=><button key={id} type="button" data-detailed-neural-tab={id} aria-pressed={tab===id} onClick={()=>onTab(id)}>{label}</button>)}</div>
  <div className="tendon-context-body">{tab==='muscle'?<>
   {entries.length? <><button type="button" onClick={()=>onChange({context:'related',selectedMuscle:'',nerves:true,isolate:true,xray:true})}>{t('הצג את השרירים המקושרים','Show linked muscles')}</button>{entries.map(({nerve,supply})=>{const item=catalog.get(supply.slug),known=represented.has(supply.slug);return <div key={nerve.id+':'+supply.slug} data-detailed-neural-muscle={supply.slug} className="neural-detailed-muscle"><div><strong>{he?item?.name??supply.slug:item?.en??supply.slug}</strong>{supply.note&&<small>{supply.note[language]}</small>}{!known&&<small>{t('מידע בלבד — לא מיוצג במודל','Learning only — not represented')}</small>}</div>{known&&<button type="button" aria-label={t('הצג את השריר עם העצב','Show muscle with nerve')} aria-pressed={value.selectedMuscle===supply.slug} onClick={()=>onChange({context:'related',selectedMuscle:supply.slug,nerves:true,isolate:true,xray:true})}>{t('הצג','Show')}</button>}</div>;})}</>:<p>{t('אין במיפוי זה שרירים מקושרים.','No muscle links in this mapping.')}</p>}
   <small>{t('ירוק: קשר עצבוב ממופה; כחול: קשר חלקי או משתנה. אין זו מדידת פעילות או סיב מוטורי רציף.','Green: mapped supply; blue: partial/variable supply. Not muscle activation or continuous motor fibers.')}</small>
  </>:tab==='origin'?<><button type="button" data-nerve-show-path disabled={inline} onClick={()=>{onChange({isolate:true,nerves:true,origins:false,context:'none',selectedMuscle:''});onFocusPath();}}>{t('הצג את מסלול העצב במודל','Show nerve pathway in model')}</button><NervePathwaySummary name={value.selected} language={language}/><strong>{info.region.name[language]}</strong><p dir="ltr">{roots}</p><button type="button" onClick={()=>onChange({origins:!value.origins,nerves:true})} aria-pressed={value.origins}>{value.origins?t('הסתר שורשים','Hide roots'):t('הצג את השורשים','Show roots')}</button><small>{t('מסלול אנטומי טיפוסי. המודל מציג את הגאומטריה הקיימת בלבד, לא את כל הענפים.','Typical anatomical route. The model shows available geometry only, not every branch.')}</small></>:<><p>{nerveInjuryEffects[info.nerve.id]?.[language]??t('ההשפעה על התפקוד תלויה במיקום ובהיקף הפגיעה.','Function depends on lesion location and severity.')}</p><small>{t('להמחשה לימודית בלבד, לא אבחון.','Educational only, not diagnosis.')}</small></>}</div>
 </article>;
}
