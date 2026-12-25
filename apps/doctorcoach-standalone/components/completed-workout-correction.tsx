'use client';
import {normalizeSetDecimal,parseSetAmount} from '../lib/set-decimal';
import {useRef,useState} from 'react';
import type {TrainingController} from '../hooks/use-training';
import {canCorrectCompletedSet,matchesCompletedSetCorrection,type CompletedSetCorrection} from '../lib/completed-workout-corrections';
import {canonicalEffort,effortName,effortValue,isRecordedRpe} from '../lib/effort';
import {fromKg,hasAmbiguousLoadComma,loadCommaHint,toKg} from '../lib/load-units';
import {unitMax,type TrainingSession,type SessionExercise} from '../lib/training';
import {useLanguage} from './language-provider';

type Draft={editing?:boolean;snapshot:TrainingSession;itemIndex:number;setIndex:number;amount:string;weight:string;effort:string;originalWeight:string};
type Controller=Pick<TrainingController,'auth'|'busy'|'access'|'correctCompletedSet'|'refresh'>;
function draftFor(snapshot:TrainingSession,itemIndex:number,setIndex:number):Draft {
 const item=snapshot.items[itemIndex],set=item.results[setIndex],weight=set.weight==null?'':String(fromKg(set.weight,item.load?.sourceUnit??'kg'));
 return {snapshot,itemIndex,setIndex,amount:set.amount==null?'':String(set.amount),weight,originalWeight:weight,effort:String(effortValue(set.actualRpe,item.effortScale)??'')};
}

const correctable=(session:TrainingSession,item:SessionExercise,index:number)=>!!item.occurrenceId&&canCorrectCompletedSet(session,item,index);

// Follow a newer feed only until the first input or submission. Never rebase
// typed values or retry an unconfirmed request against a different version.
function displayedDraft(opened:Draft|null,session:TrainingSession):Draft|null {
 if(!opened||opened.snapshot.id!==session.id)return null;
 if(opened.editing||session.version<=opened.snapshot.version)return opened;
 const selected=opened.snapshot.items[opened.itemIndex];
 const matches=session.items.filter(item=>item.occurrenceId===selected.occurrenceId&&item.exerciseId===selected.exerciseId);
 if(matches.length!==1||!correctable(session,matches[0],opened.setIndex))return null;
 return draftFor(session,session.items.indexOf(matches[0]),opened.setIndex);
}

