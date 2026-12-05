'use client';
import './anatomy-stage.css';
import type {AnatomyRenderQuality} from '../lib/anatomy-render-budget';
export function AnatomyQualityControl({language,value,onChange,disabled=false}:{language:'he'|'en';value:AnatomyRenderQuality;onChange:(value:AnatomyRenderQuality)=>void;disabled?:boolean}){
 const he=language==='he';
 return <label className="anatomy-quality-control"><span>{he?'איכות תצוגה':'Display quality'}</span><select data-anatomy-quality-select aria-label={he?'איכות תצוגה':'Display quality'} disabled={disabled} value={value} onChange={e=>onChange(e.target.value as AnatomyRenderQuality)}><option value="auto">{he?'אוטומטית':'Automatic'}</option><option value="detail">{he?'חדות גבוהה':'High clarity'}</option><option value="economy">{he?'חיסכון בסוללה':'Battery saver'}</option></select><small>{he?'משנה את חדות התצוגה בלבד; המבנים האנטומיים נשמרים.':'Changes display resolution only; anatomical structures are preserved.'}</small></label>;
}
