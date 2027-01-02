'use client';
import {normalizeSetDecimal,parseSetAmount} from '../lib/set-decimal';
import {StartButton} from './start-workout-button';
export {StartButton} from './start-workout-button';
import {WorkoutSyncStatus} from './workout-sync-status';
import {localWorkoutView,localQueueMatch,queuedLoadStep} from '../lib/workout-sync';
import {SmartExerciseSwap} from './smart-exercise-swap';
import {TrainingCalendar} from './training-calendar';
import {anatomy3dLabEnabled} from '../lib/anatomy-lab';
import {SetLiftReview} from './set-lift-review';
import {SetValueSlider} from './set-value-slider';
import {SetVoiceInput} from './set-voice-input';
import type {SetVoiceValues} from '../lib/set-dictation';
import {WorkoutSetReadback} from './workout-set-readback';
import {WorkoutMuscleMap} from './workout-muscle-map';
import {WorkoutPainReport} from './workout-pain-report';
import {painContextForSession} from '../lib/anatomy-pain-context';
import {ExerciseAnatomyLinks} from './exercise-anatomy-links';
import {RestPrescription} from './rest-prescription';
import {SessionFlexibility,SessionPrescription} from './session-flexibility';
import {affectsNextLoadPreview,draftRecovery,draftWeightChanged,needsLoadInputReview,recoveredSetFields,type IncompleteEffort,type SetDraftReview} from '../lib/workout-drafts';
import {setAutosaveAction} from '../lib/set-autosave';
import {RetrospectiveWorkout} from './retrospective-workout';
import {recordedWorkoutDuration} from '../lib/retrospective-display';
import {RestTimer} from './rest-timer';
import {FirstWorkoutGuide} from './first-workout-guide';
import {workoutGuideState,type WorkoutGuideTarget} from '../lib/first-workout-guide';
import type {NextWorkoutContext} from '../lib/post-workout-coach';
import {WorkoutPrescription} from './workout-prescription';
import {NextSetCalculation} from './next-set-calculation';
import {PendingSetLoad} from './pending-set-load';
import {TrainingDeload} from './training-deload';
import {trainingDeloadSignal} from '../lib/training-deload';
import {SessionOpeningLoad} from './session-opening-load';
import {sessionOpeningLoad} from '../lib/session-opening-load';
import {previousSetLookup} from '../lib/workout-experience';
import {CardioPlanComposer,CardioPrescriptionSummary} from './cardio-editor';
import {CardioWorkoutPlayer,CardioResultSummary} from './cardio-player';
import {ActivityDashboard} from './activity-dashboard';
import {cardioPlanLabel,cardioProgressLabel,workoutProgress} from '../lib/workout-progress';
import {LoadUnitPicker,useLoadUnit} from './load-unit-picker';
import {type LoadUnit,hasAmbiguousLoadComma,loadCommaHint,fromKg,toKg,hasTotalLoad,hasExternalResistance} from '../lib/load-units';
import {NextWorkoutSet,ExerciseJumpLinks} from './workout-navigation';
import {workoutExerciseAnchor,workoutSetAnchor,workoutToolAnchor,revealWorkoutTarget} from '../lib/workout-navigation';
import {type FinishDraft,UnsentSummary,FinishReview,FinishWorkoutDialog as ControlledFinishDialog,SavedWorkout} from './workout-finish';
import {ProgramSplitPicker} from './program-split-picker';
import {ProgramDayOverview} from './program-day-overview';
import {PersonalBuildAccess} from './personal-build-access';
import {ExerciseDisclosure} from './exercise-disclosure';
import {WorkoutModePreference} from './workout-mode-preference';
import {nextAssignedWorkout,startWorkoutChoice} from '../lib/workout-choice';
import {useCustomExercises} from '../hooks/use-custom-exercises';
import {planExerciseName} from '../lib/custom-exercise-types';
import {CustomExerciseInstructions} from './custom-exercise-instructions';
import {RepetitionRange} from './repetition-range';
import {setDoseLabel,effortSuffix} from '../lib/training';
import {TempoEditor,TempoDetails} from './exercise-tempo';
import {Localize,useLanguage} from "../components/language-provider";
import {displayLocale} from "../lib/localization";
import {assignedDays,workoutDayId,workoutDayLabel,planItemKey} from '../lib/workout-days';
import {WorkoutContext,WorkoutFollowupForm} from './workout-context';
import {PreWorkoutReadiness} from './pre-workout-readiness';
import {ProgramDecimalField} from './program-decimal-field';
import {SetTargetEditor} from './set-target-editor';
import {EffortInput,EffortScaleSelect} from './effort-input';
import {canonicalEffort,effortName,effortValue,effortTarget,isRecordedRpe,type EffortScale} from '../lib/effort';
import {setEstimated1RM,hasReportedPain,nextSetLoad,previewNextSetLoad,loadSteps,automaticSetDraft,effortReportConflict,mergeSetDraft,reconcileManualLoad,pendingSetLoadStatus} from '../lib/set-load';

