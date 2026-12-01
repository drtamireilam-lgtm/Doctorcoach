'use client';
import {Localize,useLanguage} from "../components/language-provider";
import {useEffect,useRef,useState} from 'react';
import {navigationTourSteps,illustratedTourSteps,type IllustratedTourStep,type TourPreference} from '../lib/navigation-tour';

type Props={simpleTrainee:boolean;activeWorkout:boolean;preference?:TourPreference;go:(section:string)=>boolean;done:(completed:boolean)=>void};
export function NavigationTour(props:Props){
 // Choose the guide once per launch; a viewport change must not jump steps.
 const [simpleMobile,setSimpleMobile]=useState<boolean|null>(null);
 useEffect(()=>{setSimpleMobile(props.simpleTrainee&&window.matchMedia('(max-width:760px)').matches);},[]);
 return simpleMobile===null?null:<Localize>{<Tour {...props} simpleMobile={simpleMobile}/>}</Localize>;
}
function Tour({simpleMobile,activeWorkout,preference,go,done}:Props&{simpleMobile:boolean}){
 const [steps]=useState(()=>{const custom=illustratedTourSteps(preference??'general');return custom.length?custom:navigationTourSteps(simpleMobile,activeWorkout);});
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const [index,setIndex]=useState(0);
 const heading=useRef<HTMLHeadingElement>(null);
 const callbacks=useRef({go,done});callbacks.current={go,done};
 const step=steps[index];
 const visual='cover' in step?step as IllustratedTourStep:null;
 useEffect(()=>{
  if(!callbacks.current.go(step.section)){callbacks.current.done(false);return;}
  heading.current?.focus({preventScroll:true});
  let target:Element|null=null;
  const timer=window.setTimeout(()=>{
   if(!step.target)return;
   target=document.querySelector(`[data-tour="${step.target}"]`);
   target?.classList.add('tour-highlight');
   if(!simpleMobile)target?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  },250);
  return()=>{window.clearTimeout(timer);target?.classList.remove('tour-highlight');};
 },[step,simpleMobile]);
 useEffect(()=>{const close=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();callbacks.current.done(false);}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[]);
 return <Localize>{<aside className="navigation-tour" dir="rtl" aria-labelledby="navigation-tour-title">
  <span className="eyebrow">{visual?t('הסיור האישי שלך','Your personal tour'):'סיור באפליקציה'} · {index+1}/{steps.length}</span>
  {visual&&<img className="personal-tour-cover" src={`/doctorcoach-clear/${visual.cover}-cover.webp`} alt="" width={480} height={160}/>}
  <progress className="personal-tour-progress" max={steps.length} value={index+1} aria-label={t('התקדמות בסיור','Tour progress')}/>
  <h2 id="navigation-tour-title" ref={heading} tabIndex={-1}>{visual&&en?visual.titleEn:step.title}</h2><p>{visual&&en?visual.textEn:step.text}</p>
  <div className="care-actions"><button className="button primary" onClick={()=>index===steps.length-1?done(true):setIndex(i=>i+1)}>{index===steps.length-1?t('סיום הסיור','Finish tour'):t('הבא','Next')}</button>{index>0&&<button className="text-button" onClick={()=>setIndex(i=>i-1)}>{t('הקודם','Back')}</button>}<button className="text-button" onClick={()=>done(false)}>{t('סגירת הסיור','Close tour')}</button></div>
 </aside>}</Localize>;
}
