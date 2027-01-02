'use client';
import {useLoadUnit} from './load-unit-picker';
import {fromKg} from '../lib/load-units';
import {effortName,effortValue} from '../lib/effort';
import {formatDate,unitLabels} from '../lib/training';
import {useLanguage} from './language-provider';
import type {TrainingController} from '../hooks/use-training';
import {queuedSetUnits,matchQueuedSet,serverSetForQueue,type QueuedSet} from '../lib/workout-sync';
import {CloudOff,RefreshCw,Clock3} from 'lucide-react';
export function WorkoutSyncStatus({controller}:{controller:TrainingController}){
 const {language}=useLanguage();
 const displayUnit=useLoadUnit();
 const en=language==='en',t=(h:string,e:string)=>en?e:h;
 const entries=(controller.queuedSets??[]).filter(q=>q.ownerId===controller.feed.ownerId),offline=!!controller.offline;
 const paused=controller.workoutAccessPaused;
 if(controller.auth!=='ready')return null;
 if(!entries.length&&!offline&&!paused&&!controller.storageRetry)return null;
 if(controller.storageRetry&&!offline&&!paused){
  return <section className="panel dc-workout-sync" data-no-translate>
   <p role="alert">{t('לא ניתן לבדוק שינויים שנשמרו במכשיר. נסו שוב לפני המשך האימון.','Could not check changes saved on this device. Retry before continuing your workout.')}</p>
   <button type="button" className="button secondary" data-storage-retry disabled={controller.busy} onClick={()=>void controller.refresh()}>
    <RefreshCw size={16}/>{t('בדיקה חוזרת במכשיר','Retry device storage')}
   </button>
  </section>;
 }
 const session=controller.feed.active,owner=controller.feed.ownerId;
 // A partial replay can change the shared RPE target before later sets
 // are checked. Wait for reconciliation before inferring a new conflict.
 const blocked=controller.syncIssue?entries:offline?[]:
  entries.filter(q=>!owner||matchQueuedSet(q,owner,session)==='conflict');
 return <section className="panel dc-workout-sync" data-no-translate aria-label={t('סנכרון אימון','Workout sync')}>
  {paused?<div data-access-paused role="status">
   <strong>{t('הגישה לאימון הזה השתנתה. העריכה מושהית.','Your access to this workout changed. Editing is paused.')}</strong>
   <p>{entries.some(q=>q.sessionId===session?.id)
    ?t('הסטים שממתינים נשארו במכשיר. לאחר חידוש הגישה בדקו שוב כדי לסנכרן. הסרה מהתור תמחק את העותק המקומי.','Pending sets remain on this device. Recheck after access is restored to sync them. Discarding an entry deletes the local copy.')
    :t('אפשר לסיים עם הסטים שאושרו בשרת או לבטל את האימון.','You can finish with the sets confirmed by the server or cancel this workout.')}</p>
   <button className="button secondary" type="button" disabled={controller.busy} onClick={()=>void controller.refresh()}><RefreshCw size={16}/>{t('בדיקת גישה מחדש','Recheck access')}</button>
  </div>:<>
  <div className="dc-workout-sync-heading">{offline?<CloudOff size={24}/>:<Clock3 size={24}/>}<div>
   <strong>{offline?t('ללא חיבור — תיעוד במכשיר','Offline — device logging'):t('סטים ממתינים לאישור השרת','Sets waiting for server confirmation')}</strong>
   <p>{entries.length} {t('סטים בתור הסנכרון','sets in the sync queue')}</p>
  </div></div>
  <p>{t('סטים שמסומנים כשמורים במכשיר עדיין אינם בהיסטוריית החשבון. כשהחיבור חוזר נבדוק את הגרסה בשרת ונסנכרן ללא כפילויות. סיום האימון דורש אישור מהשרת.','Sets marked saved on this device are not yet in account history. When the connection returns, the server version is checked and sets are synced without duplicates. Finishing the workout requires server confirmation.')}</p>
  </>}
  {blocked.length>0&&<div role="alert"><strong>{t('נדרשת בדיקה לפני סנכרון','Review required before sync')}</strong><p>{t('השינוי נשמר במכשיר. אם האימון או הערכים בשרת השתנו, לא נדרוס אותם אוטומטית.','Your changes remain on this device. If the workout or server values changed, they will not be overwritten automatically.')}</p>
   {blocked.map(q=>{
    // Another device may have finished the queued workout before reconnect.
    // Compare the same session and occurrence without projecting edits onto history.
    const completed=q.sessionId!==session?.id
     ?controller.feed.history?.find(s=>s.id===q.sessionId&&s.status==='completed'):undefined;
    const source=completed??session;
    const server=owner?serverSetForQueue(q,owner,source):null;
    const units=queuedSetUnits(q),scale=units?.effortScale;
    const countUnit=units?(en?units.unit:unitLabels[units.unit]):null;
    const weight=(kg:number|null)=>kg===null?'—':Number(fromKg(kg,displayUnit).toFixed(4))+' '+displayUnit;
    // Do not hide a small correction behind two identical rounded labels.
    const exact=server&&server.fields.weight!==q.desired.weight&&weight(server.fields.weight)===weight(q.desired.weight);
    const values=(fields:QueuedSet['desired'])=><>
     {fields.done?t('הושלם','Complete'):t('לא הושלם','Incomplete')} · <bdi dir="ltr">
      {exact?fields.weight+' kg':weight(fields.weight)}
      {units?.perSide&&' '+t('לכל צד','per side')} × {fields.amount??'—'} {countUnit}
     </bdi>
     {' · '}{t('יעד','Target')} <bdi dir="ltr">{effortName(scale)} {effortValue(fields.targetRpe,scale)??'—'}</bdi>
     {' · '}{t('בפועל','Actual')} <bdi dir="ltr">{effortName(scale)} {effortValue(fields.actualRpe,scale)??'—'}</bdi>
     {fields.weightSource&&<> · {fields.weightSource==='manual'?t('משקל ידני','Manual weight'):t('משקל אוטומטי','Automatic weight')}</>}
     {fields.painDuring!=null&&<> · {t('כאב','Pain')} <bdi>{fields.painDuring}/10</bdi></>}
    </>;
    return <div className="dc-workout-sync-entry" key={q.key}>
     <div>
      {server&&completed&&<small>{t('אימון שהסתיים','Completed workout')} · <bdi>{formatDate(completed.startedAt,language)}</bdi></small>}
      <bdi>{server?.name??q.exerciseId}</bdi> · {t('סט','Set')} {q.setIndex+1}
      <small data-sync-value="device"><strong>{t('במכשיר','On device')}</strong> · {values(q.desired)}</small>
      {server&&owner&&matchQueuedSet(q,owner,source)==='conflict'&&<small data-sync-value="server"><strong>{t('בשרת','On server')}</strong> · {values(server.fields)}</small>}
     </div>
     <button className="button secondary" type="button" disabled={offline||controller.busy} onClick={()=>{if(window.confirm(t('למחוק את הפריט המקומי בלבד? הערכים בשרת לא ישתנו.','Discard this local entry only? Server values will not change.')))void controller.discardQueuedSet(q);}}>{t('הסר מהתור','Discard local entry')}</button></div>;
   })}
  </div>}
  {!paused&&<button className="button secondary" type="button" disabled={controller.busy} onClick={()=>void controller.refresh()}><RefreshCw size={16}/>{t('בדוק חיבור וסנכרן','Check connection and sync')}</button>}
 </section>;
}
