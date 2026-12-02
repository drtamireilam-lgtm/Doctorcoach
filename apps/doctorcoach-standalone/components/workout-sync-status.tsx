'use client';
import {useLanguage} from './language-provider';
import type {TrainingController} from '../hooks/use-training';
import {matchQueuedSet} from '../lib/workout-sync';
import {CloudOff,RefreshCw,Clock3} from 'lucide-react';
export function WorkoutSyncStatus({controller}:{controller:TrainingController}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const entries=(controller.queuedSets??[]).filter(q=>q.ownerId===controller.feed.ownerId),offline=!!controller.offline;
 if(controller.auth!=='ready'||(!entries.length&&!offline))return null;
 const session=controller.feed.active,owner=controller.feed.ownerId;
 const blocked=entries.filter(q=>!owner||matchQueuedSet(q,owner,session)==='conflict'||controller.syncIssue);
 return <section className="panel dc-workout-sync" data-no-translate aria-label={t('סנכרון אימון','Workout sync')}>
  <div className="dc-workout-sync-heading">{offline?<CloudOff size={24}/>:<Clock3 size={24}/>}<div>
   <strong>{offline?t('ללא חיבור — תיעוד במכשיר','Offline — device logging'):t('סטים ממתינים לאישור השרת','Sets waiting for server confirmation')}</strong>
   <p>{entries.length} {t('סטים בתור הסנכרון','sets in the sync queue')}</p>
  </div></div>
  <p>{t('סטים שמסומנים כשמורים במכשיר עדיין אינם בהיסטוריית החשבון. כשהחיבור חוזר נבדוק את הגרסה בשרת ונסנכרן ללא כפילויות. סיום האימון דורש אישור מהשרת.','Sets marked saved on this device are not yet in account history. When the connection returns, the server version is checked and sets are synced without duplicates. Finishing the workout requires server confirmation.')}</p>
  {blocked.length>0&&<div role="alert"><strong>{t('נדרשת בדיקה לפני סנכרון','Review required before sync')}</strong><p>{t('השינוי נשמר במכשיר. אם האימון או הערכים בשרת השתנו, לא נדרוס אותם אוטומטית.','Your changes remain on this device. If the workout or server values changed, they will not be overwritten automatically.')}</p>
   {blocked.map(q=><div className="dc-workout-sync-entry" key={q.key}><div><bdi>{session?.items.find(i=>i.occurrenceId===q.occurrenceId&&i.exerciseId===q.exerciseId)?.name??q.exerciseId}</bdi> · {t('סט','Set')} {q.setIndex+1}<small><bdi>{q.desired.weight} kg · {q.desired.amount} · RPE {q.desired.actualRpe??'—'}</bdi></small></div><button className="button secondary" type="button" disabled={offline||controller.busy} onClick={()=>{if(window.confirm(t('למחוק את הפריט המקומי בלבד? הערכים בשרת לא ישתנו.','Discard this local entry only? Server values will not change.')))void controller.discardQueuedSet(q);}}>{t('הסר מהתור','Discard local entry')}</button></div>)}
  </div>}
  <button className="button secondary" type="button" disabled={controller.busy} onClick={()=>void controller.refresh()}><RefreshCw size={16}/>{t('בדוק חיבור וסנכרן','Check connection and sync')}</button>
 </section>;
}
