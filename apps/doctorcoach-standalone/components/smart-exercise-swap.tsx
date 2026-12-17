'use client';
import {useState} from 'react';
import {ExerciseEditReview} from './session-flexibility';
import {Search,Repeat2,Check,ChevronDown} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCustomExercises} from '../hooks/use-custom-exercises';
import {useCareResource} from '../hooks/use-care';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from './ui/dialog';
import {ExerciseMuscleSummary} from './exercise-muscle-summary';
import {WorkoutDemo} from './workout-demo';
import {swapCandidates,swapBlockedByResults,swapReasons,type SwapReason,type SwapFilter} from '../lib/smart-exercise';
import type {SwapAvailability} from '../lib/swap-restriction';
import {setEffortLabel,repetitionLabel,type SessionExercise} from '../lib/training';
import type {TrainingController} from '../hooks/use-training';
import {equipmentOptions} from '../lib/coach-exercise-picker';
const equipmentEnglish:Record<string,string>={all:'All equipment',dumbbell:'Dumbbells',barbell:'Barbell',cable:'Cable',machine:'Machine',band:'Band',bodyweight:'Bodyweight',unknown:'Other / unspecified'};
const reasonLabels:Record<SwapReason,[string,string]>={'equipment-busy':['המכשיר תפוס','Equipment occupied'],'equipment-unavailable':['אין ציוד זמין','Equipment unavailable'],preference:['העדפת תרגיל','Exercise preference'],other:['סיבה אחרת','Other']};
const unavailableCopy:Record<NonNullable<SwapAvailability['reason']>,[string,string]>={'medical-limits':['יש הנחיות רפואיות בתיק. יש לבדוק עם הרופא לפני בחירת חלופה.','Your file contains medical activity restrictions. Review them with your clinician before replacing an exercise.'],recorded:['כבר תועד סט או חימום. כדי לשמור על ההיסטוריה, החלפה אינה זמינה.','A working or warm-up set was recorded. Replacement is unavailable to preserve history.'],pain:['תועד כאב בתרגיל. יש לשמור את הדיווח ולבדוק עם הצוות לפני שינוי.','Pain was recorded. Preserve the report and review with your care team before changing exercises.'],cardio:['לא ניתן להחליף פעילות אירובית בתרגיל כוח.','Cardio cannot be replaced with a resistance exercise.'],permission:['הרשאות האימון או מצב המוכנות השתנו.','Workout access or readiness changed.']};
export function SmartExerciseSwap({item,controller,hasDraft=false}:{item:SessionExercise;controller:TrainingController;hasDraft?:boolean}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[open,setOpen]=useState(false),session=controller.feed.active;
 const coached=session?.planMode==='coached',blocked=swapBlockedByResults(item);
 const unavailable=controller.busy||hasDraft||!!blocked||!session||coached&&!item.approvedSubstitutions?.length;
 return <>{item.swappedFrom&&<small className="care-muted" data-no-translate>{t("החליף את: ","Replaced: ")}<bdi>{en?(item.prescription?.customExercise?.en??item.swappedFrom):item.swappedFrom}</bdi></small>}<button type="button" className="text-button" disabled={unavailable} onClick={()=>setOpen(true)}><Repeat2 size={16}/>{t('החלפת תרגיל','Replace exercise')}</button>{hasDraft&&<small className="care-muted">{t('שמרו ערכי סטים ודיווחי כאב שערכתם לפני החלפה.','Save edited sets and pain reports before replacing an exercise.')}</small>}{blocked==='pain'&&<small className="care-muted">{unavailableCopy.pain[en?1:0]}</small>}
 <Dialog open={open} onOpenChange={setOpen}><DialogContent className="dc-dialog dc-swap-dialog" dir={en?'ltr':'rtl'} data-no-translate><DialogTitle>{t('חלופה ל־','Replace ')}<bdi>{item.name}</bdi></DialogTitle><DialogDescription>{coached?t('רק חלופות שאושרו בתוכנית.','Only alternatives approved in the program.'):t('החיפוש מציג תרגילים דומים לפי מידע מהספרייה.','Browse similar exercises using catalog information.')} {t('השינוי לאימון הנוכחי בלבד.','This changes the current workout only.')}</DialogDescription>{open&&session&&<SwapChoice key={session.id+':'+item.exerciseId+':'+(item.occurrenceId??'')} item={item} controller={controller} blocked={unavailable} onClose={()=>setOpen(false)}/>}</DialogContent></Dialog></>;
}
function SwapChoice({item,controller,blocked,onClose}:{item:SessionExercise;controller:TrainingController;blocked:boolean;onClose:()=>void}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,active=controller.feed.active!,coached=active.planMode==='coached';
 const catalog=useCustomExercises(),[query,setQuery]=useState(''),[equipment,setEquipment]=useState('all'),[match,setMatch]=useState<NonNullable<SwapFilter['match']>>(coached?'all':'similar'),[selected,setSelected]=useState(''),[reason,setReason]=useState<SwapReason|''>(''),[more,setMore]=useState(false);
 const q=new URLSearchParams({session:active.id,exercise:item.exerciseId,version:String(active.version),...(item.occurrenceId?{occurrence:item.occurrenceId}:{})}),resource=useCareResource<SwapAvailability>('/api/training/alternatives?'+q.toString()),a=resource.data;
 const available=!resource.error&&!resource.loading&&!!a&&a.ownerId===controller.feed.ownerId&&a.sessionId===active.id&&a.version===active.version&&a.allowed;
 if(resource.loading)return <p role="status">{t('בודקים הרשאות והנחיות…','Checking access and restrictions…')}</p>;
 if(!available)return <div role="alert"><p>{a?.reason?unavailableCopy[a.reason][en?1:0]:t('לא ניתן לאמת את אפשרות ההחלפה.','Replacement permission could not be verified.')}</p><button type="button" className="text-button" onClick={()=>void resource.reload()}>{t('בדיקה מחדש','Check again')}</button></div>;
 const exercises=[...catalog.exercises,...(item.prescription?.customExercise?[item.prescription.customExercise]:[])],choices=swapCandidates(item,exercises,coached,{query,equipment,match}),candidate=choices.find(c=>c.exercise.id===selected);
 const reset=()=>{setSelected('');setMore(false);};
 return <div className="dc-swap-stack">
  <label className="care-field">{t('למה מחליפים? (רשות)','Why replace? (optional)')}<select value={reason} onChange={e=>setReason(e.target.value as SwapReason|'')}><option value="">{t('בחרו סיבה','Select a reason')}</option>{swapReasons.map(r=><option key={r} value={r}>{reasonLabels[r][en?1:0]}</option>)}</select></label>
  <div className="search-box"><Search size={17}/><input type="search" value={query} placeholder={t('חיפוש לפי שם','Search by name')} aria-label={t('חיפוש לפי שם','Search by name')} onChange={e=>{setQuery(e.target.value);reset();}}/></div>
  <label className="care-field">{t('ציוד זמין','Available equipment')}<select value={equipment} onChange={e=>{setEquipment(e.target.value);reset();}}>{equipmentOptions.map(o=><option key={o.value} value={o.value}>{en?equipmentEnglish[o.value]:o.label}</option>)}</select></label>
  <div className="dc-swap-filters" role="group" aria-label={t('סוג התאמה','Match type')}>{(['similar','family','muscles','group','all'] as const).map(v=><button type="button" className="button secondary" key={v} aria-pressed={match===v} onClick={()=>{setMatch(v);reset();}}>{({similar:t('דומים','Similar'),family:t('דפוס תנועה','Movement family'),muscles:t('שרירים עיקריים','Primary muscles'),group:t('אזור גוף','Body region'),all:t('כל התואמים','All compatible')})[v]}</button>)}</div>
  <p className="care-muted">{t('ההתאמה היא לפי תרגילים בעלי אותה יחידת מידה. דמיון אנטומי אינו אישור רפואי או הבטחה לאותו עומס.','Matches have the same unit. Anatomical similarity is not medical clearance or equivalent load.')}</p>
  {choices.length?<div className="dc-swap-candidates">{(more?choices:choices.slice(0,6)).map(c=><button type="button" key={c.exercise.id} aria-pressed={candidate?.exercise.id===c.exercise.id} className="dc-swap-card" data-swap-candidate={c.exercise.id} onClick={()=>setSelected(c.exercise.id)}><span><strong><bdi>{en?c.exercise.en:c.exercise.name}</bdi></strong><small>{[c.sameFamily?t('משפחת תנועה משותפת','Shared movement family'):'',c.primaryOverlap.length?t('שרירים עיקריים משותפים','Shared primary muscles'):'',c.sameGroup?t('אזור גוף משותף','Shared body region'):''].filter(Boolean).join(' · ')||t('התאמה ביחידת המידה בלבד','Same unit only')}</small><small>{c.equipment.map(e=>en?equipmentEnglish[e]:equipmentOptions.find(o=>o.value===e)?.label).join(' · ')}</small></span>{c.approved&&<span className="care-pill">{t('מאושר בתוכנית','Plan approved')}</span>}{candidate?.exercise.id===c.exercise.id&&<Check size={18}/>}</button>)}</div>:<p role="status">{t('לא נמצאו חלופות בסינון הזה.','No alternatives in this filter.')}</p>}
  {choices.length>6&&<button type="button" className="button secondary" onClick={()=>setMore(v=>!v)}>{more?t('פחות תרגילים','Fewer exercises'):t('חלופות נוספות','More alternatives')} <ChevronDown size={16}/></button>}
  {candidate&&<section className="dc-swap-preview" data-swap-preview><h3><bdi>{en?candidate.exercise.en:candidate.exercise.name}</bdi></h3><WorkoutDemo exerciseId={candidate.exercise.id} readOnly/><ExerciseMuscleSummary exerciseId={candidate.exercise.id} language={en?'en':'he'}/>
   <p><strong>{t('המינון שנשמר','Retained prescription')}</strong> · {item.sets} {t('סטים','sets')} · <bdi dir="ltr">{repetitionLabel(item)}</bdi> {item.unit==='reps'?t('חזרות','reps'):item.unit==='seconds'?t('שניות','seconds'):t('דקות','minutes')} · {t('יעד מאמץ','Target effort')} <bdi dir="ltr">{setEffortLabel(item,'value')??'—'}</bdi></p>
   {item.setReps&&<p>{t('יעדי החזרות לכל סט נשמרים.','Per-set repetition targets are retained.')}</p>}
   <p>{t('המשקל, החימום, הקצב וההערות הספציפיות לתרגיל מתאפסים. בחרו משקל חדש המתאים לתרגיל; אין העברת משקל אוטומטית.','Load, warm-ups, tempo and exercise-specific notes are cleared. Choose a new load for the exercise; no automatic weight transfer.')}</p>
  </section>}
  <ExerciseEditReview item={item} controller={controller} onClose={onClose}/>
  <button type="button" className="button primary" disabled={blocked||!available||!candidate||controller.busy} onClick={async()=>{if(blocked||!available||!candidate||controller.busy)return;if(await controller.patch({action:'swap',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,replacementId:candidate.exercise.id,...(reason?{reason}:{}),confirmed:true}))onClose();}}>{t('אישור החלפה לאימון הזה','Confirm replacement for this workout')}</button>
 </div>;
}
