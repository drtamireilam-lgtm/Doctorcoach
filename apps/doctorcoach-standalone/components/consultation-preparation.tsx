'use client';
import {useState,useRef} from 'react';
import {ClipboardList,ArrowUpRight,FileText} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareFeedback,CareGate} from './care-ui';
import {requestId} from '../lib/request-id';
import {appointmentDate} from '../lib/appointments';
import {patientMedicalHref} from '../lib/medical-timeline-navigation';
import {staffClientHref} from '../lib/staff-navigation';
import type {ConsultationPreparation,PreparationContent} from '../lib/consultation-preparation';

export function ConsultationPreparationPanel({appointmentId,clientId,initialOpen=false,embedded=false}:{appointmentId:string;clientId:string;initialOpen?:boolean;embedded?:boolean}){
 const en=useLanguage().language==='en',[loaded,setLoaded]=useState(initialOpen);
 return <details className="consultation-summary-panel" open={initialOpen} data-consultation-preparation={appointmentId} onToggle={e=>{if(e.currentTarget.open)setLoaded(true);}}>
 <summary data-no-translate><ClipboardList size={19} aria-hidden="true"/> {en?'Prepare for the consultation':'הכנה לייעוץ הרפואי'}</summary>
 {loaded&&<PreparationContentView appointmentId={appointmentId} clientId={clientId} embedded={embedded}/>}
 </details>;
}
function PreparationContentView({appointmentId,clientId,embedded}:{appointmentId:string;clientId:string;embedded:boolean}){
 const r=useCareResource<ConsultationPreparation>('/api/consultation-preparation?'+new URLSearchParams({appointment:appointmentId,client:clientId}));
 const d=!r.loading&&!r.error&&r.data?.appointmentId===appointmentId&&r.data.clientId===clientId?r.data:null;
 if(!d)return <CareGate {...r} section="appointments"/>;
 return <PreparationEditor key={d.appointmentId+':'+d.version} d={d} embedded={embedded} onSaved={r.setData} reload={r.reload}/>;
}
function PreparationEditor({d,onSaved,reload,embedded}:{d:ConsultationPreparation;embedded:boolean;onSaved:(value:ConsultationPreparation)=>void;reload:()=>void}){
 const {language}=useLanguage(),en=language==='en',t=(h:string,e:string)=>en?e:h,a=useCareAction();
 const [draft,setDraft]=useState<PreparationContent>(d.content),[selected,setSelected]=useState(''),prior=useRef<{fingerprint:string;id:string}|null>(null);
 const available=[...new Map([...d.availableDocuments,...d.documents].map(f=>[f.id,f])).values()];
 const link=(section:'patient'|'professional'|'documents',id?:string)=>d.isPatient?patientMedicalHref(section,id):staffClientHref(d.clientId,'documents',section==='patient'?'medical-background':section==='documents'?'medical-documents':'medical-recommendations',id);
 const changed=JSON.stringify(draft)!==JSON.stringify(d.content),filled=!!(draft.changes.trim()||draft.questions.trim()||draft.documentIds.length);
 async function save(){
  const fingerprint=JSON.stringify(draft);if(!prior.current||prior.current.fingerprint!==fingerprint)prior.current={fingerprint,id:requestId()};
  const value=await a.run(()=>careRequest<ConsultationPreparation>('/api/consultation-preparation',{appointmentId:d.appointmentId,clientId:d.clientId,version:d.version,requestId:prior.current!.id,confirmed:true,content:draft}),t('העדכון שותף עם הרופא.','Your update was shared with the clinician.'));
  if(value){prior.current=null;onSaved(value);}
 }
 return <section className="care-form consultation-summary-content" data-preparation-content data-no-translate>
  <div className="care-row"><h3>{t('הכנה קצרה למפגש','Quick visit preparation')}</h3><span className="care-pill" data-preparation-status>{d.version?t('הכנה נשלחה','Preparation submitted'):t('טרם נשלחה הכנה','Not submitted')}</span></div>
  <p className="care-muted">{t('אין צורך להזין שוב את הרקע הרפואי שכבר שיתפת בתיק.','No need to re-enter the medical history you have already shared.')}</p>
  {d.submittedAt&&<small>{t('עודכן','Updated')} · {appointmentDate(d.submittedAt,language)} · {t('דיווח המטופל','Patient-reported')}</small>}
  {d.canEdit?<>
   <label className="care-field">{t('מה השתנה מאז המפגש הקודם?','What has changed since the previous visit?')}<textarea data-preparation-changes value={draft.changes} onChange={e=>setDraft(v=>({...v,changes:e.target.value}))} maxLength={2000} rows={3} placeholder={t('עדכון קצר או סיבת הפנייה, אם זו הפגישה הראשונה','A short update, or the reason for your first visit')} disabled={a.busy}/></label>
   <label className="care-field">{t('מה תרצה לשאול במפגש?','What would you like to ask during the visit?')}<textarea data-preparation-questions value={draft.questions} onChange={e=>setDraft(v=>({...v,questions:e.target.value}))} maxLength={2000} rows={3} disabled={a.busy}/></label>
   <label className="care-field">{t('מסמכים מהתיק הקיים (אופציונלי)','Existing medical documents (optional)')}<select data-preparation-document value={selected} onChange={e=>setSelected(e.target.value)} disabled={a.busy||draft.documentIds.length>=5}><option value="">{t('בחירת מסמך','Choose a document')}</option>{available.filter(f=>!draft.documentIds.includes(f.id)).map(f=><option key={f.id} value={f.id} dir="auto">{f.filename}</option>)}</select></label>
   <button type="button" className="button secondary" data-preparation-link disabled={a.busy||!selected||draft.documentIds.length>=5||!available.some(f=>f.id===selected)} onClick={()=>{setDraft(v=>({...v,documentIds:[...v.documentIds,selected]}));setSelected('');}}><FileText size={16}/>{t('שיוך מסמך','Link document')}</button>
   {draft.documentIds.map(id=><div key={id} className="care-row"><span dir="auto">{available.find(f=>f.id===id)?.filename??t('מסמך שאינו זמין','Unavailable document')}</span><button type="button" className="text-button" disabled={a.busy} onClick={()=>setDraft(v=>({...v,documentIds:v.documentIds.filter(x=>x!==id)}))}>{t('הסרת שיוך','Unlink')}</button></div>)}
   <p className="care-muted">{t('השמירה משתפת את העדכון רק עם הרופא המורשה. ניתן לעדכן עד תחילת המפגש. אין זה ערוץ למענה דחוף.','Saving shares this update only with the authorized clinician. You can edit until the visit starts. This is not an urgent-care channel.')}</p>
   <button type="button" data-preparation-share className="button primary" disabled={a.busy||!changed||(!filled&&!d.version)} onClick={()=>void save()}>{t('שמירה ושיתוף עם הרופא','Save and share with clinician')}</button>
  </>:d.version?<><div><strong>{t('מה השתנה','What changed')}</strong><p className="care-preserve" dir="auto">{d.content.changes||t('לא נמסר עדכון','No update provided')}</p></div><div><strong>{t('שאלות לקראת הייעוץ','Questions for the visit')}</strong><p className="care-preserve" dir="auto">{d.content.questions||t('לא נמסרו שאלות','No questions provided')}</p></div>{d.documents.map(f=><a key={f.id} className="button secondary" href={embedded?'/api/documents/'+encodeURIComponent(f.id)+'?inline=1':link('documents',f.id)} target={embedded?'_blank':undefined} rel={embedded?'noopener noreferrer':undefined}><FileText size={16}/><span dir="auto">{f.filename}</span><ArrowUpRight size={16}/></a>)}</>:<p className="care-muted">{t('טרם שותף עדכון לקראת מפגש זה.','No preparation has been shared for this visit.')}</p>}
  {!embedded&&<div className="care-actions"><a className="button secondary" href={link('patient')}>{t('רקע רפואי ותרופות','Medical background and medications')} <ArrowUpRight size={16}/></a><a className="button secondary" href={link('documents')}>{t('מסמכים ובדיקות','Documents and tests')} <ArrowUpRight size={16}/></a><a className="button secondary" href={link('professional')}>{t('ייעוצים והמלצות קודמים','Previous consultations and recommendations')} <ArrowUpRight size={16}/></a><button type="button" className="text-button" disabled={a.busy} onClick={reload}>{t('רענון','Refresh')}</button></div>}{embedded&&<button type="button" className="text-button" disabled={a.busy} onClick={reload}>{t('רענון הכנת המטופל','Refresh patient preparation')}</button>}
  <CareFeedback {...a}/>
 </section>;
}