import {WarmupSets} from './warmup-sets';
import {WarmupSetEditor} from './warmup-set-editor';
import {WorkoutSections} from './workout-sections';
import {workoutSection,workoutSections,type WorkoutSection} from '../lib/workout-sections';
import {VideoWorkspace} from './video-workspace';
import {WorkoutDemo} from './workout-demo';
import {CareSelect} from './care-ui';
import {workoutStartReady} from '../lib/workout-start-state';
import {requestId as createRequestId} from '../lib/request-id';
import { type FocusEvent, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Activity, ArrowLeft, Check, CircleCheck, Clock3, Dumbbell, HeartPulse, LoaderCircle, Mic, Pencil, Play, Plus, Printer, RotateCcw, Trash2, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from './ui/alert-dialog';
import { Checkbox } from './ui/checkbox';
import { Slider } from './ui/slider';
import { Progress } from './ui/progress';
import { exercises, templates } from '../lib/content';
import { formatDate, unitLabels, unitMax, nextLoad, targetRpeForSet, trendSourceForCorrection } from '../lib/training';
import type { PlanItem, SessionExercise, SetResult, TrainingSession, Unit } from '../lib/training';
import type { TrainingController } from '../hooks/use-training';

export type WorkspaceProps = { controller: TrainingController; go: (section: 'care'|'membership'|'home'|'library'|'injuries'|'plan'|'workout'|'history'|'consult'|'pro'|'readiness'|'messages') => void };
const byId = new Map(exercises.map(e=>[e.id,e]));
const number = (value: number) => new Intl.NumberFormat(displayLocale(), { maximumFractionDigits: 4 }).format(value);
const prescription = (item: PlanItem) => item.cardio ? `${item.cardio.targets.durationSeconds??'—'} שניות · ${item.cardio.targets.distanceMeters??'—'} מטרים` : `${setDoseLabel(item)} ${unitLabels[item.unit]}${item.weightUnspecified?' · לא הוגדר משקל':item.weight ? ` · ${number(fromKg(item.weight,item.load?.sourceUnit??'kg'))} ${item.load?.sourceUnit??'kg'}${item.load?.basis==='per-side'?' לכל צד':''}` : ''}${effortSuffix(item)}`;

function Score({ value, onChange, label, disabled }: { disabled:boolean; value:number; onChange:(n:number)=>void; label:string }) {
  const labelId = useId();
  return <Localize>{<div className="score-input"><div><label id={labelId}>{label}</label><b dir="ltr" style={{unicodeBidi:"isolate"}}>{value} / 10</b></div><Slider disabled={disabled} aria-labelledby={labelId} className="dc-slider" dir="rtl" value={[value]} min={0} max={10} step={1} onValueChange={v=>onChange(v[0])}/><div className="score-scale"><span>0 · ללא כאב</span><span>10 · כאב מרבי</span></div></div>}</Localize>;
}
export function StartDialog({controller,onClose,go,initialDay}:WorkspaceProps&{onClose:()=>void;initialDay?:string}) {
  const [before,setBefore] = useState(0);
  const [readinessBlocked,setReadinessBlocked]=useState(false);
  const [readinessPending,setReadinessPending]=useState(false);const [painPending,setPainPending]=useState(false);
 const discardPain=()=>!painPending||window.confirm(document.documentElement.lang==='en'?'This pain report is not confirmed saved. Continue and close the report draft?':'יש דיווח כאב שטרם נשמר. להמשיך ולסגור את טיוטת הדיווח?');
  const [attempted,setAttempted]=useState(false);
  const startReady=workoutStartReady(controller.auth,controller.access?.canStart,controller.plan.length);
  const days=assignedDays(controller.plan);
  const [dayId,setDayId]=useState(initialDay&&days.includes(initialDay)?initialDay:'');
  const {language}=useLanguage();
  const fixed=controller.access?.mode==='coached'&&controller.workoutPreference.mode==='fixed';
  const fixedDay=fixed?nextAssignedWorkout(controller.plan,controller.feed.history,controller.access?.programId??null):undefined;
  const uncertain=fixed&&days.length>1&&!fixedDay;
  const currentDay=controller.access?.mode==='self'?(dayId&&days.includes(dayId)?dayId:days.length===1?days[0]:undefined):startWorkoutChoice(controller.workoutPreference.mode,days,fixedDay,dayId)||(days.length===1?days[0]:undefined);
  const selected=controller.plan.filter(i=>workoutDayId(i)===currentDay);
  const cardioPlan=cardioPlanLabel(selected,language);
  const [requestId] = useState(()=>createRequestId());
  async function start() { if(readinessBlocked||!startReady||!selected.length||controller.busy||readinessPending||!discardPain())return;setAttempted(true); const session = await controller.start(requestId,before,currentDay); if(session){onClose();go(session.status==='active'?'workout':'history')} }
  return <Localize>{<Dialog open onOpenChange={open=>{if(!open&&!controller.busy&&!readinessPending&&discardPain())onClose()}}><DialogContent className="dc-dialog" style={{maxHeight:'calc(100dvh - 32px)',overflowY:'auto'}} dir="rtl" showCloseButton={false} onEscapeKeyDown={e=>{if(controller.busy||readinessPending)e.preventDefault()}} onInteractOutside={e=>{if(controller.busy||readinessPending)e.preventDefault()}}><DialogClose disabled={controller.busy||readinessPending} className="install-close" aria-label="סגירה"><X size={20}/></DialogClose><div className="dialog-icon"><Dumbbell size={26}/></div><DialogTitle>מתחילים אימון</DialogTitle><DialogDescription>
    {uncertain?(language==='en'
      ?'The order of your recent workouts is unclear. Choose a workout for today. Your fixed order setting will stay the same. '
      :'סדר האימונים האחרונים לא ברור. בחרו אימון להיום. ההגדרה של סדר קבוע תישמר. '):null}
    {cardioPlan?<span data-no-translate data-cardio-plan>{cardioPlan}</span>:(!uncertain||selected.length>0)&&<>{selected.length} תרגילים ו־{selected.reduce((sum,item)=>sum+item.sets,0)} סטים בתוכנית. במהלך האימון אפשר לתעד את מה שבוצע בפועל.</>}
  </DialogDescription>{controller.access?.mode==='self'&&days.length>1&&<CareSelect label="בחירת אימון מהתוכנית" value={currentDay??'choose'} onChange={setDayId} disabled={controller.busy} options={[{value:'choose',label:'בחרו אימון לפני ההתחלה'},...days.map(id=>({value:id,label:controller.split?.days.find(d=>d.id===id)?.label??workoutDayLabel(id)}))]}/>} {controller.access?.mode==='coached'&&days.length>1&&<><WorkoutModePreference controller={controller}/>{!fixedDay?<CareSelect label="בחירת אימון מהתוכנית" value={currentDay??'choose'} onChange={setDayId} disabled={controller.busy} options={[{value:'choose',label:'בחרו אימון לפני ההתחלה'},...days.map(id=>({value:id,label:workoutDayLabel(id)}))]}/>:<p className="inline-note">האימון הבא בסדר הקבוע: {currentDay&&workoutDayLabel(currentDay)}</p>}</>}<div aria-live="polite">{startReady&&!selected.length&&days.length>1&&!fixedDay?<p role="status">בחרו אימון לפני ההתחלה.</p>:!startReady||!selected.length?<><p role="alert">התוכנית אינה זמינה כרגע. טענו אותה מחדש לפני התחלת האימון.</p>{controller.auth==='required'&&<a className="button primary" href="/signin-with-chatgpt?return_to=%2F%23plan" target="_top">התחברות מחדש</a>}<button className="button secondary" disabled={controller.busy} onClick={()=>controller.refresh()}>טעינת התוכנית מחדש</button></>:null}{attempted&&controller.startError&&<p className="care-error" role="alert">{controller.startError}</p>}</div><Score disabled={controller.busy} value={before} onChange={setBefore} label="רמת כאב לפני האימון"/><PreWorkoutReadiness ownerId={controller.feed.ownerId??''} onBlocked={()=>{setReadinessBlocked(true);setReadinessPending(false);}} disabled={controller.busy} onPending={setReadinessPending}/><WorkoutPainReport controller={controller} context={{timing:'before',items:selected.map(i=>({exerciseId:i.exerciseId,name:planExerciseName(i,byId.get(i.exerciseId)?.name),en:i.customExercise?.en??byId.get(i.exerciseId)?.en}))}} onDirty={setPainPending}/><button className="button primary wide" disabled={controller.busy||readinessBlocked||readinessPending||!startReady||!selected.length} onClick={start}>{controller.busy?<LoaderCircle className="spin" size={19}/>:<Play size={19}/>}התחלת האימון</button></DialogContent></Dialog>}</Localize>;
}

export function TrainingDashboard({controller,go}:WorkspaceProps) {
  const {language}=useLanguage();
  const {plan,feed,auth}=controller; const active=feed.active; const last=feed.history[0];
  const currentProgress=active&&workoutProgress(active);
  const lastProgress=last?workoutProgress(last):null;
  const cardioOnly=lastProgress&&lastProgress.cardioPlanned>0&&last.plannedSets===0;
  return <Localize>{<div className="training-dashboard"><div className="workspace-heading"><div><span className="eyebrow">DoctorCoach · האזור האישי</span><h1>האימון הבא מתחיל כאן</h1><p>התוכנית שלך, הביצועים שלך והדרך שעשית.</p></div><StartButton controller={controller} go={go}/></div>
    {active&&<div className="resume-banner"><div className="resume-icon"><Play size={22}/></div><div><strong>האימון שלך מחכה לך</strong><p data-no-translate>
      {active.plannedSets>0&&<>{active.completedSets}{language==='en'?' of ':' מתוך '}{active.plannedSets}{language==='en'?' sets marked · ':' סטים סומנו · '}</>}
      {currentProgress&&currentProgress.cardioPlanned>0&&<>{cardioProgressLabel(currentProgress,language)} · </>}
      {language==='en'?'Started on ':'התחיל ב־'}{formatDate(active.startedAt,language)}</p></div><button className="text-button" onClick={()=>go('workout')}>המשך האימון <ArrowLeft size={18}/></button></div>}
    {auth==='ready'&&<ActivityDashboard/>}<div className="training-metrics"><div><span><Activity size={19}/> בשבעת הימים האחרונים</span><strong>{auth==='ready'?feed.stats.week:'—'} <small>אימונים</small></strong></div><div><span><CircleCheck size={19}/> סטים שבוצעו</span><strong>{auth==='ready'?feed.stats.sets:'—'} <small>בסך הכול</small></strong></div><div><span><Dumbbell size={19}/> בתוכנית האישית</span><strong>{auth==='ready'?plan.length:'—'} <small>תרגילים</small></strong></div></div>
    <div className="dashboard-columns"><section className="panel"><div className="section-heading compact"><div><h2>מוכנים לאימון הבא</h2></div><button className="text-button" onClick={()=>go('plan')}>לצפייה בתוכנית <ArrowLeft size={16}/></button></div>{plan.length?<div className="dashboard-plan">{plan.slice(0,4).map((item,i)=><div key={planItemKey(item)}><span className="row-number">{String(i+1).padStart(2,'0')}</span><div><strong>{planExerciseName(item,byId.get(item.exerciseId)?.name)}</strong><small>{(controller.access?.mode==='coached'||controller.split)&&`${controller.access?.mode==='self'?controller.split?.days.find(d=>d.id===workoutDayId(item))?.label??workoutDayLabel(workoutDayId(item)):workoutDayLabel(workoutDayId(item))} · `}{prescription(item)}</small></div><Check size={16}/></div>)}{plan.length>4&&<button className="text-button" onClick={()=>go('plan')}>ועוד {plan.length-4} תרגילים בתוכנית</button>}</div>:<div className="compact-empty"><Dumbbell size={28}/><h3>{controller.access?.canBuild?'בונים את התוכנית הראשונה':'ממתינים לתוכנית מהמאמן'}</h3><p>{controller.access?.canBuild?'בחרו תרגילים מהספרייה או התחילו מתוכנית לדוגמה.':'פתחו את התיק האישי לצפייה בתוכנית שהמאמן הקצה לכם. לבנייה עצמאית עברו למסלול ומנוי.'}</p><button className="button primary" onClick={()=>go(controller.access?.canBuild?'plan':'care')}>{controller.access?.canBuild?'בניית התוכנית':'לתיק האישי'} <ArrowLeft size={17}/></button></div>}</section>
      <section className="dashboard-last"><span className="eyebrow">צעד אחר צעד</span><h2>{last?'האימון האחרון שלך':'כל אימון הוא התחלה'}</h2>{last?<><div className="last-session-number">{cardioOnly?<>{lastProgress.cardioCompleted}<span data-no-translate>{language==='en'?'Cardio activities completed':'פעילויות אירובי שהושלמו'}</span></>:<>{last.completedSets}<span>סטים שבוצעו</span></>}</div>
      {!cardioOnly&&lastProgress&&lastProgress.cardioPlanned>0&&<p data-no-translate>{cardioProgressLabel(lastProgress,language)}</p>}<p>{formatDate(last.finishedAt??last.startedAt,language)} · {recordedWorkoutDuration(last,language)}</p><button className="button" onClick={()=>go('history')}>להיסטוריית האימונים <ArrowLeft size={17}/></button></>:<><p>כשתסיימו את האימון הראשון, כאן יופיע סיכום הביצוע שלכם.</p><div className="dashboard-tip"><Clock3 size={21}/><span>אפשר לסמן סט, לקחת מנוחה ולהמשיך בדיוק מהמקום שבו עצרתם.</span></div></>}</section></div>
    <div className="quick-paths"><button onClick={()=>go('library')}><Dumbbell size={24}/><div><strong>ספריית התרגילים</strong><span>{exercises.length} תרגילים, הסברים והתאמות</span></div><ArrowLeft size={18}/></button><button onClick={()=>go('injuries')}><HeartPulse size={24}/><div><strong>תרגול לפי אזור בגוף</strong><span>רעיונות לתנועה סביב כאב</span></div><ArrowLeft size={18}/></button></div>
  </div>}</Localize>;
}

function PlanEditor({item,controller,onClose}:{item:PlanItem;controller:TrainingController;onClose:()=>void}) {
  const [pending,setPending]=useState<Set<object>>(()=>new Set());
  const english=useLanguage().language==='en';
  const editDose=(patch:Partial<PlanItem>)=>setDraft(old=>({
    ...old,...patch,
    // Clearing the common goal restores first-target behavior in personal workouts.
    // Individual edits only supply targetRpes, including deliberate blank sets.
    ...(patch.targetRpe===null?{targetRpes:undefined}:{}),
    // The editor takes kg. Keep the original display unit and load basis.
    ...(old.load&&patch.weight!==undefined&&patch.weight!==old.weight
      ?{load:{...old.load,sourceValue:fromKg(patch.weight,old.load.sourceUnit)}}:{}),
  }));
  const [draft,setDraft]=useState({...item}); const name=planExerciseName(item,byId.get(item.exerciseId)?.name);
  if(item.cardio)return <Dialog open onOpenChange={open=>{if(!open&&!controller.busy)onClose();}}><DialogContent className="dc-dialog"><DialogTitle>{name}</DialogTitle><DialogDescription>יעדי הפעילות נשמרים בנפרד מהביצוע.</DialogDescription><CardioPlanComposer initial={item} busy={controller.busy} onCancel={onClose} onSave={async next=>{const saved=await controller.savePlan(next);if(saved)onClose();return saved;}}/></DialogContent></Dialog>;
  return <Localize>{<Dialog open onOpenChange={open=>{if(!open&&!controller.busy)onClose()}}><DialogContent className="dc-dialog" dir="rtl" showCloseButton={false}><DialogClose className="install-close" disabled={controller.busy} aria-label="סגירה"><X size={20}/></DialogClose><DialogTitle>התאמת התרגיל</DialogTitle><DialogDescription>{name}</DialogDescription><form className="plan-edit-form" onSubmit={async e=>{e.preventDefault();if(pending.size)return;if(await controller.savePlan({...draft,side:draft.side??null,
      // Omitting an existing array would restore it from the stored prescription.
      ...(item.targetRpes&&!draft.targetRpes?{targetRpes:null}:{}),
    }))onClose()}}><CareSelect label="חלק בתוכנית" value={workoutSection(draft)} onChange={value=>setDraft({...draft,workoutSection:value as WorkoutSection})} options={[...workoutSections]}/><div className="form-grid"><ProgramDecimalField item={draft} field="sets" required setPending={setPending} onChange={editDose}/><label>יחידת מידה<select value={draft.unit} onChange={e=>{const unit=e.target.value as Unit;setDraft({...draft,unit,tempo:unit==='reps'?draft.tempo:null,repsMax:unit==='reps'?draft.repsMax:null,reps:Math.min(draft.reps,unitMax[unit])})}}>{Object.entries(unitLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label><ProgramDecimalField key={draft.unit} item={draft} field="reps" required setPending={setPending} onChange={editDose}/>
      <ProgramDecimalField item={draft} field="weight" setPending={setPending} onChange={editDose}/>
      <EffortScaleSelect value={draft.effortScale} onChange={effortScale=>setDraft({...draft,effortScale})}/><ProgramDecimalField key={draft.effortScale} item={draft} field="target" setPending={setPending} onChange={editDose}/></div>
    <p className="field-hint" data-no-translate>{english?'Leave the weight blank to enter it during the workout. Enter 0 for no added weight.':'אפשר להשאיר את המשקל ריק ולהזין אותו באימון. אם אין תוספת משקל, הזינו 0.'}</p>
    <WarmupSetEditor item={draft} disabled={controller.busy} onChange={warmupSets=>setDraft({...draft,warmupSets})}/><CareSelect label="צד" value={draft.side??''} onChange={side=>setDraft({...draft,side:side?side as PlanItem['side']:undefined})} options={[{value:'',label:'ללא ציון צד'},{value:'left',label:'שמאל'},{value:'right',label:'ימין'},{value:'both',label:'שני הצדדים'}]}/><SetTargetEditor item={draft} setPending={setPending} onChange={editDose}/><RepetitionRange item={draft} setPending={setPending} onChange={editDose}/><RestPrescription item={draft} onChange={restSeconds=>setDraft({...draft,restSeconds})}/><TempoEditor item={draft} onChange={tempo=>setDraft({...draft,tempo})}/><label>ציוד והערות לתרגיל (אופציונלי)<textarea maxLength={500} rows={4} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})} placeholder="דגשים אישיים לביצוע או הנחיות שקיבלתם"/><span className="field-hint">{draft.notes.length}/500</span></label><button className="button primary wide" disabled={controller.busy||pending.size>0} type="submit">{controller.busy?<LoaderCircle size={18} className="spin"/>:<Check size={18}/>}שמירת התרגיל</button></form></DialogContent></Dialog>}</Localize>;
}
export function PlanWorkspace({controller,go}:WorkspaceProps) {
  const english=useLanguage().language==='en';
  const [edit,setEdit]=useState<PlanItem|null>(null); const [removing,setRemoving]=useState<PlanItem|null>(null);
  const [requestedDay,setRequestedDay]=useState<string|null>(null);
  const days=assignedDays(controller.plan);
  const previewDay=controller.access?.mode==='self'?controller.selectedPlanDay:controller.access?.mode==='coached'?(requestedDay&&days.includes(requestedDay)?requestedDay:nextAssignedWorkout(controller.plan,controller.feed.history,controller.access?.programId??null)):undefined;
  return <Localize>{<div className="plan-workspace"><div className="workspace-heading"><div><span className="eyebrow">מכינים את האימון</span><h1>התוכנית שלי</h1><p>סטים, זמן, משקל והערות — לפי התוכנית הפעילה.</p></div><div className="workspace-actions"><button className="button secondary" disabled={!controller.plan.length} onClick={()=>window.print()}><Printer size={17}/>הדפסה</button><StartButton controller={controller} go={go} initialDay={controller.access?.mode==='self'?controller.selectedPlanDay:controller.workoutPreference.mode==='flexible'?requestedDay??undefined:undefined}/></div></div>
    <WorkoutSyncStatus controller={controller}/>{controller.auth==='ready'&&<TrainingCalendar key={'calendar:'+(controller.feed.ownerId??'unverified')}/>}
    {controller.auth==='ready'&&<WorkoutMuscleMap key={'muscle-map:'+(controller.feed.ownerId??'unverified')} items={controller.plan} days={controller.split?.days} initialDay={previewDay}/>}<RetrospectiveWorkout controller={controller}/> {controller.feed.active&&<div className="inline-note"><Activity size={18}/><span>יש אימון פעיל. שינויים בתוכנית יחולו מהאימון הבא.</span><button className="text-button" onClick={()=>go('workout')}>להמשך האימון</button></div>}
    <>{controller.auth==='ready'&&<PersonalBuildAccess controller={controller}/>}</>{controller.access?.canBuild&&<section className="panel care-form no-print"><ProgramSplitPicker value={controller.split} busy={controller.busy||!!controller.feed.active} onSave={controller.saveSplit} onSaved={()=>go('library')}/>{controller.split&&<ProgramDayOverview days={controller.split.days} items={controller.plan} selectedDay={controller.selectedPlanDay} onDayChange={controller.setSelectedPlanDay} disabled={controller.busy}/>}<p>בחרו אימון, ואז הוסיפו לו תרגילים מהספרייה. אפשר להשתמש באותו תרגיל באימונים שונים עם מינון שונה.</p>{controller.split&&<button className="button primary" disabled={controller.busy} onClick={()=>go('library')}><Plus size={18}/>{english?'Add exercise to selected session':'הוספת תרגיל לאימון הנבחר'}</button>}</section>}{controller.access?.canBuild&&<details className="no-print"><summary>הוספת אירובי לתוכנית</summary><CardioPlanComposer dayId={controller.selectedPlanDay} busy={controller.busy} onSave={controller.savePlan}/></details>}<div className="note">{controller.access?.canBuild?'מסלול עצמאי — אפשר לערוך את התוכנית.':'מסלול ליווי — התוכנית נקבעת על ידי המאמן. לתוכנית עצמאית נדרש מנוי פעיל.'} <a href="#membership">מסלול ומנוי</a></div>{controller.access?.mode==='coached'&&days.length>1&&<WorkoutModePreference controller={controller}/>}<p className="care-muted no-print">לחצו על שם תרגיל לפתיחת הפרטים; לחיצה נוספת תסגור אותם.</p>{controller.access?.mode==='coached'&&previewDay&&days.length>1&&<nav className="area-navigation no-print" aria-label="ימי האימון שהמאמן הקצה">{days.map(id=><button key={id} className={previewDay===id?'active':''} aria-pressed={previewDay===id} onClick={()=>setRequestedDay(id)}>{workoutDayLabel(id)} · {controller.plan.filter(item=>workoutDayId(item)===id).length} תרגילים</button>)}</nav>}<section className="panel printable-plan"><div className="section-heading compact"><div><h2>DoctorCoach · התוכנית שלי <span className="count-pill">{controller.plan.length}</span></h2>{previewDay&&<p className="care-muted no-print">{controller.access?.mode==='self'?controller.split?.days.find(d=>d.id===previewDay)?.label??workoutDayLabel(previewDay):workoutDayLabel(previewDay)} · {controller.plan.filter(item=>workoutDayId(item)===previewDay).length} תרגילים מוצגים</p>}</div>{controller.access?.canBuild&&!controller.split&&<button className="text-button no-print" onClick={()=>go('library')}>הוספת תרגיל <Plus size={17}/></button>}</div>
      {controller.plan.some(item=>!previewDay||workoutDayId(item)===previewDay)?<div className="program-rows"><WorkoutSections items={[...controller.plan].sort((a,b)=>workoutDayId(a).localeCompare(workoutDayId(b)))}>{(item,i)=><ExerciseDisclosure className={previewDay&&workoutDayId(item)!==previewDay?'other-program-day':''} key={planItemKey(item)} title={planExerciseName(item,byId.get(item.exerciseId)?.name)} number={i+1} summary={!item.cardio?<WorkoutPrescription item={item} symbol={byId.get(item.exerciseId)?.symbol} completed={controller.feed.active?.items.find(active=>planItemKey(active)===planItemKey(item))?.results.filter(r=>r.done).length}/>:undefined}><div className="program-row-main"><p className="program-dose">{(controller.access?.mode==='coached'||controller.split)&&`${controller.access?.mode==='self'?controller.split?.days.find(d=>d.id===workoutDayId(item))?.label??workoutDayLabel(workoutDayId(item)):workoutDayLabel(workoutDayId(item))} · `}{prescription(item)}</p>{item.cardio&&<CardioPrescriptionSummary value={item.cardio}/>}<TempoDetails item={item}/><CustomExerciseInstructions item={item}/>{item.notes&&<p className="program-notes">{item.notes}</p>}</div>{controller.access?.canBuild&&<div className="program-row-actions no-print"><button className="icon-label" aria-label={`עריכת ${planExerciseName(item,byId.get(item.exerciseId)?.name)}`} onClick={()=>setEdit(item)} disabled={controller.busy}><Pencil size={17}/><span>עריכה</span></button><button className="icon-only delete-button" aria-label={`הסרת ${planExerciseName(item,byId.get(item.exerciseId)?.name)}`} onClick={()=>setRemoving(item)} disabled={controller.busy}><Trash2 size={17}/></button></div>}</ExerciseDisclosure>}</WorkoutSections></div>:<div className="compact-empty"><Dumbbell size={32}/><h3>מה נתרגל היום?</h3><p>{controller.access?.canBuild?'בחרו תרגילים מהספרייה או הוסיפו תוכנית לדוגמה למטה.':'התוכנית שהמאמן ישייך לך תופיע בתיק האישי. בנייה עצמאית זמינה במנוי פעיל.'}</p><button className="button primary" onClick={()=>go(controller.access?.canBuild?'library':'care')}>{controller.access?.canBuild?'בחירת תרגילים':'לתוכנית מהמאמן'}</button></div>}
      <p className="print-note">תוכנית אישית מתוך DoctorCoach · התכנים והמינונים דורשים התאמה אישית.</p>
    </section>
    {controller.access?.canBuild&&<><div className="section-heading"><div><span className="eyebrow">אפשר להתחיל מכאן</span><h2>תוכניות לדוגמה</h2></div></div><div className="template-grid">{templates.map(t=><div className="template" key={t.id}><span>{t.tag}</span><h3>{t.name}</h3><p>{t.text}</p><button disabled={controller.busy||controller.auth!=='ready'} onClick={()=>controller.useTemplate(t.id)}>הוספה לתוכנית <Plus size={17}/></button></div>)}</div></>}
    {edit&&<PlanEditor item={edit} controller={controller} onClose={()=>setEdit(null)}/>}
    <AlertDialog open={!!removing} onOpenChange={open=>{if(!open&&!controller.busy)setRemoving(null)}}><AlertDialogContent className="dc-dialog" dir="rtl"><AlertDialogTitle>להסיר את התרגיל מהתוכנית?</AlertDialogTitle><AlertDialogDescription>{removing&&planExerciseName(removing,byId.get(removing.exerciseId)?.name)}. אפשר להוסיף את התרגיל שוב מהספרייה. פרטי אימונים שכבר התחילו יישמרו.</AlertDialogDescription><div className="dialog-actions"><AlertDialogCancel className="button secondary" disabled={controller.busy}>להשאיר בתוכנית</AlertDialogCancel><button className="button danger" disabled={controller.busy} onClick={async()=>{if(removing&&await controller.remove(removing.exerciseId,workoutDayId(removing),removing.occurrenceId))setRemoving(null)}}>הסרה</button></div></AlertDialogContent></AlertDialog>
  </div>}</Localize>;
}

