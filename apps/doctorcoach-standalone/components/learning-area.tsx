'use client';
import type {PlanItem} from '../lib/training';
import {Localize,useLanguage} from "../components/language-provider";
import {useEffect,useState} from 'react';
import {anatomy3dLabEnabled} from '../lib/anatomy-lab';
import {AnatomyPainWorkspace} from './anatomy-pain-workspace';
import {NeuralAtlas} from './neural-atlas';
import {NeuroTabs,NeuroLearning} from './neuro-learning';
import {readNeuralHash,nerveAtlasHref} from '../lib/neural-atlas';
import {SportsInjuryAtlas} from './sports-injury-atlas';
import {AnatomyWorkspace} from './anatomy-workspace';
import {LearningWorkspace} from './learning-workspace';
import {learningTopic,learningArticleHref,learningSection} from '../lib/learning-navigation';
import {ClinicalLearning} from './clinical-learning';
import type {LearningTopic} from '../lib/learning-navigation';
export function LearningArea({onExercise,ownerId,auth,planItems=[],trainingBlocked=true}:{planItems?:readonly PlanItem[];trainingBlocked?:boolean;onExercise:(id:string)=>void;ownerId?:string;auth?:string}){
 const [pain,setPain]=useState(false),[injuries,setInjuries]=useState(false);
 const [neural,setNeural]=useState(()=>readNeuralHash(''));
 const [topic,setTopic]=useState<LearningTopic|null>(null);
 const [section,setSection]=useState<ReturnType<typeof learningSection>|null>(null);
 const {language}=useLanguage(),en=language==='en';
 useEffect(()=>{const sync=()=>{const q=new URLSearchParams(window.location.hash.split('?')[1]??'');setPain(q.get('pain')==='1');setInjuries(q.get('injuries')==='1');setNeural(readNeuralHash(window.location.hash));setTopic(learningTopic(window.location.hash));setSection(learningSection(window.location.hash));};sync();window.addEventListener('hashchange',sync);window.addEventListener('popstate',sync);return()=>{window.removeEventListener('hashchange',sync);window.removeEventListener('popstate',sync);};},[]);
 return <div className="care-stack clinical-learning-area">{anatomy3dLabEnabled&&auth==='ready'&&<section className="panel"><h2>{en?'Powerlifting Judge · LAB':'ניתוח תנועה ושיפוט · LAB'}</h2><p>{en?'Experimental video review, pose analysis and VBT. Processing stays on your device; no automatic judging or workout changes.':'ניתוח סרטון, זוויות מפרקים ומהירות מוט במצב ניסיוני. העיבוד נשאר במכשיר; אין שיפוט או שינוי אימון אוטומטי.'}</p><a className="button secondary" href="/lab-motion/index.html" target="_blank" rel="noopener noreferrer">{en?'Open Motion 4.0 & Technique 5.0':'פתיחת מעקב תנועה 4.0 וטכניקה 5.0'}</a></section>}<nav className="panel learning-view-nav clinical-sections" aria-label={en?'Learning sections':'מדורי הלמידה'}>{([['anatomy',en?'Anatomy':'אנטומיה'],['physiology',en?'Physiology':'פיזיולוגיה'],['supplements',en?'Supplements':'תוספים']] as const).map(([id,label])=><a key={id} href={id==='anatomy'?'#learn':'#learn?section='+id} aria-current={section===id?'page':undefined}>{label}</a>)}</nav>{section===null?<p role="status">{en?'Loading learning area…':'טוענים את אזור הלמידה…'}</p>:section==='anatomy'?<Localize><div className="care-stack"><nav className="learning-view-nav" aria-label="ניווט באנטומיה ולמידה">{anatomy3dLabEnabled&&<a href="#learn?pain=1">{en?'Personal pain map':'מפת כאב אישית'}</a>}<a href="#learn" aria-current={!topic&&!neural.open&&!pain&&!injuries?'page':undefined}>מפת הגוף והשרירים</a>{anatomy3dLabEnabled&&<a href="#learn?injuries=1" data-injury-atlas-entry aria-current={injuries?'page':undefined}>{en?'Sports injury atlas':'אטלס פציעות ספורט'}</a>}<a data-neural-entry href={nerveAtlasHref()} aria-current={neural.open?'page':undefined}>{en?'Nerve & plexus atlas':'אטלס עצבים ומקלעות'}</a><a href={learningArticleHref(topic&&topic!=='doctorcoach'?topic:'rpe')} aria-current={topic&&topic!=='doctorcoach'?'page':undefined}>מדריכים ומאמץ</a><a href="#learn?article=doctorcoach" aria-current={topic==='doctorcoach'?'page':undefined}>איך DoctorCoach עובד</a></nav>{pain&&anatomy3dLabEnabled?<AnatomyPainWorkspace key={ownerId??auth} expectedOwner={ownerId} auth={auth} items={planItems} trainingBlocked={trainingBlocked}/>:injuries&&anatomy3dLabEnabled?<SportsInjuryAtlas language={language}/>:neural.open?<><NeuroTabs tab={neural.module??'atlas'}/>{neural.module?<NeuroLearning key={neural.module+':'+(neural.initialMovement??'')} tab={neural.module} initialMovement={neural.initialMovement}/>:<NeuralAtlas key={neural.region} selection={neural}/>}</>:topic?<LearningWorkspace topic={topic}/>:<AnatomyWorkspace onExercise={onExercise}/>}</div></Localize>:<ClinicalLearning section={section} topic={topic}/>}</div>;
}
