'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {compareCycleItems} from '../lib/program-cycles';
import type {PlanItem} from '../lib/training';
import {exercises} from '../lib/content';
import {planItemKey} from '../lib/workout-days';
const names=new Map(exercises.map(e=>[e.id,e]));
export function ProgramPrescriptionComparison({sources,title}:{sources:{id:string;title:string;items:PlanItem[]}[];title:string}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const [first,setFirst]=useState(''),[second,setSecond]=useState('');
 if(sources.length<2)return null;
 const a=sources.find(s=>s.id===first)??sources[0],b=sources.find(s=>s.id===second&&s.id!==a.id)??sources.find(s=>s.id!==a.id)!;
 const result=compareCycleItems(a.items,b.items);
 const name=(i:PlanItem)=>i.customExercise?(en?i.customExercise.en:i.customExercise.name):(en?names.get(i.exerciseId)?.en:names.get(i.exerciseId)?.name)??i.exerciseId;
 const dose=(i:PlanItem)=>i.cardio?t('אירובי','Cardio'):`${i.sets} × ${i.reps}${i.repsMax!=null?'–'+i.repsMax:''} · ${i.unit}${i.targetRpe!=null?' · RPE '+i.targetRpe:''}${i.weightUnspecified?'':' · '+i.weight+' kg'}${i.restSeconds!=null?' · '+i.restSeconds+' s':''}`;
 return <details className="dc-prescription-compare" data-program-compare data-no-translate><summary>{title}</summary><div className="dc-cycle-fields"><label className="care-field">{t('גרסת בסיס','Base version')}<select value={a.id} onChange={e=>setFirst(e.target.value)}>{sources.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label><label className="care-field">{t('להשוואה','Compare to')}<select value={b.id} onChange={e=>setSecond(e.target.value)}>{sources.filter(s=>s.id!==a.id).map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label></div><div className="dc-cycle-compare-counts"><span>{t('נוספו','Added')}: {result.added.length}</span><span>{t('הוסרו','Removed')}: {result.removed.length}</span><span>{t('שונו','Changed')}: {result.changed.length}</span><span>{t('ללא שינוי','Unchanged')}: {result.unchanged}</span></div><small>{t('השוואה לפי מזהי הופעות של תרגילים; עותק חדש עשוי להופיע כתוספת או הסרה.','Compared by exercise occurrence identity; new copies may appear as added or removed.')}</small><div className="dc-cycle-compare-list">{result.changed.map(({before,after})=><div key={planItemKey(after)}><strong><bdi>{name(after)}</bdi> · {t('יום','Day')} {after.dayId??'1'}</strong><small>{dose(before)} → {dose(after)}</small>{dose(before)===dose(after)&&<small>{t('פרטי מרשם נוספים השתנו','Other prescription details changed')}</small>}</div>)}{result.added.map(i=><div key={'add:'+planItemKey(i)}><strong>+ <bdi>{name(i)}</bdi></strong><small>{dose(i)}</small></div>)}{result.removed.map(i=><div key={'remove:'+planItemKey(i)}><strong>− <bdi>{name(i)}</bdi></strong><small>{dose(i)}</small></div>)}</div></details>;
}