type LoadOptions={enabled:boolean;step:number;stepUnit:LoadUnit;stepSelected?:boolean};
type SetLoadControls={trendSource?:number;incoming:LoadOptions;outgoing:LoadOptions;update:(patch:Partial<LoadOptions>)=>void};
const defaultLoadOptions:LoadOptions={enabled:true,step:0,stepUnit:'kg'};
const loadKey=(sessionId:string,item:SessionExercise,index:number)=>
  JSON.stringify([sessionId,planItemKey(item),item.exerciseId,index]);

// A single tab-local snapshot of control choices, never the set results.
// OwnedWorkoutWorkspace remounts on account changes. The keys also include
// the workout, exercise occurrence, exercise identity and source set.
const loadOptionsKey='doctorcoach:set-load-options:v2';
function readLoadOptions(ownerId?:string):Map<string,LoadOptions>|null{
  const choices=new Map<string,LoadOptions>();
  if(!ownerId)return choices;
  try{
    const saved=JSON.parse(sessionStorage.getItem(loadOptionsKey)??'null');
    if(saved?.ownerId!==ownerId)return choices;
    if(!Array.isArray(saved.choices))return null;
    for(const entry of saved.choices){
      if(!Array.isArray(entry)||entry.length!==2)return null;
      const [key,value]=entry;
      if(typeof key!=='string'||typeof value?.enabled!=='boolean'||(value.step!==0&&!loadSteps.includes(value.step)))return null;
      if(value.stepUnit!=='kg'&&value.stepUnit!=='lb')return null;
      // A zero step may be an explicit choice to stop rounding or just the default.
      choices.set(key,{enabled:value.enabled,step:value.step,stepUnit:value.stepUnit,stepSelected:value.step>0||value.stepSelected===true});
    }
  }catch{return null;}
  return choices;
}

function writeLoadOptions(ownerId:string,choices:Map<string,LoadOptions>){
  try{
    if(!choices.size){sessionStorage.removeItem(loadOptionsKey);return true;}
    const snapshot=JSON.stringify({ownerId,choices:[...choices]});
    sessionStorage.setItem(loadOptionsKey,snapshot);
    if(sessionStorage.getItem(loadOptionsKey)===snapshot)return true;
  }catch{/* Keep the in-memory choices if storage is unavailable. */}
  // Do not silently restore an older setting after a quota failure.
  try{sessionStorage.removeItem(loadOptionsKey);}catch{}
  return false;
}

// The controls on set N also govern edits to N+1.
function useSetLoadOptions(session:TrainingSession|null,ownerId?:string){
  const [initial]=useState(()=>readLoadOptions(ownerId));
  const [choices,setChoices]=useState<Map<string,LoadOptions>>(()=>initial??new Map());
  const [temporary,setTemporary]=useState(initial===null);
  useEffect(()=>{
    if(ownerId&&choices!==initial&&(initial!==null||choices.size))setTemporary(!writeLoadOptions(ownerId,choices));
  },[ownerId,choices,initial]);
  useEffect(()=>{
    if(!session||!choices.size)return;
    const valid=new Set(session.items.flatMap(item=>item.results.map((_,i)=>loadKey(session.id,item,i))));
    const stale=[...choices.keys()].filter(key=>!valid.has(key));
    if(stale.length)setChoices(old=>{
      const next=new Map(old);
      for(const key of stale)next.delete(key);
      return next;
    });
  },[session,choices]);
  const optionsForSet=(item:SessionExercise,index:number)=>{
    if(!session)throw new Error('Missing workout session');
    const key=loadKey(session.id,item,index);
    const incoming=choices.get(loadKey(session.id,item,index-1))??defaultLoadOptions;
    const outgoing=choices.get(key)??defaultLoadOptions;
    const update=(patch:Partial<LoadOptions>)=>setChoices(old=>
      new Map(old).set(key,{...(old.get(key)??defaultLoadOptions),...patch}));
    const source=trendSourceForCorrection(item,index);
    const trendSource=source!==undefined&&choices.get(loadKey(session.id,item,source))?.enabled!==false?source:undefined;
    return {incoming,outgoing,update,trendSource};
  };
  return {optionsForSet,temporary};
}

// Native number fields can silently discard the comma in 82,5 before React
// sees the edit. Keep the text while typing, but only pass complete loads to
// the draft. A new recommendation or a unit switch must replace stale text.
function useSetWeightInput(kg:number|null,unit:LoadUnit,change:(kg:number|null)=>void){
  const [entry,setEntry]=useState<{raw:string;kg:number|null;unit:LoadUnit;blurred?:boolean}|null>(null);
  const current=entry?.unit===unit&&entry.kg===kg?entry:null;
  if(entry&&!current)setEntry(null);
  const formatted=kg===null?'':Number(fromKg(kg,unit).toFixed(4));
  const incomplete=!!current?.raw&&kg===null;
  // A trailing separator is normal between keystrokes. Only flag it on exit.
  const invalid=incomplete&&(current.blurred===true||!/^\d*[.,]$/.test(current.raw));
  return {
    value:current&&current.raw!==String(formatted)?current.raw:formatted,
    invalid,ambiguousComma:invalid&&hasAmbiguousLoadComma(current.raw,unit),
    editing:!!current&&!current.blurred,
    edit(raw:string){
      const text=normalizeSetDecimal(raw);
      const parsed=text&&!hasAmbiguousLoadComma(raw,unit)?toKg(Number(text),unit):null;
      const next=parsed!==null&&parsed<=1000?parsed:null;
      setEntry({raw,kg:next,unit});
      change(next);
    },
    blur(){setEntry(incomplete?{...current,blurred:true}:null);}
  };
}

// Empty effort is optional. Keep an unfinished edit separate so it can
// neither clear a recorded effort nor save the last valid prefix as a set.
function useSetEffortInput(rpe:number|null|undefined,scale:EffortScale='rpe',change:(rpe:number|null,typing:boolean)=>void,interrupt:()=>number|null,finish?:(event?:FocusEvent<HTMLInputElement>)=>void){
  const [entry,setEntry]=useState<{raw:string;scale:EffortScale;base:typeof rpe;blocked:boolean;blurred?:boolean}|null>(null);
  // A refresh can change the saved value underneath an unfinished decimal.
  // Drop the stale digits but still require re-entry or explicit restoration.
  const current=entry?.scale===scale&&entry.base===rpe?entry:
    entry?.blocked?{raw:'',scale,base:rpe,blocked:true,blurred:true}:null;
  if(entry!==current)setEntry(current);
  const blocked=!!current?.blocked;
  return {
    blocked,editing:current!==null,
    value:current?.raw??String(effortValue(rpe,scale)??''),
    invalid:blocked&&(current.blurred===true||!/^\d*[.,]$/.test(current.raw)),
    edit(raw:string){
      const text=normalizeSetDecimal(raw);
      const next=text?canonicalEffort(text,scale):null;
      if(text!==''&&!isRecordedRpe(next)){
        // Keep partial digits in the input only. A numeric prefix in the
        // draft can bind an older weight and rep count during refresh.
        const base=interrupt();
        setEntry({raw,scale,base,blocked:true});
        return;
      }
      setEntry({raw:text?raw:'',scale,base:next,blocked:false});
      change(next,true);
    },
    blur(event?:FocusEvent<HTMLInputElement>){
      // Focusing a recovered draft without typing must not approve it.
      if(current&&!blocked)finish?.(event);
      setEntry(blocked?{...current,blurred:true}:null);
    },
    restore(base:typeof rpe,unfinished:boolean){
      setEntry(unfinished?{raw:'',scale,base,blocked:true,blurred:true}:null);
    },
    select(next:number|null){setEntry(null);change(next,false);}
  };
}

type DraftKind='pain'|'estimate'|'independent';
function needsLoadReview(controller:TrainingController,item:SessionExercise){
  const reason=controller.exerciseReview?.(item);
  return reason==='destination'||reason==='trend'||reason==='loadStorage';
}
// Retrospective reports can omit individual fields. Keep this read-only
// summary separate from recommendations and the current set's inputs.
function previousPerformanceText(previous:SetResult|null,item:SessionExercise,displayUnit:LoadUnit,english:boolean){
  if(!previous)return '';
  const {weight,amount,actualRpe}=previous;
  const side=item.load?.basis==='per-side'?(english?' per side':' לכל צד'):'';
  const load=weight==null?'':`${number(fromKg(weight,displayUnit))} ${displayUnit}${side}`;
  const effort=actualRpe==null?'':`${effortName(item.effortScale)} ${effortValue(actualRpe,item.effortScale)}`;
  if(amount==null&&weight==null)return effort;
  if(item.unit==='reps'&&load&&amount!=null)return [`${load} × ${amount}`,effort].filter(Boolean).join(' · ');
  const unit=english?item.unit:unitLabels[item.unit];
  const single=english?item.unit.slice(0,-1):{reps:'חזרה',seconds:'שנייה',minutes:'דקה'}[item.unit];
  const missing=item.unit==='reps'
    ?(english?'Reps not reported':'מספר החזרות לא דווח')
    :(english?'Duration not reported':'משך הזמן לא דווח');
  const quantity=amount==null?missing:`${amount} ${amount===1?single:unit}`;
  return (load?[load,quantity,effort]:[quantity,english?'Weight not reported':'המשקל לא דווח',effort])
    .filter(Boolean).join(' · ');
}

