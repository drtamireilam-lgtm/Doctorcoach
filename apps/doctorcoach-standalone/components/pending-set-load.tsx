'use client';
import {useLanguage} from './language-provider';
import {useLoadUnit} from './load-unit-picker';
import {fromKg} from '../lib/load-units';
import type {PendingSetLoadAssessment} from '../lib/set-load';

/** Only provenance and a review action. No automatic write is performed here. */
export function PendingSetLoad({assessment,onRefresh,disabled=false,deviceOnly=false}:{deviceOnly?:boolean;assessment:PendingSetLoadAssessment;onRefresh:()=>void;disabled?:boolean}){
 const english=useLanguage().language==='en',unit=useLoadUnit();
 const text:Record<PendingSetLoadAssessment['state'],[string,string]>={
  planned:['משקל התחלתי · טרם הותאם אוטומטית','Initial load · not auto-adjusted'],
  manual:['בחירה ידנית · לא תשתנה אוטומטית','Manual choice · will not change automatically'],
  automatic:['משקל שהותאם אוטומטית · תואם לנתונים הנוכחיים','Auto-adjusted load · compatible with current data'],
  recorded:['מאמץ בפועל הוזן · המשקל נשמר כפי שהוזן','Actual effort entered · your weight is preserved'],
  review:['משקל אוטומטי קודם · אינו המלצה עדכנית','Previous automatic load · not a current recommendation'],
 };
 const weight=assessment.recommendation===null?null:new Intl.NumberFormat(english?'en-GB':'he-IL',{maximumFractionDigits:4}).format(fromKg(assessment.recommendation,unit));
 if(deviceOnly&&(assessment.state==='review'||assessment.state==='automatic'||assessment.state==='planned'&&weight!==null)){
  return <div className="dc-pending-load" data-no-translate data-load-state={assessment.state} data-local-estimate role="status">
   <span>{assessment.state==='planned'
    ?(english?'The field has not been adjusted. Check the load before lifting.':'השדה טרם עודכן. בדקו את המשקל לפני הביצוע.')
    :english?'Previous automatic load in the field. Check before lifting.':'בשדה נשאר המשקל האוטומטי הקודם. בדקו אותו לפני הביצוע.'}</span>
   {weight===null?<small>{english?'No current estimate. Sync and review the load with your coach.':'אין אומדן עדכני. סנכרנו ובדקו את המשקל עם המאמן.'}</small>
    :<small>{english?'Local estimate pending sync':'אומדן מקומי לפני סנכרון'} · <bdi>{weight} {unit}</bdi></small>}
  </div>;
 }
 return <div className="dc-pending-load" data-no-translate data-load-state={assessment.state} role="status">
  <span>{text[assessment.state][english?1:0]}</span>
  {assessment.state==='review'&&<>{weight===null?<small>{english?'No current recommendation. Review the load with your coach before lifting.':'אין המלצה עדכנית. בדקו את המשקל עם המאמן לפני הביצוע.'}</small>:<button type="button" className="button secondary" onClick={onRefresh} disabled={disabled}>{english?'Use updated estimate':'השתמשו באומדן המעודכן'}: <bdi>{weight} {unit}</bdi></button>}</>}
 </div>;
}
