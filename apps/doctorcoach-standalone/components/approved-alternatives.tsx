'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {exercises} from '../lib/content';
import {swapCandidates} from '../lib/smart-exercise';
import {equipmentOptions} from '../lib/coach-exercise-picker';
import type {PlanItem} from '../lib/training';

export function ApprovedAlternatives({item,onChange}:{item:PlanItem;onChange:(ids:string[])=>void}) {
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,selected=item.approvedSubstitutions??[],[query,setQuery]=useState(''),[equipment,setEquipment]=useState('all'),[similar,setSimilar]=useState(false);
 const choices=swapCandidates(item,exercises,false,{query,equipment,match:similar?'similar':'all'}).filter(c=>!selected.includes(c.exercise.id));
 return <div className="care-form dc-swap-stack" data-no-translate>
  <strong>{t('חלופות מאושרות למתאמן · אופציונלי','Approved trainee alternatives · optional')}</strong>
  <p className="care-muted">{t('בחרו חלופות באותה יחידת מידה. בחירת המאמן אינה אישור רפואי; משקל, חימום וקצב לא מועברים.','Choose alternatives with the same unit. Approval is not medical clearance; load, warm-ups and tempo are not transferred.')}</p>
  {selected.map(id=>{const e=exercises.find(e=>e.id===id);return <div className="care-row" key={id}><span><bdi>{(en?e?.en:e?.name)??id}</bdi></span><button type="button" className="text-button" aria-label={t('הסרת חלופה','Remove alternative')+' '+(e?.name??id)} onClick={()=>onChange(selected.filter(v=>v!==id))}>{t('הסרה','Remove')}</button></div>;})}
  {selected.length<10&&<div className="care-stack"><label className="care-field">{t('חיפוש חלופה','Search alternative')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="care-field">{t('ציוד','Equipment')}<select value={equipment} onChange={e=>setEquipment(e.target.value)}>{equipmentOptions.map(o=><option key={o.value} value={o.value}>{en?({all:'All equipment',dumbbell:'Dumbbells',barbell:'Barbell',cable:'Cable',machine:'Machine',band:'Band',bodyweight:'Bodyweight',unknown:'Other'} as Record<string,string>)[o.value]:o.label}</option>)}</select></label><label className="care-check"><input type="checkbox" checked={similar} onChange={e=>setSimilar(e.target.checked)}/>{t('הצגת תרגילים דומים בלבד','Similar exercises only')}</label>
  <label className="care-field">{t('הוספת חלופה מאושרת','Add approved alternative')}<select style={{width:"100%",minWidth:0,maxWidth:"100%",boxSizing:"border-box"}} value="" onChange={e=>{const id=e.target.value;if(choices.some(c=>c.exercise.id===id))onChange([...selected,id]);}}><option value="">{t('בחרו תרגיל','Choose exercise')}</option>{choices.map(c=><option key={c.exercise.id} value={c.exercise.id}>{en?c.exercise.en:c.exercise.name}{c.sameFamily?' · '+t('משפחת תנועה','Movement family'):c.primaryOverlap.length?' · '+t('שרירים משותפים','Shared muscles'):''}</option>)}</select></label>{!choices.length&&<p className="care-muted">{t('אין תרגילים בסינון שנבחר.','No exercises match the filter.')}</p>}</div>}
  {!selected.length&&<p className="care-muted">{t('ללא חלופות — המתאמן מבצע את התרגיל שהוקצה בלבד.','No alternatives — the trainee follows the assigned exercise only.')}</p>}
 </div>;
}