function SetLine({item,index,controller,active,pending,previous,onDirty,voicePending,onVoicePending,hasOtherDraft,hasEarlierDraft,nextDraft,hasDraftPain,focusMode,loadOptions}:{active:TrainingSession;pending:WorkoutGuideTarget|null;previous:SetResult|null;item:SessionExercise;focusMode:boolean;index:number;controller:TrainingController;hasOtherDraft:boolean;hasEarlierDraft:boolean;nextDraft?:DraftKind;hasDraftPain:boolean;voicePending:boolean;onVoicePending:(anchor:string|null)=>void;onDirty:(key:string,dirty:boolean,pain:boolean,independent?:boolean)=>void;loadOptions:SetLoadControls}) {
  const {incoming,outgoing:{enabled:autoNextLoad,step,stepUnit},update}=loadOptions;
  const displayUnit=useLoadUnit();
  const [editingCompleted,setEditingCompleted]=useState(false);
  const [upcomingOpen,setUpcomingOpen]=useState(false);
  const english=useLanguage().language==='en';
  const entryBody=useRef<HTMLDivElement>(null),editButton=useRef<HTMLButtonElement>(null),focusWasInEntry=useRef(false);
  // Unresolved history still affects trends, but belongs to a different
  // workout and must not disable live autosave or this set's load controls.
  const pendingWorkout=controller.queuedSets?.some(q=>q.sessionId===controller.feed.active?.id);
  const syncBlocked=!!controller.offline||!!pendingWorkout;
  const queuedAt=(setIndex:number)=>controller.queuedSets?.find(q=>q.sessionId===controller.feed.active?.id&&q.exerciseId===item.exerciseId&&q.occurrenceId===planItemKey(item)&&q.setIndex===setIndex);
  const queued=queuedAt(index);
  const pendingSync=!!queued;
  const serverConflict=queued&&controller.feed.ownerId&&localQueueMatch(queued,controller.feed.ownerId,controller.feed.active,controller.queuedSets)==='conflict';
  // Hiding the account can dismiss the keyboard. Keep partial input under review until the trainee confirms it.
  const [discarding,setDiscarding]=useState(false),rowBusy=controller.busy||controller.resumeStatus==='checking'||discarding||pendingSync;
  const [voiceSnapshot,setVoiceSnapshot]=useState(''),voiceSaving=useRef(false);
  const voiceOpen=!!voiceSnapshot,entryBusy=rowBusy||voiceOpen;
  const closeVoice=useCallback(()=>setVoiceSnapshot(''),[]);
  const [videoOpen,setVideoOpen]=useState(false);const saved=item.results[index],savedTarget=targetRpeForSet(item,index);
  const fresh={...saved,targetRpe:savedTarget};
  const [base,setBase]=useState(fresh);
  const [edits,setDraft]=useState(fresh);
  const [review,setReview]=useState<SetDraftReview & {inputsChecked?:boolean;incompleteEffort?:IncompleteEffort}>({});
  // Reconcile before committing effects. A slow paint after removing a queued
  // result must never arm autosave with that result's discarded fields.
  const changed=(value:typeof fresh)=>draftWeightChanged(saved,value)||value.amount!==saved.amount||
    (value.actualRpe??null)!==(saved.actualRpe??null)||(value.painDuring??null)!==(saved.painDuring??null)||value.targetRpe!==savedTarget;
  const refresh=base.done!==saved.done||changed(base);
  const recovered=controller.recoverSetDraft?.(item,index);
  const recovery=refresh&&recovered&&active&&controller.feed.ownerId?{
    record:recovered,incompleteEffort:review.incompleteEffort,context:{ownerId:controller.feed.ownerId,sessionId:active.id,
      exerciseId:item.exerciseId,occurrenceId:planItemKey(item),setIndex:index}
  }:undefined;
  const [reportConflict,setReportConflict]=useState<false|'effort'|'performance'>(false);
  // A refresh can arrive before the device draft is available. If both
  // clients changed effort, wait for an explicit save even at identical
  // weight and reps. Clearing an existing report is also an edit.
  const competingEffort=refresh&&(edits.actualRpe??null)!==(base.actualRpe??null)&&
    (fresh.actualRpe??null)!==(base.actualRpe??null)&&(edits.actualRpe??null)!==(fresh.actualRpe??null);
  const holdEffort=reportConflict==='effort'||competingEffort||refresh&&effortReportConflict(base,fresh,edits,review.reviewActual);
  const draft=refresh?mergeSetDraft(base,fresh,edits,review.reviewActual,recovery,holdEffort):edits;
  // Check the merged fields so a provisional load that yielded to a manual
  // choice does not block saving. A weight or count edit does not claim
  // the old effort. Keep later server corrections visible through refreshes.
  const differentWeight=draft.weightSource==='manual'&&draft.weight!==fresh.weight;
  const differentAmount=draft.amount!==fresh.amount;
  const newReport=base.done!==fresh.done||(base.actualRpe??null)!==(fresh.actualRpe??null);
  const competingPerformance=refresh&&(
    ((differentWeight||differentAmount)&&newReport)||
    (differentAmount&&base.amount!==fresh.amount)||
    (differentWeight&&draftWeightChanged(base,fresh)&&(fresh.weightSource==='manual'||fresh.done||fresh.actualRpe!=null))
  );
  // A cleared score and an explicit zero are different reports. Compare
  // after reconciliation so matching receipts and unrelated edits stay clean.
  const competingPain=refresh&&(base.painDuring??null)!==(fresh.painDuring??null)&&
    (draft.painDuring??null)!==(fresh.painDuring??null);
  const competingTarget=refresh&&base.targetRpe!==fresh.targetRpe&&draft.targetRpe!==fresh.targetRpe;
  const holdReport=holdEffort||reportConflict==='performance'||competingPerformance||competingPain||competingTarget;
  if(refresh){
    setReportConflict(changed(draft)&&holdReport?(holdEffort?'effort':'performance'):false);
    setBase(fresh);setDraft(draft);
  }
  // The field can blur before the window, while hasFocus() is still true.
  // Wait one task only when there is no in-page focus destination.
  const pendingBlur=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>pendingBlur.current?.(),[draft,review,entryBusy,active?.id,active?.version,controller.offline]);
  function confirmOnBlur(event:FocusEvent<HTMLInputElement>|undefined,confirm:()=>void){
    if(entryBusy)return;
    if(!event||event.relatedTarget)return confirm();
    const input=event.currentTarget;
    pendingBlur.current?.();
    const cancel=()=>{
      clearTimeout(timer);
      window.removeEventListener('blur',cancel);
      window.removeEventListener('beforeunload',cancel);
      pendingBlur.current=null;
    };
    const timer=setTimeout(()=>{
      cancel();
      if(input.isConnected&&!input.disabled&&document.visibilityState==='visible'&&document.hasFocus())confirm();
    },0);
    pendingBlur.current=cancel;
    window.addEventListener('blur',cancel);
    // Reload can dismiss the keyboard while the document still has focus.
    // Even a canceled exit must leave an unfinished correction under review.
    window.addEventListener('beforeunload',cancel);
  }
  const targetInput=useSetEffortInput(draft.targetRpe,item.effortScale,
    (targetRpe,typing)=>recalculateDraft({...draft,targetRpe},incoming.enabled,false,{...review,reviewTarget:typing}),
    ()=>{editDraft({...draft,targetRpe:savedTarget},true);return savedTarget;},
    event=>{if(review.reviewTarget)confirmOnBlur(event,()=>recalculateDraft(draft,incoming.enabled,false,{...review,reviewTarget:false}));});
  const actualInput=useSetEffortInput(draft.actualRpe,item.effortScale,
    (actualRpe,typing)=>editActual(actualRpe,typing),
    ()=>{
      const actualRpe=saved.actualRpe??null;
      editDraft({...draft,actualRpe},targetInput.blocked,true);
      return actualRpe;
    },
    event=>{if(review.reviewActual)confirmOnBlur(event,()=>editActual(draft.actualRpe??null,false));});
  // Reload drops partial digits. Explicitly restore just that field, leaving
  // any other interrupted input blocked and keeping manual draft edits.
  const targetLocked=saved.done||controller.feed.active?.planMode==='coached';
  function restoreEffort(field:'target'|'actual'){
    const target=field==='target',input=target?targetInput:actualInput;
    // A refresh can lock the target before the trainee finishes typing.
    if(!input.blocked||(input.value!==''&&!(target&&targetLocked)))return null;
    const value=(target?savedTarget:saved.actualRpe)??null;
    const name=effortName(item.effortScale),shown=effortValue(value,item.effortScale);
    const label=english?(target?`target ${name}`:`actual ${name}`):(target?`יעד ${name}`:`${name} בפועל`);
    const action=shown===null
      ?(english?`Leave ${label} blank`:`המשך בלי ${label}`)
      :(english?`Restore ${label} ${shown}`:`שחזור ${label} ${shown}`);
    return <div className="care-actions" data-no-translate>
      <button type="button" className="button secondary" data-restore-effort={field}
        disabled={entryBusy} onClick={()=>input.select(value)}>{action}</button>
    </div>;
  }
  const effortBlocked=targetInput.blocked||actualInput.blocked;
  const dirty=effortBlocked||changed(draft);
  if(reportConflict&&!dirty&&!refresh)setReportConflict(false);
  const autosaveBlocked=useRef(false),autosaveAttempt=useRef(''),recoveryConflict=useRef(false);
  const [autosaveFailure,setAutosaveFailure]=useState('');
  const wasOffline=useRef(!!controller.offline);
  useEffect(()=>{if(wasOffline.current&&!controller.offline&&!recoveryConflict.current){autosaveBlocked.current=false;autosaveAttempt.current='';setAutosaveFailure('');}wasOffline.current=!!controller.offline;},[controller.offline]);
  // The first independent target can apply to every untouched set.
  // Even an open set with a saved actual effort locks its load against earlier corrections.
  // Keep the draft recoverable, including the need to review an interrupted edit.
  const typingAmount=useRef(false);
  // Keep invalid text on screen, but cache a missing amount for re-entry.
  // Never recover a numeric prefix or let it change the next load.
  const [amountText,setAmountText]=useState('');
  const amountMax=unitMax[item.unit];
  const amountInvalid=parseSetAmount(String(draft.amount??''),amountMax)===null;
  const amountError=english?'Enter a whole number from 1 to '+amountMax+'.':'יש להזין מספר שלם בין 1 ל־'+amountMax+'.';
  const reviewPending=review.reviewWeight||review.reviewAmount||review.reviewActual||review.reviewTarget;
  const loadContext={before:active?.before??null,after:active?.after??null,items:active?.items,hasDraftPain,hasEarlierDraft,storageRetry:controller.storageRetry};
  // The server rejects a changed automatic preview when pain stops estimates.
  // Never let autosave replace the weight the trainee may have just used.
  const needsPainLoadConfirmation=(value:typeof draft)=>!saved.done&&value.actualRpe==null&&
    value.weightSource==='automatic'&&value.weight!==null&&value.weight!==saved.weight&&
    ((value.painDuring??0)>0||hasReportedPain(loadContext,item));
  const confirmPainLoad=needsPainLoadConfirmation(draft);
  const needsLoadCheck=(next:typeof draft)=>!saved.done&&saved.actualRpe==null&&next.actualRpe==null&&
    next.weightSource==='automatic'&&(draftWeightChanged(saved,next)||next.amount!==saved.amount||next.targetRpe!==savedTarget);
  function editDraft(next:typeof draft,targetBlocked:boolean=targetInput.blocked,actualBlocked:boolean=actualInput.blocked,checks=review){
    pendingBlur.current?.();
    const pending={
      reviewTarget:!saved.done&&!targetBlocked&&checks.reviewTarget&&needsLoadInputReview(fresh,next,'targetRpe'),
      reviewWeight:checks.reviewWeight&&draftWeightChanged(saved,next),
      reviewAmount:checks.reviewAmount&&needsLoadInputReview(fresh,next,'amount'),
      reviewActual:!actualBlocked&&checks.reviewActual&&((next.actualRpe??null)!==(saved.actualRpe??null)||needsLoadCheck(next))
    };
    // A blank during replacement is unconfirmed until blur. On interruption
    // require re-entry rather than autosaving a weight held by the old effort.
    const incompleteActual=actualBlocked||(pending.reviewActual&&needsLoadCheck(next));
    const incomplete=targetBlocked?(incompleteActual?'both':'target'):incompleteActual?'actual':undefined;
    setReview({...pending,incompleteEffort:incomplete});
    const cached=controller.recoverSetDraft?.(item,index),ownerId=controller.feed.ownerId;
    const conflict=!!cached&&!!active&&!!ownerId&&(recoveryConflict.current||draftRecovery(cached,{ownerId,sessionId:active.id,sessionVersion:active.version,exerciseId:item.exerciseId,occurrenceId:planItemKey(item),setIndex:index},{...saved,targetRpe:savedTarget})==='conflict');
    recoveryConflict.current=conflict;autosaveBlocked.current=conflict;autosaveAttempt.current='';setDraft(next);setAutosaveFailure(conflict?'recovered-conflict':'');
    if(active)void controller.rememberSetDraft?.(item,index,next,{...saved,targetRpe:savedTarget},conflict,incomplete,pending);
  }
  const weightInput=useSetWeightInput(draft.weight,displayUnit,weight=>editDraft({...draft,weight,weightSource:'manual'},targetInput.blocked,actualInput.blocked,{...review,reviewWeight:true}));
  function finishWeightEdit(event:FocusEvent<HTMLInputElement>){
    if(review.reviewWeight&&weightInput.editing&&draft.weight!==null)
      confirmOnBlur(event,()=>editDraft(draft,targetInput.blocked,actualInput.blocked,{...review,reviewWeight:false}));
    weightInput.blur();
  }
  const independent=dirty&&!effortBlocked&&!affectsNextLoadPreview(fresh,draft);
  const localPain=dirty&&(draft.painDuring??0)>0;
  useEffect(()=>{
    const key=planItemKey(item)+':'+index;
    onDirty(key,dirty,localPain,independent);
    return()=>onDirty(key,false,false);
  },[item.occurrenceId,item.exerciseId,index,dirty,localPain,independent,onDirty]);
  // Keep the live effort preview on an open set. Interrupted input and
  // corrections to performed sets can still be just the first digit.
  const liveEffort=!saved.done&&!recovered&&actualInput.editing&&review.reviewActual&&
    !review.reviewWeight&&!review.reviewAmount&&!review.reviewTarget;
  const estimateReady=!effortBlocked&&(!dirty||!reviewPending||liveEffort);
  const estimate=estimateReady&&hasExternalResistance(item)?setEstimated1RM(draft,item.unit):null;
  // Include unsent edits as well as queued sets, even in collapsed exercises.
  // The equipment stays the same when the display changes, including in another tab.
  const incomingStep=toKg(incoming.step,incoming.stepUnit);
  // An earlier edit can affect the fatigue calculation. A draft beyond
  // the destination cannot affect this pair unless it reports pain.
  const estimateBlocked=hasDraftPain||hasEarlierDraft;
  const trendSource=hasOtherDraft?undefined:loadOptions.trendSource;
  // Match the static constraints of nextSetLoad. Pain and missing inputs can
  // change during entry, so keep equipment preferences available in those cases.
  const supportsLoad=workoutSection(item)==='main'&&item.unit==='reps'&&hasExternalResistance(item);
  const adjustNext=supportsLoad&&autoNextLoad&&!estimateBlocked&&!nextDraft;
  const outgoingStep=toKg(step,stepUnit);
  const mixedUnits=step>0&&stepUnit!==displayUnit;
  const selectedStep=mixedUnits?step+' '+stepUnit:String(step);
  const stepLabel=english?'Equipment increment':'מדרגת משקל זמינה';
  // Rep and target changes preserve a reported weight. When the report
  // is cleared, recheck the preview against the final inputs.
  function afterEffortClear(next:typeof draft){
    if(!needsLoadCheck(next)||needsPainLoadConfirmation(next))return next;
    const original={...next,weight:saved.weight,weightSource:saved.weightSource};
    const changedInputs=next.amount!==saved.amount||next.targetRpe!==savedTarget;
    const ready=changedInputs&&incoming.enabled&&!targetInput.blocked&&!review.reviewTarget&&!review.reviewAmount;
    const candidate=automaticSetDraft(item,index,loadContext,original,ready,incomingStep);
    // Offline we may retain a matching preview, but never apply a new one.
    return syncBlocked&&draftWeightChanged(candidate,next)?original:candidate;
  }
  function editActual(actualRpe:number|null,typing:boolean){
    const next={...draft,actualRpe};
    const adjusted=typing?next:afterEffortClear(next);
    editDraft(adjusted,targetInput.blocked,false,{...review,reviewActual:typing});
    return adjusted;
  }
  // A typed 0 may be the start of 0.5 RIR. Keep the prior weight in both
  // the field and the recovery draft until blur or a deliberate slider choice.
  const recalculateDraft=(next:typeof draft,enabled=incoming.enabled,targetBlocked:boolean=targetInput.blocked,checks=review):void=>{
    // An interrupted actual effort loses its digits on reload. Keep the
    // performed load until the trainee finishes or explicitly clears it.
    if(actualInput.blocked)return editDraft(next,targetBlocked,true,checks);
    // Undoing the last change to reps or target also undoes its provisional
    // load. Restore the exact saved value and source, including planned loads.
    const reverted=next.amount===saved.amount&&next.targetRpe===savedTarget&&
      (draft.amount!==saved.amount||draft.targetRpe!==savedTarget);
    // Keep the preview on disconnect until a rep or target edit invalidates it.
    // The field can lose focus offline even when typing started online.
    const editedOffline=syncBlocked&&(next.amount!==draft.amount||next.targetRpe!==draft.targetRpe||
      (review.reviewAmount&&!checks.reviewAmount)||(review.reviewTarget&&!checks.reviewTarget));
    const restore=(reverted||editedOffline)&&!saved.done&&next.weightSource==='automatic'&&next.actualRpe==null;
    const apply=enabled&&!targetBlocked&&!checks.reviewTarget&&!checks.reviewAmount&&!syncBlocked;
    const adjusted=restore?{...next,weight:saved.weight,weightSource:saved.weightSource}
      :automaticSetDraft(item,index,loadContext,next,apply,incomingStep);
    editDraft(adjusted,targetBlocked,actualInput.blocked,checks);
  };
  function changeAmount(amount:number|null,typing:boolean,raw=''){
    setAmountText(amount===null?raw:'');
    typingAmount.current=typing;
    // A prefix like 1 in 10 can raise the weight even if the final count has no estimate.
    recalculateDraft({...draft,amount},incoming.enabled,targetInput.blocked,{...review,reviewAmount:typing});
  }
  function finishAmountEdit(event:FocusEvent<HTMLInputElement>){
    if(typingAmount.current&&review.reviewAmount&&draft.amount!==null)
      confirmOnBlur(event,()=>changeAmount(draft.amount,false));
    typingAmount.current=false;
  }
  const suggestion=previewNextSetLoad(item,index,{...loadContext,hasNextDraft:nextDraft==='estimate'||controller.exerciseReview?.(item)==='destination',hasPendingSource:needsLoadReview(controller,item)},draft,outgoingStep);
  const isNext=pending?.kind==='set'&&planItemKey(pending.item)===planItemKey(item)&&pending.item.exerciseId===item.exerciseId&&pending.index===index;
  const opening=!controller.storageRetry&&!hasDraftPain&&!controller.offline&&!controller.queuedSets?.length&&isNext&&index===0&&active&&!dirty&&!saved.done&&draft.actualRpe==null&&draft.weightSource!=='manual'?sessionOpeningLoad(item,active,controller.feed.history):null;
  const deload=!controller.storageRetry&&!hasDraftPain&&!controller.offline&&!controller.queuedSets?.length&&isNext&&index===0&&active&&controller.auth==='ready'&&(draft.painDuring??0)===0?trainingDeloadSignal(item,active,controller.feed.history):null;
  const firstIncomplete=item.results.findIndex(r=>!r.done);
  const assessLoad=!!active&&!saved.done&&supportsLoad;
  // Restoring the load notice on blur can move Finish between press and click.
  // Keep the status in place without recommending a load for a partial count.
  const showLoad=assessLoad&&isNext&&!actualInput.blocked&&!syncBlocked&&(!review.reviewAmount||(typingAmount.current&&!amountInvalid));
  const editingAutomatic=showLoad&&draft.weightSource==='automatic'&&draft.actualRpe==null&&
    (review.reviewAmount||targetInput.blocked||review.reviewTarget);
  const assessPreview=()=>pendingSetLoadStatus(item,index,loadContext,draft,incomingStep,incoming.stepSelected?'selected':'unknown');
  let pendingLoad=showLoad&&!editingAutomatic?assessPreview():null;
  // The projection includes device-only efforts, but leaves the next
  // weight untouched until the server confirms the performed sets.
  // Alternating exercises each have an open set, even when the guide
  // points to a different exercise.
  const source=assessLoad&&!pendingSync&&index>0&&index===firstIncomplete?queuedAt(index-1):undefined;
  const changedInputs=draft.amount!==saved.amount||draft.targetRpe!==savedTarget;
  // Show the offline warning as soon as the inputs change. Waiting for blur
  // moves Finish during the tap and leaves the completed set out of the queue.
  if(syncBlocked&&assessLoad&&!pendingSync&&index===firstIncomplete&&!effortBlocked&&!amountInvalid&&
    changedInputs&&draft.weightSource==='automatic'&&draft.actualRpe==null){
    pendingLoad={state:'review',recommendation:null};
  }
  if(source&&(source.base?.done||source.nextLoad)&&!effortBlocked){
    // Keep the status in place across blur so the Save tap lands on the
    // same button. A changed draft cannot use the saved load estimate.
    const {ownerId,active:server}=controller.feed;
    const stepKg=server&&ownerId&&!controller.syncIssue&&!controller.storageRetry&&!estimateBlocked&&!dirty
      ?queuedLoadStep(ownerId,server,controller.queuedSets,source):null;
    pendingLoad=stepKg===null&&draft.weightSource==='automatic'&&draft.actualRpe==null
      ?{state:'review' as const,recommendation:null}
      :pendingSetLoadStatus(item,index,loadContext,draft,stepKg??incomingStep,'selected');
    if(stepKg!==null&&pendingLoad.state==='planned'){
      pendingLoad={state:'planned',recommendation:nextSetLoad(item,index-1,loadContext,stepKg).weight};
    }
  }
  // A saved automatic weight can outlive its source (for example after
  // clearing actual RPE). Warn on the open row even away from the guide.
  // Never replace a queue-specific notice or offer a new weight offline.
  if(!pendingLoad&&!showLoad&&assessLoad&&!pendingSync&&index>0&&index===firstIncomplete&&
    !dirty&&!reviewPending&&draft.weightSource==='automatic'&&draft.weight!==null&&draft.actualRpe==null){
    const status=assessPreview();
    if(status.state==='review')pendingLoad=syncBlocked?{state:'review',recommendation:null}:status;
  }
  // Check each exercise's first open set, including when the guide points
  // elsewhere. Offline status can hide an otherwise compatible estimate.
  // A correction elsewhere can produce the same number for different reps.
  // Check the restored inputs even when the two automatic weights match.
  const conflictingInputs=autosaveFailure==='recovered-conflict'&&changedInputs;
  // A restored keyboard value has no pending blur. Keep autosave paused,
  // but let the trainee check the estimate before completing the set.
  const interruptedInputs=changedInputs&&(review.reviewAmount||review.reviewTarget)&&
    !typingAmount.current&&!targetInput.editing&&!amountInvalid&&!review.reviewWeight&&!review.reviewActual;
  const provisional=assessLoad&&!pendingSync&&index>0&&index===firstIncomplete&&
    !hasEarlierDraft&&!effortBlocked&&(!reviewPending||interruptedInputs)&&
    draft.weightSource==='automatic'&&draft.actualRpe==null&&draft.weight!==null&&
    (draft.weight!==saved.weight||conflictingInputs||interruptedInputs)&&saved.weightSource!=='manual';
  const preview=provisional?(showLoad&&pendingLoad?pendingLoad:assessPreview()):null;
  // A local draft may contain only the first digit. Confirm its inputs
  // before showing a new estimate. Leave the persisted review flags intact.
  const checkInputs=preview?.state==='review'&&interruptedInputs&&!conflictingInputs&&!review.inputsChecked;
  const stalePreview=preview?.state==='review'&&!checkInputs;
  // Outside the guide, expose the refresh action only for a stale draft.
  if(stalePreview&&!syncBlocked)pendingLoad=preview;
  function refreshPendingLoad(){
    if(!active||(!stalePreview&&recoveryConflict.current))return;
    const checks=interruptedInputs?{...review,reviewAmount:false,reviewTarget:false}:review;
    recalculateDraft(draft,true,targetInput.blocked,checks);
  }
  const confirmLoad=confirmPainLoad||stalePreview;
  // A cleared weight has no raw digits after blur or draft recovery. Zero
  // is a valid explicit entry, so never substitute it for a missing weight.
  const missingWeight=draft.weight===null;
  const weightInvalid=weightInput.invalid||(dirty&&missingWeight&&!weightInput.editing);
  // A plan without a prescribed load starts blank. Explain how to log
  // bodyweight without announcing an error before the trainee has edited it.
  const showWeightHint=weightInvalid||(missingWeight&&!dirty&&item.weightUnspecified===true);
  const saveBlocked=missingWeight||effortBlocked||amountInvalid||confirmLoad||!!checkInputs;
  const painWarning=suggestion.calculatedWeight===null&&suggestion.text.includes('כאב');
  const painRelevant=(active?.before??0)>0||(draft.painDuring??0)>0;
  const snapshot=JSON.stringify([active?.id,planItemKey(item),index,saved,savedTarget]);
  const voiceStale=!isNext||saved.done||voiceSnapshot!==snapshot;
  const painControl=<CareSelect label={`כאב במהלך סט ${index+1} (רשות)`} value={draft.painDuring==null?'none':String(draft.painDuring)} onChange={value=>editDraft({...draft,painDuring:value==='none'?null:Number(value)})} disabled={entryBusy} options={[{value:'none',label:'לא דווח'},...Array.from({length:11},(_,n)=>({value:String(n),label:String(n)}))]}/>;
  const persist=async(done:boolean,value=draft)=>{const result=await controller.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:index,...value,done,autoNextLoad:adjustNext,step:outgoingStep,trendSource});if(result){setReportConflict(false);setReview({});recoveryConflict.current=false;autosaveBlocked.current=false;setAutosaveFailure('')}return result;};
  const applyVoice=async(values:SetVoiceValues):Promise<string|null>=>{
   if(voiceSaving.current||rowBusy||!active||voiceStale||recoveryConflict.current)return english?'This set changed. Close the report and check the current set.':'הסט השתנה. סגרו את הדיווח ובדקו את הסט הנוכחי.';
   voiceSaving.current=true;const next={...draft,...values,weightSource:'manual' as const};editDraft(next);autosaveBlocked.current=true;closeVoice();
   try{if(!await persist(true,next)){autosaveBlocked.current=true;setAutosaveFailure('voice-save');}}catch{autosaveBlocked.current=true;setAutosaveFailure('voice-save');}finally{voiceSaving.current=false;}
   return null;
  };
  const recoveryRevision=useRef('');
  useEffect(()=>{
    if(!recovered||!active||!controller.feed.ownerId)return;
    const mode=draftRecovery(recovered,{ownerId:controller.feed.ownerId,sessionId:active.id,sessionVersion:active.version,exerciseId:item.exerciseId,occurrenceId:planItemKey(item),setIndex:index},{...saved,targetRpe:savedTarget});
    if(mode!=='restore'&&mode!=='conflict')return;
    let cancelled=false;
    queueMicrotask(()=>{
      if(cancelled)return;
      const apply=recoveryRevision.current!==recovered.revision;recoveryRevision.current=recovered.revision;
      recoveryConflict.current=recoveryConflict.current||mode==='conflict';
      if(recoveryConflict.current){autosaveBlocked.current=true;setAutosaveFailure('recovered-conflict');}
      else if(mode==='restore'&&!controller.offline&&apply){autosaveBlocked.current=false;autosaveAttempt.current='';setAutosaveFailure('');}
      if(apply){
        const fields=recoveredSetFields(recovered,fresh);
        typingAmount.current=false;setAmountText('');
        setReview({
          incompleteEffort:recovered.incompleteEffort,
          reviewTarget:recovered.reviewTarget===true&&!saved.done&&needsLoadInputReview(fresh,fields,'targetRpe'),
          reviewWeight:recovered.reviewWeight===true&&draftWeightChanged(saved,fields),
          reviewAmount:recovered.reviewAmount===true&&needsLoadInputReview(fresh,fields,'amount'),
          reviewActual:recovered.reviewActual===true&&fields.actualRpe!==(saved.actualRpe??null)
        });
        const incomplete=recovered.incompleteEffort;
        targetInput.restore(fields.targetRpe,incomplete==='target'||incomplete==='both');
        actualInput.restore(fields.actualRpe,incomplete==='actual'||incomplete==='both');
        setDraft(d=>reconcileManualLoad(saved,{...d,...fields,weightSource:fields.weightSource,done:saved.done}));
      }
    });
    return()=>{cancelled=true;};
  },[recovered,active,controller.feed.ownerId,item,index,saved,savedTarget,controller.offline]);
  // A receipt can move the button between pointerdown and click in WebKit.
  // Pause the debounce and defer an in-flight draft's visual update until the
  // native gesture ends. Only a click can request completion.
  const [savePressed,setSavePressed]=useState(false);
  const pressing=useRef(false),releaseReceipt=useRef<(()=>void)|null>(null);
  // Touch release can precede both the draft response and the native click.
  // Keep the button in place through that gap, including implicit pointerleave.
  const touchClick=useRef<ReturnType<typeof setTimeout>|null>(null);
  const finishTouch=()=>{
    if(touchClick.current===null)return;
    clearTimeout(touchClick.current);
    touchClick.current=null;
    releaseReceipt.current?.();
  };
  const pressSave=()=>{
    if(touchClick.current!==null)clearTimeout(touchClick.current);
    touchClick.current=null;
    pressing.current=true;setSavePressed(true);
  };
  const releaseSave=(event?:{type:string;pointerType?:string})=>{
    if(!pressing.current)return;
    pressing.current=false;setSavePressed(false);
    if(event?.type==='pointerup'&&event.pointerType==='touch'){
      // A canceled or missing click must only release the draft, never save a set.
      touchClick.current=setTimeout(finishTouch,450);
    }else if(releaseReceipt.current)setTimeout(releaseReceipt.current,100);
  };
  const beforeDraftDisplay=()=>{
    if(!pressing.current&&touchClick.current===null)return;
    return new Promise<void>(resolve=>{
      const release=()=>{
        clearTimeout(deadline);
        if(releaseReceipt.current===release)releaseReceipt.current=null;
        resolve();
      };
      // Never strand the workout lock if the release event is lost.
      const deadline=setTimeout(release,2500);
      releaseReceipt.current=release;
    });
  };
  useEffect(()=>()=>{finishTouch();releaseReceipt.current?.();},[]);
  const autosaveAction=active&&!holdReport&&!saveBlocked&&!reviewPending?setAutosaveAction(item,index,draft,{enabled:adjustNext,step:outgoingStep,trendSource}):null;
  const autosaveSignature=active&&autosaveAction?JSON.stringify([active.id,autosaveAction]):'';
  // The press guard handles a debounce that hasn't fired yet. Once the draft
  // is in flight, accept one explicit completion for this exact row and values.
  const [draftWrite,setDraftWrite]=useState<{key:string;requested:boolean;version:number|null}|null>(null);
  const draftKey=()=>JSON.stringify([controller.feed.ownerId,active?.id,planItemKey(item),item.exerciseId,index,
    draft.weight,draft.amount,draft.actualRpe,draft.targetRpe,draft.painDuring,draft.weightSource]);
  const sameWrite=!saveBlocked&&!!draftWrite&&draftWrite.key===draftKey()&&!saved.done&&!pendingSync&&!discarding&&
    !voiceOpen&&!recoveryConflict.current&&controller.auth==='ready';
  const canRequest=sameWrite&&!draftWrite.requested&&draftWrite.version===null;
  const completeSet=()=>{
    finishTouch();
    if(saveBlocked)return;
    if(canRequest){
      setDraftWrite(current=>current===draftWrite?{...current,requested:true}:current);
      return;
    }
    if(entryBusy||draftWrite?.requested)return;
    // A touch completion can precede blur. Commit the same draft to the
    // device and the queue so its interrupted revision can be retired.
    if(review.reviewActual&&needsLoadCheck(draft))return persist(true,editActual(null,false));
    return saved.done&&!dirty?setEditingCompleted(false):persist(true);
  };
  useEffect(()=>{
    if(!draftWrite?.requested||draftWrite.version===null||rowBusy)return;
    setDraftWrite(null);
    // Use this render's controller, with the version acknowledged by the server.
    if(sameWrite&&!dirty&&active?.version===draftWrite.version&&!pendingWorkout)void persist(true);
  },[draftWrite,rowBusy,sameWrite,dirty,active,controller,persist]);
  useEffect(()=>{
    if(!dirty){autosaveAttempt.current='';return;}
    if(savePressed||draftWrite||autosaveBlocked.current||voiceOpen||voiceSaving.current||!active||rowBusy||controller.offline||!!pendingWorkout||controller.auth!=='ready'||!autosaveAction||autosaveAttempt.current===autosaveSignature)return;
    const timer=setTimeout(()=>{
      const key=draftKey();
      if(!saved.done)setDraftWrite({key,requested:false,version:null});
      void controller.patch(autosaveAction,()=>{autosaveAttempt.current=autosaveSignature;setAutosaveFailure('')},beforeDraftDisplay).then(result=>{
        // The server can accept a new target or rep count while holding the
        // previous weight. Only reconcile the automatic draft we submitted.
        if(result&&!saved.done&&draft.weightSource==='automatic'&&draft.actualRpe==null){
          const confirmed=result.items.find(i=>planItemKey(i)===planItemKey(item)&&i.exerciseId===item.exerciseId)?.results[index];
          if(confirmed&&!confirmed.done&&draftWeightChanged(draft,confirmed)){
            setDraft(current=>current.weightSource==='automatic'&&current.weight===draft.weight&&current.amount===draft.amount&&
              current.targetRpe===draft.targetRpe&&current.actualRpe==null
              ?{...current,weight:confirmed.weight,weightSource:confirmed.weightSource}:current);
          }
        }
        if(!result&&autosaveAttempt.current===autosaveSignature){autosaveBlocked.current=true;setAutosaveFailure(autosaveSignature);}
        if(!saved.done)setDraftWrite(current=>current?.key===key&&current.requested&&result?{...current,version:result.version}:null);
      });
    },900);
    return()=>clearTimeout(timer);
  },[dirty,active,controller,rowBusy,voiceOpen,savePressed,draftWrite,autosaveAction,autosaveSignature]);

  const compactSaved=saved.done&&(pendingSync||!dirty&&!editingCompleted&&!recovered);
  // Equipment choices are tab-local. Match the guide's saved load only for
  // a clean readback. Edits and explicit increments still use the live model.
  const next=item.results[index+1];
  // Losing connectivity does not invalidate this pair. A queued edit to
  // either row, however, may differ from the last server acknowledgement.
  const showSavedLoad=saved.done&&!dirty&&!recovered&&!pendingSync
    &&!loadOptions.outgoing.stepSelected&&outgoingStep===0&&suggestion.weight!==null
    &&next?.weightSource==='automatic'&&next.weight!==null&&next.weight!==suggestion.weight&&!queuedAt(index+1)
    &&pendingSetLoadStatus(item,index+1,loadContext,{...next,targetRpe:targetRpeForSet(item,index+1)}).state==='automatic';
  const displaySuggestion=showSavedLoad?{...suggestion,weight:next.weight}:suggestion;
  const loadLabel=!showSavedLoad?undefined:syncBlocked
    ?(english?'Last saved automatic load for next set':'משקל אוטומטי אחרון שנשמר לסט הבא')
    :(english?'Saved automatic load for next set':'משקל אוטומטי שנשמר לסט הבא');
  const previousText=previousPerformanceText(previous,item,displayUnit,english);
  const compactUpcoming=!pendingSync&&focusMode&&!saved.done&&!dirty&&!recovered&&!upcomingOpen&&firstIncomplete>=0&&index>firstIncomplete;
  const entryId=active?workoutSetAnchor(active.id,item,index)+'-entry':undefined;
  useEffect(()=>{
   if(!compactSaved||rowBusy||!focusWasInEntry.current)return;
   focusWasInEntry.current=false;
   if(document.activeElement===document.body||entryBody.current?.contains(document.activeElement))editButton.current?.focus({preventScroll:true});
  },[compactSaved,rowBusy]);
  return <Localize><div id={active?workoutSetAnchor(active.id,item,index):undefined} tabIndex={-1} aria-label={`סט ${index+1} של ${item.name}`} className={`set-line smart-set-line ${saved.done?'done':''} ${isNext?'next-pending-set':''}`}>
   {saved.done&&<div className="completed-set-summary" data-completed-summary>
    <div><strong data-no-translate>{english?'Set':'סט'} {index+1} · {serverConflict?(english?'On server':'בשרת'):pendingSync?(english?'Saved on device — pending sync':'נשמר במכשיר — ממתין לסנכרון'):(english?'Saved':'נשמר')}</strong><p><bdi dir="ltr">{saved.weight!=null?`${number(fromKg(saved.weight,displayUnit))} ${displayUnit}${item.load?.basis==='per-side'?' לכל צד':''} × `:''}{saved.amount??'—'} {unitLabels[item.unit]}</bdi></p><small>{effortTarget({...item,targetRpe:savedTarget})} · {effortName(item.effortScale)} בפועל: {effortValue(saved.actualRpe,item.effortScale)??'—'}</small>{saved.painDuring!=null&&<p className={saved.painDuring>0?'care-error':'care-muted'}>כאב שדווח בסט: <bdi>{saved.painDuring}/10</bdi></p>}</div>
    <button type="button" ref={editButton} className="set-edit" aria-expanded={!compactSaved} aria-controls={entryId} disabled={rowBusy||dirty||!!recovered} onClick={()=>setEditingCompleted(v=>!v)}>{compactSaved?'עריכת סט':'סגירת העריכה'}</button>
    {compactSaved&&!pendingSync&&<><NextSetCalculation item={item} index={index} suggestion={displaySuggestion} loadLabel={loadLabel} expanded={suggestion.calculatedWeight===null}/>{pending&&<button type="button" className="button secondary set-next" disabled={rowBusy||hasOtherDraft} onClick={()=>revealWorkoutTarget(pending.anchor)}>{pending.kind==='set'?'לסט הבא':'להמשך האימון'}</button>}</>}
   </div>}
   {pendingSync&&!saved.done&&<p data-no-translate role="status" className="care-muted">{serverConflict?(english?'Review the local entry before syncing':'יש לבדוק את העריכה במכשיר לפני סנכרון'):english?'Saved on device — pending sync':'נשמר במכשיר — ממתין לסנכרון'}</p>}{compactUpcoming&&<div className="dc-upcoming-set" data-no-translate><div><strong>{english?'Set':'סט'} {index+1}</strong><small>{english?'Coming up':'בהמשך האימון'}</small></div><button type="button" className="set-edit" aria-expanded={false} aria-controls={entryId} onClick={()=>setUpcomingOpen(true)}>{english?'Open set':'פתיחת סט'}</button></div>}
   {/* A refreshed row may become compact while its report still needs review. */}
   {voiceOpen&&<SetVoiceInput anchor={workoutSetAnchor(active.id,item,index)} stale={voiceStale} onPendingChange={onVoicePending} english={english} index={index} name={item.name} unit={item.unit} displayUnit={displayUnit} perSide={item.load?.basis==='per-side'} scale={item.effortScale} busy={rowBusy} checkingSession={controller.resumeStatus==='checking'} onClose={closeVoice} onApply={applyVoice}/>}
   <div className="set-entry-body" id={entryId} ref={entryBody} hidden={compactSaved||compactUpcoming} onFocusCapture={()=>{focusWasInEntry.current=true;}} onBlurCapture={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))focusWasInEntry.current=false;}}>
   {isNext&&<strong className="next-set-badge">הסט הבא לביצוע</strong>}
   {editingAutomatic&&!stalePreview&&<div className="dc-pending-load" data-no-translate data-load-state="editing" role="status">
    {review.reviewAmount
     ?(english?'Check the rep count before using this load.':'יש לבדוק את מספר החזרות לפני שימוש במשקל הזה.')
     :(english?'Check the effort target before using this load.':'יש לבדוק את יעד המאמץ לפני שימוש במשקל הזה.')}
   </div>}
   {pendingLoad&&<PendingSetLoad assessment={pendingLoad} deviceOnly={syncBlocked} disabled={entryBusy||hasOtherDraft||!!recovered&&!stalePreview} onRefresh={refreshPendingLoad}/>}
   {deload&&<TrainingDeload signal={deload} scale={item.effortScale}/>}
   {opening&&<SessionOpeningLoad trend={opening} scale={item.effortScale} disabled={entryBusy||hasOtherDraft||!!recovered||controller.auth!=='ready'} onApply={()=>{if(!active||dirty||hasOtherDraft||recovered||entryBusy)return;const fresh=sessionOpeningLoad(item,active,controller.feed.history);if(fresh.weight!==null&&fresh.weight===opening.weight)editDraft({...draft,weight:fresh.weight,weightSource:'manual'});}}/>}
   {previousText&&<p className="set-previous-performance" data-no-translate>
     {english?'Previous performance':'ביצוע קודם'} <bdi dir="ltr">{previousText}</bdi>
   </p>}
   <div className="set-check">{saved.done&&<Check size={20} aria-label="בוצע"/>}<span>סט {index+1}{item.setReps?.[index]&&` · ${item.setReps[index].min}${item.setReps[index].max!==item.setReps[index].min?'–'+item.setReps[index].max:''}`} · {effortTarget({...item,targetRpe:targetRpeForSet(item,index)})}</span></div>
   {isNext&&!saved.done&&<div data-no-translate className="care-actions"><button type="button" data-set-voice-open className="button secondary" disabled={voicePending||effortBlocked||entryBusy||!!recovered||controller.auth!=='ready'} onClick={()=>setVoiceSnapshot(snapshot)}><Mic size={18}/>{english?'Voice report':'דיווח קולי'}</button></div>}
   <div className="smart-set-fields" onFocus={e=>{if(e.target instanceof HTMLInputElement&&e.target.type!=='range')e.target.select();}} onKeyDown={e=>{if(e.key!=='Enter'||e.nativeEvent.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!(e.target instanceof HTMLInputElement))return;const fields=Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input:not(:disabled):not([type=range])')),position=fields.indexOf(e.target);if(position<0)return;e.preventDefault();
     // A disabled save button cannot receive focus and trigger blur on Done.
     if(position===fields.length-1&&actualInput.blocked){actualInput.blur();return;}
     (fields[position+1]??entryBody.current?.querySelector<HTMLButtonElement>('.set-save'))?.focus();}}><label><span>{displayUnit}{item.load?.basis==='per-side'?' · לכל צד':''}</span><input aria-label={`משקל בסט ${index+1} של ${item.name}`} type="text" inputMode="decimal" enterKeyHint="next" dir="ltr" autoComplete="off"
     value={weightInput.value} disabled={entryBusy} aria-invalid={weightInvalid}
     aria-describedby={showWeightHint&&entryId?entryId+'-weight-error':undefined}
     onChange={e=>weightInput.edit(e.target.value)} onBlur={finishWeightEdit}/>
    {showWeightHint&&<small id={entryId?entryId+'-weight-error':undefined} data-no-translate role={weightInvalid?'alert':undefined}>
     {!String(weightInput.value).trim()
       ?english?'Enter the weight. Use 0 for no added weight.':'יש להזין משקל. אם אין תוספת משקל, הזינו 0.'
       :weightInput.ambiguousComma?loadCommaHint(english):english?'Enter a valid weight, e.g. 82.5 or 82,5.':'יש להזין משקל תקין, למשל 82.5 או 82,5.'}</small>}</label><div className="repetition-entry"><label><span>{unitLabels[item.unit]}</span><input aria-label={`${unitLabels[item.unit]} בסט ${index+1} של ${item.name}`} type="text" inputMode="numeric" enterKeyHint="next" dir="ltr" autoComplete="off"
     value={draft.amount??amountText} disabled={entryBusy} aria-invalid={amountInvalid}
     aria-describedby={amountInvalid&&entryId?entryId+'-amount-error':undefined}
     onChange={e=>changeAmount(parseSetAmount(e.target.value,amountMax),true,e.target.value)} onBlur={finishAmountEdit}/></label>
    {amountInvalid&&<small id={entryId?entryId+'-amount-error':undefined} data-no-translate role="alert">{amountError}</small>}
    {item.unit==='reps'&&<SetValueSlider label={`חזרות בסט ${index+1} · מחוון`} labelEn={`Reps set ${index+1} slider`} value={draft.amount} min={1} max={35} disabled={entryBusy} onChange={amount=>changeAmount(amount,false)}/>}</div><EffortInput slider target scale={item.effortScale} value={draft.targetRpe} entry={targetInput} onChange={targetInput.select} disabled={entryBusy||targetLocked} ariaLabel={`${effortName(item.effortScale)} יעד בסט ${index+1} של ${item.name}`}/><EffortInput slider enterKeyHint="done" scale={item.effortScale} value={draft.actualRpe} entry={actualInput} onChange={actualInput.select} disabled={entryBusy} ariaLabel={`${effortName(item.effortScale)} בסט ${index+1} של ${item.name}`}/></div>
   {painRelevant&&painControl}
   <button className={`set-save ${saved.done&&!dirty?'saved':''}`}
    onPointerDown={e=>{if(e.isPrimary&&e.button===0)pressSave();}}
    onPointerUp={releaseSave} onPointerCancel={releaseSave} onPointerLeave={releaseSave}
    onKeyDown={e=>{if(e.key===' ')pressSave();}}
    onKeyUp={releaseSave} onBlur={releaseSave}
    onClick={completeSet} disabled={saveBlocked||!!draftWrite?.requested||(entryBusy&&!canRequest)} aria-busy={rowBusy}>{rowBusy&&<LoaderCircle className="spin" size={16} aria-hidden="true"/>}{saved.done?(dirty?'שמירת שינוי':'סגירת העריכה'):'סיום סט'}</button>
   {!effortBlocked&&(supportsLoad||painWarning)&&<div className="smart-set-metrics" aria-live="polite">{supportsLoad&&<span>e1RM: <strong dir="ltr">{estimate===null?'—':number(fromKg(estimate,displayUnit))+' '+displayUnit}</strong></span>}{painWarning&&<span className="care-error">דווח כאב — פנו לצוות</span>}</div>}
   {confirmLoad&&<div className="care-actions" data-no-translate>
    <p className="unsaved-note" role="status">{!confirmPainLoad
     ?(english?'The previous estimate no longer applies. Confirm or edit the weight you used.'
       :'האומדן הקודם כבר לא מתאים. אשרו או תקנו את המשקל שביצעתם.')
     :english?'Pain reported. The set is pending. Confirm the weight you used or edit the weight field.'
     :'דווח כאב. הסט ממתין לשמירה. אשרו את המשקל שביצעתם או תקנו אותו בשדה המשקל.'}</p>
    <button type="button" className="button secondary" data-confirm-performed-load disabled={entryBusy}
     onClick={()=>editDraft({...draft,weightSource:'manual'})}>
     {english?'I used':'ביצעתי עם'} <bdi dir="ltr">{weightInput.value} {displayUnit}</bdi>
    </button>
   </div>}
   {dirty&&!confirmLoad&&<p className="unsaved-note" role="status">{missingWeight?<span data-no-translate>{english?'Complete the weight entry before saving.':'יש להשלים את המשקל לפני השמירה.'}</span>:amountInvalid?<span data-no-translate>{english?'Correct the amount before saving.':'יש לתקן את הכמות לפני השמירה.'}</span>:effortBlocked?<span data-no-translate>{english?'Complete the effort entry to save this set.':'יש להשלים את ערך המאמץ כדי לשמור את הסט.'}</span>:controller.offline||pendingWorkout?<span data-no-translate>
      {saved.done
       ?english?'Save the change on this device to sync it when connected.':'לחצו על ״שמירת שינוי״ כדי לשמור את התיקון במכשיר ולסנכרן אותו כשהחיבור זמין.'
       :english?'Edits have not reached the server. Finish the set to queue it on this device if storage is available.':'העריכה טרם הגיעה לשרת. לחצו סיום סט כדי להכניס אותו לתור במכשיר אם האחסון זמין.'}
    </span>:holdReport&&autosaveFailure!=='recovered-conflict'?<span data-no-translate>
      {english?'The set changed on the server. Saved effort':'הסט השתנה בשרת. המאמץ שנשמר'} <bdi dir="ltr">{effortName(item.effortScale)} {effortValue(saved.actualRpe??null,item.effortScale)??'—'}</bdi> · <bdi dir="ltr">{saved.weight==null?'—':number(fromKg(saved.weight,displayUnit))} {displayUnit} × {saved.amount??'—'}</bdi> {english?item.unit:unitLabels[item.unit]}
      {draft.targetRpe!==savedTarget&&<> · {english?'Saved target':'יעד שנשמר'} <bdi dir="ltr">{effortName(item.effortScale)} {effortValue(savedTarget,item.effortScale)??'—'}</bdi></>}
      {(draft.painDuring??null)!==(saved.painDuring??null)&&<> · {english?'Saved pain':'כאב שנשמר'} <bdi dir="ltr">{saved.painDuring??(english?'Not reported':'לא דווח')}</bdi></>}.{' '}
      {english?'Review the set before saving manually.':'בדקו את פרטי הסט לפני שמירה ידנית.'}
    </span>:autosaveFailure==='recovered-conflict'?'שוחזרה עריכה מהמכשיר, אך הביצוע בשרת השתנה. בדקו את הערכים ושמרו ידנית או בטלו את השחזור.':autosaveFailure?'השמירה האוטומטית לא אושרה. השינויים נשארו במסך; בדקו ושמרו ידנית.':rowBusy?'שומר שינויים…':review.reviewTarget?<span data-no-translate>{english?'Check the effort target before saving.':'בדקו את יעד המאמץ לפני השמירה.'}</span>:review.reviewActual?<span data-no-translate>{english?'Check the actual effort before saving.':'בדקו את המאמץ בפועל לפני השמירה.'}</span>:review.reviewAmount?<span data-no-translate>{english?'Check the recorded amount before saving.':'בדקו את הכמות שדווחה לפני השמירה.'}</span>:review.reviewWeight?<span data-no-translate>{english?'Check the weight before saving.':'בדקו את המשקל לפני השמירה.'}</span>:'השינויים נשמרים אוטומטית. עד לאישור השמירה אפשר לשמור ידנית.'}</p>}
   {restoreEffort('target')}
   {restoreEffort('actual')}
   {checkInputs&&<div className="care-actions" data-no-translate>
    <button type="button" className="button secondary" data-check-load-inputs disabled={entryBusy}
     onClick={()=>setReview({...review,inputsChecked:true})}>
     {english?'Check load for':'בדיקת משקל עבור'} {draft.amount} {english?'reps':'חזרות'} · {english?'target':'יעד'} <bdi dir="ltr">{effortName(item.effortScale)} {effortValue(draft.targetRpe,item.effortScale)??'—'}</bdi>
    </button>
   </div>}
   {dirty&&recovered&&<>{controller.isDraftUnstored?.(recovered)
     ?<p className="care-error" role="status" data-unstored-draft data-no-translate>{english?'The latest edit is only on this screen. Check and save it before leaving.':'העריכה האחרונה מופיעה רק במסך הזה. בדקו ושמרו אותה לפני היציאה.'}</p>
     :<p className="care-muted">שוחזרו ערכים שטרם אושרו בשרת מהמכשיר הזה.</p>}<button type="button" className="button secondary" disabled={rowBusy} onClick={async()=>{if(discarding)return;setDiscarding(true);try{if(await controller.discardSetDraft?.(item,index)){const fresh=controller.currentSetSnapshot?.(item,index);if(!fresh)return;recoveryConflict.current=false;autosaveBlocked.current=false;setAutosaveFailure('');setReview({});targetInput.restore(fresh.targetRpe,false);actualInput.restore(fresh.actualRpe,false);setReportConflict(false);setDraft(fresh);}}finally{setDiscarding(false);}}}>ביטול השחזור וטעינת הערכים מהשרת</button></>}
   {estimateReady&&<NextSetCalculation item={item} index={index} suggestion={displaySuggestion} loadLabel={loadLabel} expanded={saved.done||draft.actualRpe!=null||painRelevant} preview={!saved.done||dirty} actualRpe={draft.actualRpe} targetRpe={draft.targetRpe} sourceWeight={draft.weight}/>}
   <details className="smart-set-options"><summary>אפשרויות סט · כאב וסרטון</summary><div className="care-grid">{!painRelevant&&painControl}</div><button type="button" className="text-button set-video-button" onClick={()=>setVideoOpen(true)}>סרטון לסט</button>
   {supportsLoad&&index+1<item.results.length&&<><label className="care-check"><Checkbox className="dc-checkbox" checked={autoNextLoad} onCheckedChange={v=>update({enabled:v===true})} disabled={entryBusy}/><span>עדכון אוטומטי של משקל הסט הבא</span></label><CareSelect
     label={mixedUnits?stepLabel:`${stepLabel} (${displayUnit})`}
     value={selectedStep} disabled={entryBusy}
     onChange={v=>{if(v!==selectedStep)update({step:Number(v),stepUnit:displayUnit,stepSelected:true});}}
     options={[
      {value:'0',label:'ללא עיגול לציוד'},
      ...(mixedUnits?[{value:selectedStep,label:selectedStep}]:[]),
      ...loadSteps.map(n=>({value:String(n),label:mixedUnits?n+' '+displayUnit:String(n)}))
     ]}/>{estimateReady&&!syncBlocked&&suggestion.weight!==null&&!item.results[index+1].done&&<button className="button secondary" disabled={rowBusy||!saved.done||dirty||hasOtherDraft||item.results[index+1].weight===suggestion.weight} onClick={()=>controller.patch({action:'nextLoad',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:index,step:outgoingStep})}>החלת משקל מותאם לציוד: {number(fromKg(suggestion.weight,displayUnit))} {displayUnit}</button>}{hasOtherDraft&&<span className="care-muted">שמרו תחילה את השינויים בסטים האחרים</span>}</>}
   {saved.done&&<button type="button" className="text-button danger-text" disabled={rowBusy||dirty} onClick={()=>persist(false)}>ביטול סימון בוצע</button>}
   <a className="text-button" href="#learn?article=doctorcoach">איך DoctorCoach עובד</a></details>
   </div>
   {anatomy3dLabEnabled&&active&&controller.feed.ownerId&&<SetLiftReview owner={controller.feed.ownerId} session={active.id} item={item} index={index}/>}
   <Dialog open={videoOpen} onOpenChange={setVideoOpen}><DialogContent className="dc-dialog feedback-dialog" dir="rtl"><DialogTitle>סרטון סט {index+1} · {item.name}</DialogTitle><DialogDescription>העלאת סרטון אישי למשוב הצוות.</DialogDescription>{videoOpen&&controller.feed.active&&<VideoWorkspace kind="review" exerciseId={item.exerciseId} context={{exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:index,sessionId:controller.feed.active.id}}/>}</DialogContent></Dialog></div></Localize>;
}

