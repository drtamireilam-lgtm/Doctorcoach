'use client';
import {fromKg} from '../lib/load-units';
import {Localize,useLanguage} from './language-provider';
import {WorkoutContext} from './workout-context';
import {effortName,effortValue} from '../lib/effort';
import {targetRpeForSet,type TrainingFeed} from '../lib/training';
import {nextSetLoad} from '../lib/set-load';
import {careDate} from './care-ui';
import {staffSessionAnchor} from '../lib/staff-navigation';
import {NextSetCalculation} from './next-set-calculation';

export function SetPerformance({feed,staffAnchors=false,initialSessionId}:{feed:TrainingFeed;staffAnchors?:boolean;initialSessionId?:string}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const format=new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:4});
 const sessions=[...(feed.active?[feed.active]:[]),...feed.history.slice(0,5),...feed.history.slice(5).filter(s=>s.id===initialSessionId)];
 return <section className="panel care-form" data-no-translate>
  <h2>{t('מאמץ ו־1RM לפי סט','Effort and estimated 1RM by set')}</h2>
  <p>{t('הנתונים שנשמרו מוצגים כאן, כולל האימון הפעיל. לחצו ״רענון התיק״ לקבלת הדיווח האחרון.','Saved sets include the active workout. Refresh the file to see the latest report.')}</p>
  {sessions.map(s=><details key={s.id} id={staffAnchors?staffSessionAnchor(s.id):undefined} tabIndex={staffAnchors?-1:undefined} open={s.status==='active'||s.id===initialSessionId}>
   <summary>{s.status==='active'?t('אימון פעיל','Active workout'):t('אימון שהסתיים','Completed workout')} · {careDate(s.startedAt)}</summary>
   <WorkoutContext session={s}/>
   {s.items.map(item=>{
    const unit=item.load?.sourceUnit??'kg',scale=effortName(item.effortScale);
    const amountLabel=item.unit==='reps'?t('חזרות','reps'):item.unit==='seconds'?t('שניות','seconds'):t('דקות','minutes');
    return <section key={item.occurrenceId??item.exerciseId}>
     <h3><Localize>{item.name}</Localize></h3>
     {item.results.map((set,index)=>{
      if(!set.done)return null;
      const target=effortValue(targetRpeForSet(item,index),item.effortScale);
      const actual=effortValue(set.actualRpe,item.effortScale);
      // The shared calculation excludes assistance, per-side loads and preparation sets.
      const next=nextSetLoad(item,index,s);
      return <div className="review-exercise" key={index}>
       <strong>{t('סט','Set')} {index+1} · {set.amount??'—'} {amountLabel} · <bdi>{set.weight==null?'—':format.format(fromKg(set.weight,unit))+' '+unit}</bdi>{item.load?.basis==='per-side'?t(' לכל צד',' per side'):''}</strong>
       <p>{en?scale+' target':'יעד '+scale} <bdi>{target??'—'}</bdi> · {t('בפועל','Actual')} <bdi>{actual??'—'}</bdi></p>
       <p>{t('כאב במהלך הסט','Pain during the set')} · {set.painDuring==null?t('לא דווח','Not reported'):<bdi>{set.painDuring}/10</bdi>}</p>
       <p>{t('1RM משוער מותאם ','Estimated 1RM adjusted for ')}{scale} · {next.estimate==null?t('לא ניתן לחישוב','Not available'):<bdi>{next.estimate} kg</bdi>}</p>
       {s.status==='active'&&<NextSetCalculation item={item} index={index} suggestion={next}/>}
      </div>;
     })}
    </section>;
   })}
  </details>)}
  {!sessions.length&&<p>{t('עדיין לא נשמרו סטים.','No sets saved yet.')}</p>}
 </section>;
}
