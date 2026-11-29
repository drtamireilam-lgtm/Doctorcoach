'use client';
import {useRef,useState} from 'react';
import {useLanguage} from './language-provider';
import {compareTechniqueSets,parseTechniqueSeries,summarizeTechniqueSeries,type TechniqueSeries} from '../research/powerlifting-judge/src/technique-intelligence.mjs';

type Slot={report:TechniqueSeries|null;error:boolean;weight:string;reps:string;rpe:string};
const blank=():Slot=>({report:null,error:false,weight:'',reps:'',rpe:''});
const number=(s:string)=>s.trim()===''?NaN:Number(s);
const context=(s:Slot)=>({weight:number(s.weight),reps:number(s.reps),rpe:number(s.rpe)});
const signed=(n:number,d=2)=>(n>0?'+':'')+n.toFixed(d);
export function TechniqueIntelligenceReview(){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const [slots,setSlots]=useState<[Slot,Slot]>([blank(),blank()]),[attested,setAttested]=useState(false);
 const epochs=useRef([0,0]);
 function update(i:number,patch:Partial<Slot>){setSlots(old=>old.map((v,j)=>j===i?{...v,...patch}:v) as [Slot,Slot]);}
 async function load(i:number,file:File){const epoch=++epochs.current[i];setAttested(false);update(i,blank());try{if(file.size>250_000)throw Error('File too large');const report=parseTechniqueSeries(JSON.parse(await file.text()));if(epochs.current[i]===epoch)update(i,{report});}catch{if(epochs.current[i]===epoch)update(i,{error:true});}}
 function clear(i:number){epochs.current[i]++;setAttested(false);update(i,blank());}
 const result=slots.every(s=>s.report)?compareTechniqueSets(slots[0].report,slots[1].report,context(slots[0]),context(slots[1]),attested):null;
 const reasons:Record<string,string>={'invalid-report':t('דוח לא תקין','Invalid report'),'setup-not-confirmed':t('יש לאשר תנאי צילום זהים','Confirm matching recording conditions'),'duplicate-report':t('נדרש דוח נוסף, לא אותו דוח','Use a different report'),'different-lift-or-side':t('תרגיל או צד שונים','Different lift or side'),'insufficient-contiguous-candidates':t('אין מספיק מועמדים רציפים או שיש מועמדים שלא נכללו','Insufficient contiguous candidates or excluded candidates'),'missing-context':t('יש להשלים משקל, חזרות ו-RPE','Enter weight, reps and RPE'),'repetition-count-mismatch':t('מספר החזרות המדווח שונה ממספר המועמדים','Reported reps differ from candidate count'),'different-load-or-reps':t('להשוואה זו נדרשים משקל ומספר חזרות זהים','This comparison requires matching load and reps')};
 return <section className="panel care-stack" data-technique-intelligence="local-only"><h2>Technique Intelligence 7.0 · {t('השוואת סטים','Set comparison')}</h2><p className="care-muted">{t('ייבאו דוח השוואה ממערכת ניתוח הטכניקה. הנתונים מתארים שינוי בתמונה, לא אבחון עייפות, איכות או מהירות פיזית. כל הקבצים והפרטים שהוזנו נשארים במסך בלבד.','Import a comparison report from technique analysis. Image-based changes are not fatigue, quality or physical velocity measurements. Reports and entered details remain in this view only.')}</p>
 {slots.map((s,i)=><section key={i} className="care-stack" data-series-slot={i}><h3>{t('סט','Set')} {i+1}</h3><label>{t('דוח JSON להשוואה','JSON comparison report')}<input type="file" accept=".json,application/json" style={{maxWidth:'100%'}} aria-label={t('דוח סט','Set report')+' '+(i+1)} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void load(i,f);}}/></label>
 {s.error&&<p role="alert">{t('דוח השוואה לא תקין.','Invalid comparison report.')}</p>}
 {s.report&&<><p>{s.report.lift==='squat'?t('סקוואט','Squat'):s.report.lift==='bench'?t('בנץ׳','Bench press'):t('דדליפט','Deadlift')} · {s.report.side==='left'?t('שמאל','Left'):t('ימין','Right')} · {s.report.groups.flat().length} {t('מועמדים','candidates')} · {s.report.excluded} {t('לא נכללו','excluded')}</p>
 <div className="smart-table-scroll"><table><thead><tr><th>{t('קבוצה / מועמד','Group / candidate')}</th><th>{t('משך עלייה נצפה (ש׳)','Observed ascent (s)')}</th><th>{t('טווח זווית (°)','Angular excursion (°)')}</th><th>{t('תזוזה יחסית (%)','Relative image travel (%)')}</th></tr></thead><tbody>{s.report.groups.flatMap((g,k)=>g.map((r,j)=><tr key={r.end}><td>{k+1} / {j+1}</td><td>{r.ascentSeconds.toFixed(2)}</td><td>{r.angleExcursion.toFixed(1)}</td><td>{(100*r.projectedTravel).toFixed(1)}</td></tr>))}</tbody></table></div>
 {summarizeTechniqueSeries(s.report).map((g,j)=><p key={j}>{t('קבוצה','Group')} {j+1}: {g.change?<>{t('זוג אחרון פחות ראשון','Last pair minus first pair')}: {signed(g.change.ascentSeconds.delta)} s · {signed(g.change.angleExcursion.delta,1)}° · {signed(100*g.change.projectedTravel.delta,1)}% · {t('רזולוציית זמן','Timing resolution')} {g.timingResolutionSeconds.toFixed(2)} s. {g.ascentChangeBeyondResolution?t('מעל רזולוציית הדגימה בלבד.','Beyond sampling resolution only.'):t('בתוך רזולוציית הדגימה.','Within sampling resolution.')}</>:t('נדרשים לפחות ארבעה מועמדים רציפים להשוואה לאורך הסט.','At least four contiguous candidates are required for the within-set comparison.')}</p>)}
 <div className="form-grid">{([['weight',t('משקל בפועל (ק״ג)','Actual weight (kg)'),0,1000,'any'],['reps',t('חזרות בפועל','Actual reps'),1,35,'1'],['rpe',t('RPE בפועל','Actual RPE'),1,10,'.5']] as const).map(([key,label,min,max,step])=><label key={key}>{label}<input data-series-context={key} type="number" min={min} max={max} step={step} value={s[key]} onChange={e=>update(i,{[key]:e.target.value})}/></label>)}</div>
 <button className="button secondary" onClick={()=>clear(i)}>{t('נקה סט','Clear set')} {i+1}</button></>}
 </section>)}
 {slots.every(s=>s.report)&&<><label><input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)}/>{t('אני מאשר ששני הדוחות הם סטים מלאים של אותו מתאמן, אותה זווית ומרחק מצלמה ואותם תנאי צילום.','I confirm both reports are full sets from the same trainee with matching camera angle, distance and recording conditions.')}</label>
 <div role="status" data-series-comparison>{result?.available?<p>{t('סט 2 פחות סט 1 (חציונים)','Set 2 minus set 1 (medians)')}: {signed(result.delta.ascentSeconds)} s · {signed(result.delta.angleExcursion,1)}° · {signed(100*result.delta.projectedTravel,1)}% · RPE {signed(result.reportedRpeChange,1)}. {t('רזולוציית זמן','Timing resolution')} {result.timingResolutionSeconds.toFixed(2)} s. {t('תיאור בלבד; אין שינוי עומס.','Descriptive only; no load change.')}</p>:<p>{reasons[result?.reason??'invalid-report']}</p>}</div></>}
 </section>;
}
