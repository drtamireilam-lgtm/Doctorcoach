'use client';
import {useRef,useState} from 'react';
import {useLanguage} from './language-provider';
import {parseTechniqueTrainingReview,type TechniqueTrainingReview} from '../lib/technique-training-review';
export function TechniqueTrainingReviewPanel(){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const [review,setReview]=useState<TechniqueTrainingReview|null>(null),[error,setError]=useState(false);const generation=useRef(0);
 async function load(file:File){const id=++generation.current;setReview(null);setError(false);try{if(file.size>250_000)throw Error('File too large');const r=parseTechniqueTrainingReview(JSON.parse(await file.text()));if(id===generation.current)setReview(r);}catch{if(id===generation.current)setError(true);}}
 return <section className="panel care-stack" data-technique-review="local-only"><h2>{t('סקירת טכניקה · Smart Training LAB','Technique review · Smart Training LAB')}</h2><p className="care-muted">{t('פתחו דוח שיוצא מ-Technique Validation 6.0. מידע שהתקבל מקובץ חיצוני, לא אימות עצמאי. הדוח נשאר במסך זה ואינו משויך לאימון, משנה RPE או משקל, או נשלח לשרת.','Open a report exported by Technique Validation 6.0. Externally supplied, not independently authenticated. It remains in this view, is not attached to a workout, does not change RPE or load and is not sent to the server.')}</p>
 <a className="button secondary" href="/lab-motion/index.html" target="_blank" rel="noopener noreferrer">{t('פתיחת Powerlifting Judge','Open Powerlifting Judge')}</a>
 <label>{t('ייבוא דוח JSON לקריאה בלבד','Import read-only JSON report')}<input aria-label={t('ייבוא דוח טכניקה','Import technique report')} type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void load(f);}}/></label>
 {error&&<p role="alert" className="care-error">{t('הדוח אינו תקין או לא נתמך.','Invalid or unsupported review report.')}</p>}
 {review&&<><h3>{review.lift==='squat'?t('סקוואט','Squat'):review.lift==='bench'?t('בנץ׳','Bench press'):t('דדליפט','Deadlift')} · {review.events.length} {t('מועמדים','candidates')}</h3><div className="smart-table-scroll"><table><thead><tr><th>{t('זמן גולמי','Raw time')} (s)</th><th>{t('זמן חלופי','Alternative time')} (s)</th><th>{t('משך נצפה','Observed span')} (s)</th><th>{t('זוויות גולמיות / חציון / טווח','Raw / median / range')}</th></tr></thead><tbody>{review.events.map(e=><tr key={e.t}><td>{e.rawEventTime.toFixed(2)}</td><td>{e.t.toFixed(2)}</td><td>{e.observedSpanSeconds?.toFixed(2)??'—'}</td><td>{Object.entries(e.angles??{}).map(([k,a])=>`${k==='knee'?t('ברך','Knee'):k==='hip'?t('ירך','Hip'):t('מרפק','Elbow')}: ${a.raw.toFixed(1)}° / ${a.median.toFixed(1)}° / ${a.range.toFixed(1)}°`).join(' · ')||'—'}</td></tr>)}</tbody></table></div><button className="button secondary" onClick={()=>{generation.current++;setReview(null);setError(false)}}>{t('נקה סקירה','Clear review')}</button></>}
 </section>;
}
