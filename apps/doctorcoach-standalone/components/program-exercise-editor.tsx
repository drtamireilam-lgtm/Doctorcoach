'use client';
import {planItemKey} from '../lib/workout-days';
import type {ReactNode} from 'react';
import {ChevronDown} from 'lucide-react';
import type {PlanItem} from '../lib/training';
import {setDoseLabel,setEffortLabel,unitLabels} from '../lib/training';
import {Localize,useLanguage} from './language-provider';
import {programLoadLabel} from '../lib/program-dose-display';

export function ProgramExerciseEditor({item,title,children}:{item:PlanItem;title:string;children:ReactNode}){
 const english=useLanguage().language==='en';
 return <Localize><details className="program-exercise-editor" data-editor-occurrence={planItemKey(item)} tabIndex={-1} onInvalidCapture={event=>{event.currentTarget.open=true;}}>
  <summary><span className="program-exercise-heading"><strong>{title}</strong><span>{setDoseLabel(item,true)} {unitLabels[item.unit]} · {setEffortLabel(item)??'לא הוגדר'} · <bdi dir="ltr" data-no-translate>{programLoadLabel(item,english)}</bdi></span></span><ChevronDown size={20} aria-hidden="true"/></summary>
  <div className="program-exercise-fields">{children}</div>
 </details></Localize>;
}
