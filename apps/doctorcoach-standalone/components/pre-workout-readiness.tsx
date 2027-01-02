'use client';
import {readinessForToday} from '../lib/pre-workout-readiness';
import {Localize,useLanguage} from "../components/language-provider";
import {useState} from 'react';
import {useCareResource} from '../hooks/use-care';
import type {WellnessBundle} from '../lib/wellness';
import {WellnessAccount} from './wellness-account';
import {RecordForm} from './wellness-workspace';

export function PreWorkoutReadiness({ownerId,onBlocked,disabled,onPending}:{ownerId:string;onBlocked:()=>void;disabled:boolean;onPending:(pending:boolean)=>void}){
 const resource=useCareResource<WellnessBundle>('/api/wellness');
 const [editing,setEditing]=useState(false);
 const [saving,setSaving]=useState(false);
 const bundle=resource.data;
 const english=useLanguage().language==='en';
 const record=bundle?readinessForToday(bundle):undefined;
 const incomplete=!!bundle&&record===undefined;
 const edit=(value:boolean)=>{setEditing(value);onPending(value);};
 return <WellnessAccount bundle={bundle} status={resource.status} trainingOwner={ownerId} onBlocked={onBlocked}><Localize>{<section className="care-form" aria-label="מוכנות לפני האימון">
  <h3>איך מגיעים לאימון היום?</h3>
  <p className="care-muted">דיווח יומי אופציונלי על שינה, אנרגיה ועומס. הדיווח השמור של היום יצורף לאימון בעת פתיחתו ויהיה גלוי לצוות המשויך לפי הרשאותיו. עדכון יומי מאוחר יותר לא ישנה את הדיווח שצורף לאימון.</p>
  {resource.loading&&<p role="status">טוענים את הדיווח של היום…</p>}
  {resource.error&&<div><p className="care-error" role="alert">{resource.error}</p><button type="button" className="text-button" disabled={disabled} onClick={resource.reload}>ניסיון טעינה נוסף</button></div>}
  {incomplete&&!resource.loading&&!resource.error&&<div data-no-translate data-readiness-retry>
   <p role="alert" className="care-error">{english?'We couldn’t verify today’s readiness report. Reload it before editing.':'לא ניתן לאמת את דיווח המוכנות של היום. יש לטעון אותו מחדש לפני עריכה.'}</p>
   <button type="button" className="text-button" disabled={disabled} onClick={resource.reload}>{english?'Reload report':'טעינת הדיווח מחדש'}</button>
  </div>}
  {!editing&&bundle&&!incomplete&&<>
   {record?<p data-no-translate data-readiness-saved>{english
    ?<>Saved today · {record.data.sleep} h sleep · Energy {record.data.energy}/10 · Stress {record.data.stress}/10</>
    :<>נשמר היום · {record.data.sleep} שעות שינה · אנרגיה {record.data.energy}/10 · עומס מורגש {record.data.stress}/10</>}</p>:<p className="care-muted">טרם נשמר דיווח מוכנות להיום.</p>}
   <button type="button" className="button secondary" disabled={disabled||resource.loading} onClick={()=>edit(true)}>{record?'עדכון הדיווח של היום':'מילוי דיווח מוכנות'}</button>
  </>}
  {editing&&bundle&&!incomplete&&<>
   <RecordForm key={`${record?.id??bundle.today}-${record?.version??0}`} kind="readiness" record={record??undefined} day={bundle.today} title="מוכנות היום" onBusy={setSaving} onSaved={data=>{resource.setData(data);setSaving(false);edit(false);}}/>
   <p className="care-muted">לפני התחלת האימון שמרו את הדיווח, או סגרו אותו ללא שמירת השינויים.</p>
   <button type="button" className="text-button" disabled={saving} onClick={()=>{edit(false);void resource.reload();}}>ביטול השינויים וטעינת הדיווח השמור</button>
  </>}
 </section>}</Localize></WellnessAccount>;
}