// One in-memory draft per owner-keyed workspace. Only the dialog needs each
// keystroke. The workout subscribes to identity changes for its leave guard.
function createSummaryStore(){
  let current:FinishDraft|null=null;
  const listeners=new Set<()=>void>();
  return {
    read:()=>current,
    sessionId:()=>current?.sessionId??null,
    subscribe(listener:()=>void){
      listeners.add(listener);
      return ()=>{listeners.delete(listener);};
    },
    write(next:FinishDraft|null){
      current=next;
      listeners.forEach(listener=>listener());
    }
  };
}
type SummaryStore=ReturnType<typeof createSummaryStore>;
type FinishDialogProps=Omit<Parameters<typeof ControlledFinishDialog>[0],'draft'|'onDraft'>;
function FinishWorkoutDialog({store,...props}:FinishDialogProps&{store:SummaryStore}){
  const draft=useSyncExternalStore(store.subscribe,store.read,store.read);
  return <ControlledFinishDialog {...props} draft={draft} onDraft={store.write}/>;
}
function RecoveredSummary({store,completed,onDismiss}:{store:SummaryStore;completed:boolean;onDismiss:()=>void}){
  const draft=useSyncExternalStore(store.subscribe,store.read,store.read);
  return draft&&<UnsentSummary draft={draft} completed={completed} onDismiss={onDismiss}/>;
}
export function WorkoutWorkspace(props:WorkspaceProps&{blocked?:boolean;guideAvailable?:boolean;postContext?:NextWorkoutContext;onDraftChange?:(dirty:boolean)=>void}){return <OwnedWorkoutWorkspace key={props.controller.feed.ownerId??'unverified'} {...props}/>;}
function OwnedWorkoutWorkspace({controller,go,blocked:medicalHold=false,guideAvailable=false,postContext,onDraftChange}:WorkspaceProps&{blocked?:boolean;guideAvailable?:boolean;postContext?:NextWorkoutContext;onDraftChange?:(dirty:boolean)=>void}) {
  // All drafts block writes to their row. Pain also suspends estimates across exercises.
  const [dirtySets,setDirtySets]=useState<Map<string,DraftKind>>(()=>new Map());
  // A refresh can move the guide to another row. Keep the report on its
  // original set without lifting the transcript into shared workout state.
  const [voiceAnchor,setVoiceAnchor]=useState<string|null>(null);
  const voicePending=voiceAnchor!==null;
  const hasSetEdits=dirtySets.size>0||voicePending;
  const [focusMode,setFocusMode]=useState(true);
  const {language}=useLanguage();
  const english=language==='en';
 const [painDrafts,setPainDrafts]=useState<Record<string,boolean>>({});const painDirty=Object.values(painDrafts).some(Boolean);
  // The owner-keyed workspace survives a foreground refresh. Keep drafts
  // in memory here so a new active session never inherits the previous form.
  const [summaryStore]=useState(createSummaryStore);
  const summaryId=useSyncExternalStore(summaryStore.subscribe,summaryStore.sessionId,summaryStore.sessionId);
  const dirty=hasSetEdits||painDirty||!!summaryId&&!controller.finishReview;
  useEffect(()=>{onDraftChange?.(dirty);return()=>onDraftChange?.(false)},[dirty,onDraftChange]);
  const reportDirty=useCallback((key:string,dirty:boolean,pain=false,independent=false)=>setDirtySets(old=>{
    const kind=pain?'pain':independent?'independent':'estimate';
    if(old.get(key)===(dirty?kind:undefined))return old;
    const next=new Map(old);
    if(dirty)next.set(key,kind);
    else next.delete(key);
    return next;
  }),[]);
  useEffect(()=>{if(!dirty)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty]);
  const paused=controller.workoutAccessPaused;
  const blocked=medicalHold||paused;
  const serverSession=controller.feed.active;
  const session=useMemo(()=>!paused&&controller.queuedSets?.length
    ?localWorkoutView(serverSession,controller.feed.ownerId,controller.queuedSets)
    :serverSession,[paused,serverSession,controller.feed.ownerId,controller.queuedSets]);
  const previousSet=useMemo(()=>session&&!blocked
    ?previousSetLookup(session,controller.feed.history)
    :()=>null,[session,blocked,controller.feed.history]);
  const syncPending=!!controller.queuedSets?.some(q=>q.sessionId===serverSession?.id),syncBlocked=!!controller.offline||syncPending; const [finishId,setFinishId]=useState<string|null>(null);const finish=finishId===session?.id;const [cancel,setCancel]=useState<string|null>(null);const [cancelFailed,setCancelFailed]=useState(false);const [savedSession,setSavedSession]=useState<TrainingSession|null>(null);const [firstSaved,setFirstSaved]=useState(false);
  const {optionsForSet,temporary:temporaryLoadOptions}=useSetLoadOptions(session,controller.feed.ownerId);
  useEffect(()=>controller.dismissFinishReview,[controller.dismissFinishReview]);
  if(controller.finishReview)return <FinishReview review={controller.finishReview} go={go} onDismiss={()=>{summaryStore.write(null);setFinishId(null);controller.dismissFinishReview();}}/>;
  if(savedSession)return <SavedWorkout session={savedSession} controller={controller} go={go} firstWorkout={firstSaved} postContext={postContext}/>;
  if(summaryId&&summaryId!==session?.id&&controller.auth==='ready'&&controller.feed.ownerId){
    const completed=controller.feed.history.some(s=>s.id===summaryId&&s.status==='completed');
    return <RecoveredSummary store={summaryStore} completed={completed} onDismiss={()=>{summaryStore.write(null);setFinishId(null);}}/>;
  }
  if(!session&&blocked)return <Localize><div className="panel care-empty"><h2>פתיחת אימון מושהית עד לבירור רפואי</h2><button className="button primary" onClick={()=>go('messages')}>להודעות לצוות</button></div></Localize>;
  if(!session)return <Localize>{<div className="panel compact-empty"><WorkoutSyncStatus controller={controller}/><Dumbbell size={34}/><h1>מוכנים לאימון?</h1><p>התוכנית מוכנה? התחילו אימון וסמנו כל סט שביצעתם.</p><StartButton controller={controller} go={go}/><button className="text-button" onClick={()=>go('plan')}>חזרה לתוכנית</button></div>}</Localize>;
  const {percentage,allComplete,cardioPlanned,cardioCompleted}=workoutProgress(session);
  const cancelDrafts=cancelFailed?controller.finishDrafts:undefined;
  const pendingPainReview=session.items.some(item=>controller.exerciseReview?.(item)==='pain');
  // A conflicting edit stays out of the displayed server results. Its pain
  // report must still hold estimates until that edit is resolved.
  const queuedPain=controller.queuedSets?.some(q=>q.ownerId===controller.feed.ownerId&&
    q.sessionId===session.id&&(q.desired.painDuring??0)>0);
  const hasDraftPain=pendingPainReview||queuedPain||[...dirtySets.values()].includes('pain');
  const hasEarlierDraft=(item:SessionExercise,index:number)=>needsLoadReview(controller,item)||dirtySets.size>0&&
    item.results.some((_,n)=>n<index&&dirtySets.has(planItemKey(item)+':'+n));
  const guideReady=guideAvailable&&!controller.storageRetry&&controller.auth==='ready'&&!syncBlocked&&!!controller.feed.ownerId;
  const currentTarget=workoutGuideState(session).target;
  const incoming=guideReady&&currentTarget?.kind==='set'&&currentTarget.index>0
    ?optionsForSet(currentTarget.item,currentTarget.index).incoming:undefined;
  const selectedStepKg=incoming?.stepSelected?toKg(incoming.step,incoming.stepUnit):undefined;
  return <Localize>{<div className="workout-workspace"><div className="workspace-heading"><div><span className="eyebrow">האימון הפעיל · {formatDate(session.startedAt,language)}{session.planMode==='coached'&&session.items[0]&&` · ${workoutDayLabel(workoutDayId(session.items[0]))}`}</span><h1>עוד סט, עוד צעד</h1>{!paused&&<p>אפשר להמשיך מהמקום שבו עצרתם. חיווי השמירה מציג אם העריכות האחרונות אושרו בחשבון.</p>}</div><span data-save-state={controller.busy?'saving':controller.storageRetry||syncBlocked||dirty?'pending':'saved'} className={`save-state ${controller.busy?'saving':''}`} role="status">
      {controller.busy?<><LoaderCircle size={16} className="spin"/>שומרים…</>
       :controller.checkingFinish?<><Clock3 size={16}/><span data-no-translate>{english?'Summary not confirmed':'שמירת הסיכום לא אושרה'}</span></>
       :controller.storageRetry?<><Clock3 size={16}/><span data-no-translate>{english?'Device changes not verified':'השינויים במכשיר טרם נבדקו'}</span></>
       :syncBlocked?<><Clock3 size={16}/><span data-no-translate>{english?'Device only — not synced':'במכשיר בלבד — טרם סונכרן'}</span></>
       :hasSetEdits||painDirty?<><Clock3 size={16}/>יש עריכות שטרם אושרו</>
       :summaryId?<><Clock3 size={16}/><span data-no-translate>{english?'Workout summary not sent':'סיכום האימון טרם נשלח'}</span></>
       :<><Check size={16}/>הביצוע השמור מוצג</>}
    </span></div>
    <WorkoutSyncStatus controller={controller}/>
    {temporaryLoadOptions&&<p role="status" className="care-muted" data-no-translate>{english?'Load settings may not be saved in this tab. Check autofill and equipment steps before continuing.':'ייתכן שהגדרות המשקל לא נשמרו בלשונית. בדקו את העדכון האוטומטי ואת מדרגות המשקל לפני ההמשך.'}</p>}
    {!blocked&&(guideReady?<FirstWorkoutGuide selectedStepKg={selectedStepKg} key={controller.feed.ownerId+':'+session.id} ownerId={controller.feed.ownerId!} session={session} history={controller.feed.history} completedWorkouts={controller.feed.stats.total} busy={controller.busy} dirty={hasSetEdits||painDirty||pendingPainReview||!!currentTarget&&needsLoadReview(controller,currentTarget.item)} painAvailable={anatomy3dLabEnabled} exerciseName={item=>english?(byId.get(item.exerciseId)?.en??item.name):item.name}/>:<NextWorkoutSet session={session} busy={controller.busy}/>)}<details className="workout-context-disclosure" open={(session.before??0)>0}><summary>כאב ומוכנות באימון</summary><WorkoutContext session={session}/></details><div className="workout-summary">{session.plannedSets>0&&<div><strong dir="ltr">{session.completedSets}<small> / {session.plannedSets}</small></strong><span>סטים שבוצעו</span></div>}{cardioPlanned>0&&<p data-no-translate>{cardioProgressLabel({cardioCompleted,cardioPlanned},language)}</p>}<Progress value={percentage} className="dc-progress" aria-label="התקדמות האימון"/><span>{percentage}%</span></div>
    {!blocked&&<div className="dc-workout-view" data-no-translate><div><strong>{english?'Workout view':'תצוגת האימון'}</strong><small>{focusMode?(english?'One upcoming set at a time':'מתמקדים בסט הבא בכל תרגיל'):(english?'All pending sets are open':'כל הסטים שטרם בוצעו פתוחים')}</small></div><div className="dc-workout-view-options" role="group" aria-label={english?'Workout view':'תצוגת האימון'}><button type="button" aria-pressed={focusMode} onClick={()=>setFocusMode(true)}>{english?'Focused':'ממוקד'}</button><button type="button" aria-pressed={!focusMode} onClick={()=>setFocusMode(false)}>{english?'All sets':'כל הסטים'}</button></div></div>}
    <div className="workout-layout"><div className="workout-exercises">{blocked?<div className="panel care-form">{medicalHold?<><h2>האימון מושהה לבירור רפואי</h2><p>אפשר לשמור את הסטים שכבר נשמרו או לבטל את האימון. שינויים שלא נשמרו לא ייכללו בסיכום.</p></>:<h2 data-no-translate>{english?'Confirmed by the server':cardioPlanned?'ביצועים שאושרו בשרת':'סטים שאושרו בשרת'}</h2>}{session.items.map(item=><p key={planItemKey(item)}>{item.name}: {item.cardio?<span data-no-translate>{item.cardioResult?.status==='completed'?(english?'Cardio completed':'האירובי הושלם'):(english?'Cardio incomplete':'האירובי לא הושלם')}</span>:<>{item.results.filter(result=>result.done).length} / {item.sets} סטים נשמרו</>}</p>)}</div>:<WorkoutSections items={session.items}>{(item,i)=>item.cardio?<div id={workoutExerciseAnchor(session.id,item)} tabIndex={-1} data-workout-current={currentTarget?.item===item?'true':undefined} key={session.id+':'+planItemKey(item)}><CardioWorkoutPlayer session={session} item={item} controller={controller} blocked={blocked}/><ExerciseAnatomyLinks exerciseId={item.exerciseId} includePainLink={false}/><WorkoutPainReport anchorId={workoutToolAnchor(session.id,item,'pain')} controller={controller} context={painContextForSession(session,item,'during')} onDirty={dirty=>setPainDrafts(old=>old[planItemKey(item)]===dirty?old:{...old,[planItemKey(item)]:dirty})}/><SessionFlexibility item={item} controller={controller} hasDraft={hasSetEdits}/></div>:<ExerciseDisclosure className="panel session-exercise" anchorId={workoutExerciseAnchor(session.id,item)} key={session.id+':'+planItemKey(item)} title={item.name} number={i+1} initialOpen={currentTarget?.item===item} currentWorkoutTarget={currentTarget?.item===item} summary={<WorkoutPrescription item={item} symbol={byId.get(item.exerciseId)?.symbol} completed={item.results.filter(r=>r.done).length}/>}><div className="session-exercise-heading"><div><p>{session.planMode==='coached'&&`${workoutDayLabel(workoutDayId(item))} · `}בתוכנית: {prescription(item.prescription??item)}</p></div>{(controller.access?.canBuild||(session.planMode==='coached'&&!!item.approvedSubstitutions?.length))&&<SmartExerciseSwap item={item} controller={controller} hasDraft={hasSetEdits||painDirty||syncBlocked}/>}<span className="set-count">{item.results.filter(r=>r.done).length}/{item.sets}</span></div><details id={workoutToolAnchor(session.id,item,'demo')} tabIndex={-1} className="workout-exercise-settings"><summary data-no-translate>{english?"Exercise video & settings":"סרטון הדגמה והגדרות תרגיל"}</summary><WorkoutDemo key={item.exerciseId} exerciseId={item.exerciseId}/><EffortScaleSelect value={item.effortScale} disabled={controller.busy||hasSetEdits} onChange={effortScale=>{void controller.patch({action:'effortScale',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,effortScale});}}/><TempoDetails item={item}/><CustomExerciseInstructions item={item}/>{item.notes&&<p className="session-notes">{item.notes}</p>}<LoadUnitPicker/></details>{item.load?.basis==='per-side'&&<p className="care-muted">המשקל נמדד לכל צד. לא מחושב משקל כולל, e1RM או עומס מומלץ.</p>}<WorkoutPainReport anchorId={workoutToolAnchor(session.id,item,'pain')} controller={controller} context={painContextForSession(session,item,'during')} onDirty={dirty=>setPainDrafts(old=>old[planItemKey(item)]===dirty?old:{...old,[planItemKey(item)]:dirty})}/><WarmupSets sessionId={session.id} item={item} onSave={controller.patch} disabled={controller.busy} onDraftChange={reportDirty}/><h4 className="working-set-heading">{workoutSection(item)==='main'?'סטי עבודה':'ביצוע פעילות ההכנה'}</h4><div className="set-list">{item.results.map((_,index)=><SetLine active={session} pending={currentTarget} previous={previousSet(item,index)} loadOptions={optionsForSet(item,index)} key={`${session.id}-${item.exerciseId}-${index}`} item={item} index={index} controller={controller} focusMode={focusMode} onDirty={reportDirty} voicePending={voicePending} onVoicePending={setVoiceAnchor} hasDraftPain={hasDraftPain} hasEarlierDraft={hasEarlierDraft(item,index)} nextDraft={dirtySets.get(planItemKey(item)+':'+(index+1))} hasOtherDraft={[...dirtySets.keys()].some(k=>k!==planItemKey(item)+':'+index)}/>)}</div><ExerciseJumpLinks session={session} item={item} busy={controller.busy}/><div className="workout-exercise-extras care-stack"><SessionFlexibility item={item} controller={controller} hasDraft={hasSetEdits}/><ExerciseAnatomyLinks exerciseId={item.exerciseId} includePainLink={false}/></div></ExerciseDisclosure>}</WorkoutSections>}</div><aside className="workout-sidebar"><RestTimer sessionId={session.id}/><div id="workout-finish-card" tabIndex={-1} className="panel finish-card"><CircleCheck size={26}/><h3>{allComplete?(cardioPlanned?'כל הפעילויות הושלמו':'כל הסטים סומנו'):'מסיימים להיום?'}</h3><p>{allComplete?'אפשר לסכם את האימון ולשמור בהיסטוריה.':cardioPlanned?<span data-no-translate>{english?'You can save a partial workout. Only completed sets and cardio activities count.':'אפשר לשמור אימון חלקי. רק סטים ופעילויות אירובי שהושלמו ייספרו.'}</span>:'אפשר לשמור גם אימון חלקי. רק הסטים שסומנו ייספרו כביצוע.'}</p><button className="button primary wide" disabled={syncBlocked||(!session.completedSets&&!session.items.some(i=>i.cardioResult?.status==='completed'))||controller.busy||(!blocked&&hasSetEdits)} onClick={()=>{if(!painDirty||window.confirm(document.documentElement.lang==='en'?'This pain report is not confirmed saved. Continue to the workout summary?':'יש דיווח כאב שטרם נשמר. להמשיך לסיכום האימון?'))setFinishId(session.id);}}>סיום ושמירת אימון</button>
    {!blocked&&voiceAnchor&&<div data-no-translate>
      <p className="unsaved-note" role="status">{english?'Confirm or close the voice report before finishing or cancelling this workout.':'לפני סיום האימון או ביטולו יש לאשר או לסגור את הדיווח הקולי.'}</p>
      <button type="button" className="button secondary" data-resume-voice onClick={()=>revealWorkoutTarget(voiceAnchor)}>{english?'Return to voice report':'חזרה לדיווח הקולי'}</button>
    </div>}
    {!blocked&&!voicePending&&dirtySets.size>0&&<p className="unsaved-note" role="status">יש שינויים בערכים שטרם נשמרו. לחצו ״שמירת שינוי״ בסטים שערכּתם לפני סיום האימון.</p>}<button className="text-button danger-text" disabled={controller.busy||syncBlocked||voicePending} onClick={()=>{setCancelFailed(false);setCancel(session.id)}}>ביטול האימון</button></div></aside></div>
    {<FinishWorkoutDialog key={session.id} open={finish} store={summaryStore} blocked={blocked} controller={controller} session={session} onClose={()=>setFinishId(null)} onSaved={saved=>{summaryStore.write(null);onDraftChange?.(false);setFinishId(null);setFirstSaved(controller.auth==='ready'&&!!controller.feed.ownerId&&controller.feed.stats.total===0);setSavedSession(saved);}}/>}
    <AlertDialog open={cancel===session.id} onOpenChange={open=>{if(!controller.busy&&!open)setCancel(null)}}>
      <AlertDialogContent className="dc-dialog" dir={english?'ltr':'rtl'} style={{maxHeight:'calc(100dvh - 32px)',overflowY:'auto'}} data-no-translate>
        <AlertDialogTitle>{english?'Cancel the active workout?':'לבטל את האימון הפעיל?'}</AlertDialogTitle>
        <AlertDialogDescription>{english?'This workout will be marked as cancelled and excluded from your workout history. Your plan will stay available.':'האימון יסומן כמבוטל ולא ייכלל בהיסטוריית האימונים שבוצעו. התוכנית האישית שלך תישאר זמינה.'}</AlertDialogDescription>
        {summaryId&&<p data-no-translate>{english?'Cancelling will also discard your unsent workout summary.':'ביטול האימון ימחק גם את טיוטת הסיכום שלא נשלחה.'}</p>}
        {syncBlocked?<p role="alert" className="care-error">{english?'Return to the workout and sync your sets before cancelling.':'חזרו לאימון וסנכרנו את הסטים לפני הביטול.'}</p>
         :cancelDrafts?.length?<p role="alert" className="care-error">{english?'This device has a set edit that has not synced. Cancelling will discard it.':'במכשיר יש עריכת סט שטרם סונכרנה. ביטול האימון ימחק אותה.'}</p>
         :cancelFailed&&<p role="alert" className="care-error">{english?'Cancellation was not confirmed. Check your connection and device storage, then retry.':'לא התקבל אישור לביטול. בדקו את החיבור ואת האחסון במכשיר ונסו שוב.'}</p>}
        <div className="dialog-actions">
          <AlertDialogCancel className="button secondary" disabled={controller.busy} data-review-set-edits
            onClick={()=>{if(cancelDrafts?.length&&!syncBlocked)void controller.refresh();}}>
            {cancelDrafts?.length&&!syncBlocked?(english?'Return and check for edits':'חזרה לאימון ובדיקת העריכות'):(english?'Continue workout':'להמשיך באימון')}
          </AlertDialogCancel>
          <button type="button" className="button danger" disabled={controller.busy||syncBlocked||voicePending} onClick={async()=>{
            if(cancelDrafts?.length&&!window.confirm(english?'Discard the local set edits and cancel this workout?':'למחוק את עריכות הסט המקומיות ולבטל את האימון?'))return;
            const result=await controller.patch({action:'cancel'},undefined,undefined,cancelDrafts);
            if(result?.status==='cancelled'){summaryStore.write(null);onDraftChange?.(false);setCancel(null);go('plan');}
            else setCancelFailed(true);
          }}>{english?'Cancel workout':'ביטול אימון'}</button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  </div>}</Localize>;
}

