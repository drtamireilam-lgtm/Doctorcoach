'use client';
import type {Appointment} from '../lib/appointments';
import {useLanguage} from './language-provider';
import {patientMedicalHref} from '../lib/medical-timeline-navigation';
import {consultationJourney} from '../lib/appointment-navigation';
export function ConsultationJourney({appointment:a}:{appointment:Appointment}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,j=consultationJourney(a);
 return <section className="care-note care-stack" data-consultation-journey data-no-translate>
  <strong>{t('מסלול הייעוץ שלך','Your consultation journey')}</strong>
  <ol className="care-stack">
   <li>{t('בקשה ומועד','Request and appointment')}: {j.cancelled?t('בוטל / לא התקיים','Cancelled / not attended'):j.scheduled?t('מועד תועד','Time recorded'):t('ממתין לאישור','Awaiting confirmation')}</li>
   <li>{t('תשלום','Payment')}: {j.paid?t('אומת על ידי הצוות','Verified by staff'):j.reported?t('דווח, טרם אומת','Reported, not verified'):j.refunded?t('החזר אומת','Refund verified'):j.refundPending?t('ממתין להחזר','Refund pending'):t('טרם אומת','Not verified')}</li>
   <li>{t('הכנה לפגישה','Visit preparation')}: {j.preparation?t('מלאו את השאלון וצרפו מסמכים לפי הצורך','Complete the questionnaire and attach documents as needed'):t('השאלון זמין לפי מצב המפגש','Questionnaire available when visit status permits')}</li>
   <li>{t('מפגש ומעקב','Visit and follow-up')}: {j.finished?t('המפגש תועד כהסתיים; ניתן לעיין בסיכום ששותף','Visit marked complete; view any shared summary'):t('הסיכום יתפרסם לאחר שיתוף הרופא','Summary available after clinician shares it')}</li>
  </ol>
  {j.preparation&&<a className="button secondary" href={patientMedicalHref('labs')}>{t('פתיחת מרכז הבדיקות','Open lab center')}</a>}
  <small>{t('הסכום הוא המחיר שנשמר בעת הבקשה. דיווח תשלום אינו אישור סליקה.','The amount is the price saved when you requested the visit. A payment report is not payment confirmation.')}</small>
 </section>;
}
