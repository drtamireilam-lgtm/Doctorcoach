'use client';
import {useLanguage} from './language-provider';
import {useLoadUnit} from './load-unit-picker';
import {fromKg} from '../lib/load-units';
import {effortName,effortValue} from '../lib/effort';
import type {EffortScale} from '../lib/effort';
import type {OpeningLoadTrend,OpeningReason} from '../lib/session-opening-load';
const reasons:Record<OpeningReason,[string,string]>={
 increase:['מאמץ נמוך מהיעד בחזרות המתוכננות בכמה אימונים רצופים.','Repeated easier performance at the prescribed reps.'],
 reduce:['באימון האחרון המאמץ היה גבוה מהיעד או שלא הושגו החזרות.','The last workout was harder than target or repetitions fell short.'],
 hold:['אין בסיס מספיק להעלאה; שומרים על העומס האחרון.','No basis for an increase; keep the last opening load.'],
 insufficient:['רק אימון תואם אחד; לא מציעים העלאה עדיין.','Only one comparable workout; no increase yet.'],
 fatigue:['אנרגיה נמוכה, עומס מורגש גבוה או מאמץ כללי גבוה שדווחו; אין העלאה.','Reported low energy, high stress or high overall effort; no increase.'],
 decline:['נרשמה ירידה במשקל או עלייה במאמץ בהשוואה תואמת; אין העלאה.','Comparable recorded performance declined; no increase.'],
 'high-reps':['בטווח 21–35 חזרות לא מוצעת העלאה בין אימונים.','No increase between workouts at 21–35 repetitions.'],
 'no-history':['אין אימון תואם ב־60 הימים האחרונים.','No matching workout in the last 60 days.'],
 incompatible:['האימון האחרון אינו תואם למינון או חסרים נתוני ביצוע.','Latest workout differs in prescription or has missing performance data.'],
 pain:['דווח כאב או חסר דיווח לפני/אחרי; אין המלצת עומס.','Pain reported or missing pre/post workout pain report; no load recommendation.'],
 ambiguous:['לא ניתן לקבוע את סדר האימונים באופן אמין.','Workout order cannot be determined reliably.'],
 unsupported:['אין נתונים מתאימים להצעת פתיחה.','Opening estimate is not supported for these data.'],
 'rep-range':['מספר החזרות בסט הראשון מחוץ לטווח החזרות בתוכנית. אפשר לבחור משקל ידנית.','The first set is outside the planned rep range. You can enter a weight manually.'],
 'plan-limit':['האומדן מחוץ למעטפת העומס של התוכנית; נדרשת החלטת המאמן.','Estimate outside the prescribed load envelope; coach review required.'],
};
export function SessionOpeningLoad({trend,scale,onApply,disabled=false}:{trend:OpeningLoadTrend;scale?:EffortScale;onApply:()=>void;disabled?:boolean}){
 const en=useLanguage().language==='en',unit=useLoadUnit(),t=(h:string,e:string)=>en?e:h;
 const fmt=(n:number)=>new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:4}).format(n);
 const weight=(n:number)=>fmt(fromKg(n,unit))+' '+unit;
 if(trend.reason==='no-history'||trend.reason==='unsupported')return null;
 return <section data-no-translate className="dc-opening-load" data-opening-reason={trend.reason} aria-label={t('הצעת משקל בין אימונים','Between-workout load estimate')}>
  <strong>{t('משקל פתיחה לפי ההיסטוריה','Opening load from history')}</strong>
  {trend.weight!==null?<><bdi className="dc-opening-number">{weight(trend.weight)} <small>{trend.percent!>0?'+':''}{fmt(trend.percent!)}%</small></bdi><button type="button" className="button secondary" disabled={disabled} onClick={onApply}>{t('בחירת האומדן לסט הראשון','Use estimate for first set')}</button></>:<span>{t('אין המלצה עדכנית','No current estimate')}</span>}
  <small>{reasons[trend.reason][en?1:0]}</small>
  {trend.evidence.length>0&&<details><summary>{t('אימונים תואמים','Comparable workouts')} ({trend.evidence.length})</summary><ul>{trend.evidence.map(e=><li key={e.id}><bdi>{e.day} · {weight(e.weight)} × {e.reps} · {effortName(scale)} {fmt(effortValue(e.actualRpe,scale)!)}</bdi></li>)}</ul></details>}
  {!trend.readinessReported&&<small>{t('לא צורף דיווח מוכנות להיום.','No readiness report attached today.')}</small>}
  <small>{t('אומדן בלבד; אינו משנה את תוכנית המאמן או קובע כשירות לאימון.','Estimate only; does not change the coach’s plan or establish fitness to train.')}</small>
 </section>;
}