/** Explicit historical corrections never share active-workout autosave or apply load recommendations. */
export function CompletedWorkoutCorrection({session,controller}:{session:TrainingSession;controller:Controller}) {
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const [opened,setDraft]=useState<Draft|null>(null),[saving,setSaving]=useState(false),[conflict,setConflict]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState<CompletedSetCorrection|'reloaded'|null>(null);
 const weightInput=useRef<HTMLInputElement>(null);
 const lock=useRef(false),blocked=useRef(false),identities=useRef(new Map<string,string>());
 const eligible=session.items.some(item=>item.results.some((_,index)=>correctable(session,item,index)));
 if(controller.auth!=='ready'||!controller.access?.canStart||!eligible)return null;
 // A refresh may advance the session for an unrelated set or follow-up.
 const confirmed=receipt&&receipt!=='reloaded'&&receipt.sessionId===session.id?receipt:null;
 const changed=confirmed&&session.version>confirmed.version&&!matchesCompletedSetCorrection(session,confirmed);
 let message='';
 if(receipt==='reloaded')message=t('האימון נטען מחדש והעריכה שלא נשמרה בוטלה. פתחו שוב לתיקון.','The workout was reloaded and unsaved edits were discarded. Reopen to correct it.');
 else if(changed)message=t('הסט השתנה לאחר התיקון. פתחו שוב את הסט כדי לבדוק את הערכים העדכניים.','This set changed after your correction. Reopen the set to check the latest values.');
 else if(confirmed)message=t('התיקון נשמר בהיסטוריית האימון.','The correction was saved in workout history.');
 const draft=displayedDraft(opened,session);
 const snapshot=draft?.snapshot??session,item=draft?snapshot.items[draft.itemIndex]:null,unit=item?.load?.sourceUnit??'kg',disabled=saving||controller.busy;
 // Compare raw inputs against the opened snapshot, including cleared fields.
 const original=draft&&draftFor(snapshot,draft.itemIndex,draft.setIndex);
 const dirty=!!(draft&&original&&(draft.amount!==original.amount||draft.weight!==original.weight||draft.effort!==original.effort));
 const ambiguousWeight=!!draft&&hasAmbiguousLoadComma(draft.weight,unit);
 const selectionLocked=disabled||conflict||dirty;
 const select=(itemIndex:number,setIndex:number)=>{
  if(lock.current||blocked.current||selectionLocked)return;
  const selected=snapshot.items[itemIndex];
  if(!selected||!correctable(snapshot,selected,setIndex))return;
  setDraft(draftFor(snapshot,itemIndex,setIndex));
  setError('');
 };
 const edit=(patch:Pick<Partial<Draft>,'amount'|'weight'|'effort'>)=>{
  if(lock.current||controller.busy||!draft)return;
  if(patch.weight!==undefined&&ambiguousWeight&&!conflict)setError('');
  setDraft(old=>old?{...(old===opened?draft:old),...patch,editing:true}:old);
 };
 const open=()=>{
  if(lock.current||controller.busy||blocked.current)return;
  let itemIndex=session.items.findIndex(candidate=>candidate.results.some((_,index)=>correctable(session,candidate,index)));
  let setIndex=session.items[itemIndex].results.findIndex((_,index)=>correctable(session,session.items[itemIndex],index));
  if(changed){
   const index=session.items.findIndex(i=>i.occurrenceId===confirmed.occurrenceId&&i.exerciseId===confirmed.exerciseId);
   if(index>=0&&correctable(session,session.items[index],confirmed.setIndex)){
    itemIndex=index;
    setIndex=confirmed.setIndex;
   }
  }
  setDraft(draftFor(session,itemIndex,setIndex));setError('');setReceipt(null);
 };
 const save=async()=>{
  if(!draft||!item?.occurrenceId||lock.current||controller.busy||blocked.current||controller.auth!=='ready'||!controller.access?.canStart)return;
  if(ambiguousWeight){
   setError(loadCommaHint(en));
   weightInput.current?.focus();
   return;
  }
  const amount=parseSetAmount(draft.amount,unitMax.reps),load=normalizeSetDecimal(draft.weight),effort=normalizeSetDecimal(draft.effort);
  // Keep the original kg when only the decimal separator changed in a lb display.
  const weight=!load?null:load===draft.originalWeight?item.results[draft.setIndex].weight:toKg(Number(load),unit);
  const actualRpe=effort===null?null:canonicalEffort(effort,item.effortScale);
  if(amount===null||
     weight===null||!Number.isFinite(weight)||weight<0||weight>1000||
     effort===null||(effort!==''&&!isRecordedRpe(actualRpe))){
   setError(t('בדקו חזרות (1–100), משקל (0–1000 ק״ג) ומאמץ במדרגות של חצי. מאמץ לא ידוע אפשר להשאיר ריק.','Check repetitions (1–100), weight (0–1000 kg) and effort in half steps. Leave unknown effort blank.'));return;
  }
  const values={sessionId:snapshot.id,version:snapshot.version,exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:draft.setIndex,amount,weight,actualRpe},key=JSON.stringify(values);
  let requestId=identities.current.get(key);if(!requestId){requestId=crypto.randomUUID();identities.current.set(key,requestId);}
  const payload:CompletedSetCorrection={...values,requestId};
  setDraft({...draft,editing:true});
  lock.current=true;setSaving(true);setError('');setReceipt(null);
  const failure=(cause:Error&{status?:number})=>{
   if(cause.status===409){blocked.current=true;setConflict(true);setError(t('האימון השתנה מאז פתיחת העורך. העריכה נשמרה על המסך. טענו מחדש לפני תיקון נוסף.','This workout changed after the editor opened. Your edits remain on screen. Reload before another correction.'));}
   else setError(cause.status===401||cause.status===403?t('אין כרגע הרשאה לשמור את התיקון. התחברו ובדקו את הגישה.','You cannot save this correction right now. Sign in and check your access.'):t('התיקון לא אושר כשמור. הערכים נשארו בעורך; אפשר לנסות שוב.','The correction was not confirmed as saved. Your values remain in the editor; you can retry.'));
  };
  try {const saved=await controller.correctCompletedSet(payload,failure);if(saved){setDraft(null);setReceipt({...payload,version:saved.version});}else if(!blocked.current)setError(old=>old||t('השמירה לא אושרה. הערכים נשארו בעורך; אפשר לנסות שוב.','Saving was not confirmed. Your values remain in the editor; you can retry.'));}
  catch(cause){failure(cause as Error&{status?:number});}
  finally{lock.current=false;setSaving(false);}
 };
 const reload=async()=>{
  if(lock.current||controller.busy)return;
  lock.current=true;setSaving(true);
  try {if(await controller.refresh()){setDraft(null);blocked.current=false;setConflict(false);setError('');setReceipt('reloaded');}else setError(t('לא ניתן לטעון מחדש כרגע. העריכה נשארה על המסך.','Unable to reload right now. Your edits remain on screen.'));}
  catch{setError(t('לא ניתן לטעון מחדש כרגע. העריכה נשארה על המסך.','Unable to reload right now. Your edits remain on screen.'));}
  finally{lock.current=false;setSaving(false);}
 };
 return <section className="panel care-form completed-workout-correction" dir={en?'ltr':'rtl'} aria-label={t('תיקון ביצוע באימון שהושלם','Correct performance in a completed workout')}>
  {!draft&&<button type="button" className="button secondary" disabled={disabled||conflict} onClick={open}>{t('תיקון סט שתועד','Correct a recorded set')}</button>}
  {draft&&item&&<form className="care-form" onSubmit={event=>{event.preventDefault();return save();}}>
   <h4>{t('תיקון סט שתועד','Correct a recorded set')}</h4>
   <p className="care-muted">{t('התיקון מתועד עם הערכים הקודמים. זמני האימון, התוכנית המקורית ושאר הסטים נשמרים. אין שמירה אוטומטית.','Corrections are audited with the previous values. Workout times, the original prescription and other sets are preserved. Changes save only when you confirm.')}</p>
   <label className="care-field">{t('מופע תרגיל','Exercise occurrence')}<select className="service-select" aria-label={t('מופע תרגיל','Exercise occurrence')} value={item.occurrenceId} disabled={selectionLocked} onChange={event=>{
    const index=snapshot.items.findIndex(i=>i.occurrenceId===event.target.value);
    const selected=snapshot.items[index];
    if(selected)select(index,selected.results.findIndex((_,n)=>correctable(snapshot,selected,n)));
   }}>{snapshot.items.map((candidate,index)=>candidate.results.some((_,n)=>correctable(snapshot,candidate,n))&&<option key={candidate.occurrenceId} value={candidate.occurrenceId}>{index+1}. {candidate.name}</option>)}</select></label>
   <label className="care-field">{t('סט','Set')}<select className="service-select" aria-label={t('סט','Set')} value={draft.setIndex} disabled={selectionLocked} onChange={event=>select(draft.itemIndex,Number(event.target.value))}>{item.results.map((_,index)=>correctable(snapshot,item,index)&&<option value={index} key={index}>{t('סט','Set')} {index+1}</option>)}</select></label>
   {dirty&&!conflict&&<p className="care-muted" data-no-translate>{t('שמרו או בטלו את התיקון לפני מעבר לסט או לתרגיל אחר.','Save or cancel this correction before switching sets or exercises.')}</p>}
   <div className="form-grid">
    <label className="care-field">{t('חזרות','Repetitions')}<input aria-label={t('חזרות','Repetitions')} type="text" dir="ltr" inputMode="numeric" autoComplete="off" aria-invalid={parseSetAmount(draft.amount,unitMax.reps)===null} required value={draft.amount} disabled={disabled} onChange={event=>edit({amount:event.target.value})}/></label>
    <label className="care-field">{t(`משקל (${unit})`,`Weight (${unit})`)}{item.load?.basis==='per-side'&&t(' · לכל צד',' · per side')}<input ref={weightInput} aria-invalid={ambiguousWeight} aria-label={t(`משקל (${unit})`,`Weight (${unit})`)} type="text" dir="ltr" inputMode="decimal" autoComplete="off" required value={draft.weight} disabled={disabled} onChange={event=>edit({weight:event.target.value})}/></label>
    <label className="care-field">{effortName(item.effortScale)}<input aria-label={effortName(item.effortScale)} type="text" dir="ltr" inputMode="decimal" autoComplete="off" value={draft.effort} disabled={disabled} placeholder={t('לא ידוע','Unknown')} onChange={event=>edit({effort:event.target.value})}/></label>
   </div>
   <div className="care-actions"><button type="submit" className="button primary" disabled={disabled||conflict}>{saving?t('שומרים…','Saving…'):t('שמירת התיקון','Save correction')}</button><button type="button" className="button secondary" disabled={disabled} onClick={()=>{if(!lock.current){setDraft(null);if(!blocked.current)setError('');}}}>{t('ביטול','Cancel')}</button></div>
  </form>}
  {conflict&&<button type="button" className="button secondary" disabled={disabled} onClick={reload}>{t('טעינה מחדש וביטול העריכה','Reload and discard changes')}</button>}
  {error&&<p className="care-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 </section>;
}
