'use client';
import {useLanguage} from './language-provider';
import {useLoadUnit} from './load-unit-picker';
import {fromKg} from '../lib/load-units';
import {effortName,effortValue,type EffortScale} from '../lib/effort';
import type {DeloadSignal} from '../lib/training-deload';

export function TrainingDeload({signal,name,scale}:{signal:DeloadSignal;name?:string;scale?:EffortScale}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,unit=useLoadUnit();
 const fmt=(n:number)=>new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:2}).format(n);
 const weight=(n:number)=>fmt(fromKg(n,unit));
 const effort=(n:number)=>fmt(effortValue(n,scale)!);
 return <section className="dc-opening-load dc-deload" data-no-translate data-deload={signal.kind} aria-label={t('בחינת הורדת עומס','Deload review')} dir={en?'ltr':'rtl'}>
  <strong>{t('כדאי לבחון שבוע קל יותר','Consider a lighter week')}{name&&<> · <bdi>{name}</bdi></>}</strong>
  <span>{signal.kind==='plateau'?t('הביצועים נשארו ללא התקדמות למרות מאמץ חוזר מעל היעד או חוסר בחזרות.','Performance remained unchanged despite repeated above-target effort or rep shortfalls.'):t('נרשמה ירידה חוזרת בביצועים או עלייה במאמץ ללא שיפור בביצוע.','Repeated performance decline or rising effort without performance improvement was recorded.')}</span>
  <small>{t(`4 אימונים תואמים לאורך ${signal.spanDays} ימים. כדאי לשקול עם המאמן שבוע עם פחות סטים מאומצים ו/או משקל נמוך יותר, ואז לבחון שוב את הביצועים.`,`4 comparable workouts across ${signal.spanDays} days. Consider reviewing a week with fewer hard sets and/or lighter loads with your coach, then reassess performance.`)}</small>
  <details><summary>{t('למה הופיעה ההמלצה?','Why this suggestion?')}</summary>
   <small>{t('סטים קשים: מאמץ מעל היעד או פחות חזרות מהמתוכנן.','Hard sets: above-target effort or fewer reps than planned.')}</small>
   <ul>{signal.evidence.map(e=><li key={e.id}><strong><bdi>{e.day}</bdi></strong><span><bdi>{weight(e.minWeight)}{e.maxWeight!==e.minWeight?'–'+weight(e.maxWeight):''} {unit}</bdi> · <bdi>{e.reps}</bdi> {t('חזרות בסך הכול','total reps')}</span><span><bdi>{effortName(scale)} {effort(e.meanRpe)}</bdi> {t('ממוצע','mean')} · <bdi>{e.hardSets}/{e.sets}</bdi> {t('סטים קשים','hard sets')}</span></li>)}</ul>
  </details>
  <small>{t('כלל עזר המבוסס על דיווחים, לא אבחון עייפות או אישור רפואי. התוכנית והמשקלים לא משתנים אוטומטית.','A rule of thumb based on reports, not a fatigue diagnosis or medical clearance. Program and loads are not changed automatically.')}</small>
 </section>;
}
