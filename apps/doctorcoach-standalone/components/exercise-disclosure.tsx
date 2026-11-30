'use client';
import {useEffect,useId,useState,type ReactNode} from 'react';
import {ChevronDown} from 'lucide-react';
export function ExerciseDisclosure({title,number,children,className='',anchorId,summary,initialOpen=false,currentWorkoutTarget=false}:{title:string;number?:number;children:ReactNode;className?:string;anchorId?:string;summary?:ReactNode;initialOpen?:boolean;currentWorkoutTarget?:boolean}){
 const [open,setOpen]=useState(initialOpen),id=useId();
 useEffect(()=>{if(currentWorkoutTarget)setOpen(true);},[currentWorkoutTarget]);
 return <section id={anchorId} tabIndex={anchorId?-1:undefined} aria-label={anchorId?title:undefined} data-workout-current={currentWorkoutTarget?'true':undefined} className={`exercise-disclosure ${className}`}><h3 className="exercise-disclosure-heading"><button type="button" className="exercise-disclosure-toggle" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}>{number!=null&&<span className="row-number" aria-hidden="true">{String(number).padStart(2,'0')}</span>}<span>{title}</span><ChevronDown size={20} className={open?'expanded':''} aria-hidden="true"/></button></h3>{summary}<div id={id} className="exercise-disclosure-body" hidden={!open}>{children}</div></section>;
}
