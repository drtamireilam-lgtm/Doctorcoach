'use client';
import {useStaffDraft,useStaffFileSession} from './wellness-account';
import {DocumentRetention} from './document-retention';
import {MedicalLabCenter} from './medical-lab-center';
import {useEffect,useState} from 'react';
import {medicalRecordAnchor} from '../lib/medical-timeline';
import {ClipboardList,HeartPulse,FileText,Stethoscope,Printer} from 'lucide-react';
import {Localize,useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest,CareRequestError} from '../hooks/use-care';
import {CareGate,CareFeedback} from './care-ui';
import {ConsultationActionsInbox} from './consultation-actions-inbox';
import {MedicalDocuments} from './medical-documents';
import type {MedicalPassport} from '../lib/passport-store';
import {asText} from '../lib/intake';
import {translateText} from '../lib/localization';
import {printReport,type PrintSection} from '../lib/print-report';
import {requestId} from '../lib/request-id';
type PassportSection='patient'|'injuries'|'professional'|'documents'|'export'|'labs';
export function MedicalPassportPanel({clientId,expectedOwnerId,onDenied,onEditProfile,documentsOpen=false,initialSection,initialRecordId}:{clientId?:string;expectedOwnerId?:string;onDenied?:()=>void;onEditProfile?:()=>void;documentsOpen?:boolean;initialSection?:PassportSection;initialRecordId?:string}){
 const saveNote=useStaffDraft('note');
 const staff=useStaffFileSession();
 const viewerId=clientId?staff.viewerId:expectedOwnerId;
 const closeFile=clientId?staff.onDenied:onDenied;
 const {language}=useLanguage(),r=useCareResource<MedicalPassport>('/api/passport'+(clientId?'?client='+encodeURIComponent(clientId)+'&expectedViewerId='+encodeURIComponent(viewerId??''):expectedOwnerId?'?expectedOwnerId='+encodeURIComponent(expectedOwnerId):'')),a=useCareAction(),[draft,setDraft]=useState<{value:string;version:number}|null>(null),[note,setNote]=useState(''),[sections,setSections]=useState<string[]>([]),[selected,setSelected]=useState<PassportSection>(initialSection??(documentsOpen?'documents':'patient'));
 const denied=!viewerId||r.status===401||r.status===403||
  (!!r.data&&(r.data.self!==(clientId===undefined)||r.data.clientId!==(clientId??expectedOwnerId)));
 const d=denied?null:r.data;
 useEffect(()=>{if(denied)closeFile?.();},[denied,closeFile]);
 // Refresh must never silently rebase a draft onto another tab's update.
 const stale=!!draft&&draft.version!==d?.version;
 async function saveAllergies(){
  if(!d?.self||stale||r.loading)return;
  try{
   await careRequest('/api/passport',{expectedOwnerId:d.clientId,version:draft?.version??d.version,details:{allergies:draft?.value??d.details?.allergies??''}});
   setDraft(null);
   await r.reload();
  }catch(e){
   if(e instanceof CareRequestError){
    if(e.status===401||e.status===403)onDenied?.();
    if(e.status===409)await r.reload();
   }
   throw e;
  }
 }
 const en=language==='en',label=(he:string,english:string)=>en?english:he;
 // Focus only a record actually present in the authorized passport response.
 useEffect(()=>{if(!d||!initialRecordId||selected!==initialSection)return;
  const type=selected==='documents'&&d.documents.some(f=>f.id===initialRecordId)?'document':selected==='professional'&&d.notes.some(n=>n.id===initialRecordId)?'recommendation':selected==='professional'&&d.reviews.some(n=>n.id===initialRecordId)?'review':selected==='injuries'&&d.episodes.some(e=>e.id===initialRecordId)?'injury':null;
  if(!type)return;const frame=requestAnimationFrame(()=>{const node=document.getElementById(medicalRecordAnchor(type,initialRecordId));node?.focus({preventScroll:true});node?.scrollIntoView({block:'start',behavior:'auto'});});return()=>cancelAnimationFrame(frame);
 },[d?.clientId,!!d,initialRecordId,initialSection,selected]);

 const t=(value:string)=>translateText(value,language),fields=d?[['שם',d.name],['גיל',asText(d.answers.age)],['רקע רפואי',asText(d.answers.medical_history)],['מידע רפואי נוסף',asText(d.answers.medical_history_other)],['תרופות קבועות',asText(d.answers.medications)],['אלרגיות',d.details?.allergies??''],['פציעות קודמות',asText(d.answers.prior_injuries)],['ניתוחים קודמים',asText(d.answers.prior_surgeries)],['מגבלות פעילות',asText(d.answers.professional_restrictions)],['אבחנה שנמסרה בשאלון',asText(d.answers.diagnosis_text)]]:[];
 function exportPdf(){if(!d||!sections.length)return;const content:PrintSection[]=[];
 if(sections.includes('patient'))content.push({title:t('מידע שמסר המשתמש'),rows:fields.filter(([,value])=>value).map(([label,value])=>({label:t(label),value}))});
 if(sections.includes('injuries'))content.push({title:t('פציעות שתועדו בידי המשתמש'),rows:d.episodes.map(e=>({label:e.data.label,value:[e.data.region,e.data.side,e.data.status,e.updatedAt.slice(0,10)].join(' · ')}))});
 if(sections.includes('professional')){content.push({title:t('הנחיות רפואיות שתועדו בידי איש מקצוע'),rows:d.notes.map(n=>({label:n.authorName+' · '+n.createdAt.slice(0,10),value:n.content}))});content.push({title:t('הערכות רפואיות'),rows:d.reviews.filter(r=>r.response).map(r=>({label:(r.reviewer??'')+' · '+r.updatedAt.slice(0,10),value:r.response}))});}
 if(sections.includes('documents'))content.push({title:t('רשימת מסמכים בלבד'),rows:d.documents.map(f=>({label:f.filename,value:f.createdAt.slice(0,10)+' · '+f.uploaderName}))});
 if(!printReport(t('התיק הרפואי הדיגיטלי')+' · '+d.name,content,language))a.setError('הדפדפן חסם את חלון ההדפסה. אפשרו חלונות קופצים ונסו שוב.');
 }
 const navigation=[
  {id:'patient' as const,Icon:ClipboardList,title:label('רקע רפואי','Medical background'),detail:label('מידע שמסר המטופל','Patient-reported information')},
  {id:'professional' as const,Icon:Stethoscope,title:label('המלצות הרופא','Medical recommendations'),detail:label('הנחיות והערכות ששותפו','Shared guidance and assessments'),count:d?d.notes.length+d.reviews.filter(review=>review.response).length:undefined},
  {id:'injuries' as const,Icon:HeartPulse,title:label('פציעות ומגבלות','Injuries and limitations'),detail:label('תיעוד פעיל וקודם','Current and previous records'),count:d?.episodes.length},
  {id:'documents' as const,Icon:FileText,title:label('מסמכים ובדיקות','Documents and tests'),detail:label('קבצים רפואיים פרטיים','Private medical files'),count:d?.documents.length},
  {id:'export' as const,Icon:Printer,title:label('הדפסה / PDF','Print / PDF'),detail:label('בחירת המידע לייצוא','Choose what to export')},
  {id:'labs' as const,Icon:HeartPulse,title:label('מרכז בדיקות','Lab center'),detail:label('תוצאות ומעקב לאורך זמן','Results and follow-up')},
 ];
 return <Localize><section className="panel care-form medical-passport dc-medical-passport">
  <div className="medical-passport-heading"><div><span className="eyebrow">{label('מידע רפואי פרטי','Private medical information')}</span><h2>התיק הרפואי הדיגיטלי</h2><p>{label('הרקע הרפואי, המלצות, פציעות ומסמכים במקום אחד.','Medical background, recommendations, injuries and documents in one place.')}</p></div><button type="button" className="button secondary" onClick={r.reload} disabled={r.loading}>{label('רענון','Refresh')}</button></div>
  {r.error&&<p role="alert">{r.error}</p>}{!d?<CareGate {...r} section="care"/>:<>
   <div className="medical-passport-nav" role="group" aria-label={label('אזורי התיק הרפואי','Medical record sections')}>
    {navigation.map(({id,Icon,title,detail,count})=><button type="button" key={id} data-passport-section={id} aria-pressed={selected===id} onClick={()=>setSelected(id)}><Icon size={22} aria-hidden="true"/><span><strong>{title}</strong><small>{detail}</small></span>{count!==undefined&&<b className="medical-passport-count">{count}</b>}</button>)}
   </div>
   <div className="medical-passport-section" hidden={selected!=='patient'} data-passport-panel="patient"><h3>{navigation[0].title}</h3><p className="care-muted">{label('המידע הבא מבוסס על דיווח המטופל ואינו אבחנה מאומתת.','This information is patient-reported and is not a confirmed diagnosis.')}</p><dl className="medical-background-grid">{fields.map(([field,value])=><div key={field}><dt>{field}</dt><dd data-no-translate>{value||t('לא נמסר')}</dd></div>)}</dl><p className="care-muted">עודכן בשאלון: {d.answersUpdatedAt?.slice(0,10)??'—'}</p>{d.self&&onEditProfile&&<button className="button secondary" onClick={onEditProfile}>עדכון המידע בשאלון המרכזי</button>}{d.self&&<form onSubmit={async e=>{e.preventDefault();if(!stale&&!r.loading)await a.run(saveAllergies,'פרטי האלרגיות נשמרו.');}}>
    <label className="care-field">אלרגיות כפי שנמסרו על ידך<textarea maxLength={2000} disabled={a.busy} readOnly={stale} value={draft?.value??d.details?.allergies??''} onChange={e=>setDraft({value:e.target.value,version:draft?.version??d.version})}/></label>
    {stale&&<div role="alert">
     <p>{label('פרטי האלרגיות עודכנו בחלון אחר. השוו את הטיוטה לרשומה שלמעלה לפני טעינת העדכון.','Allergies changed in another window. Compare your draft with the record above before loading the update.')}</p>
     <button type="button" className="button secondary" onClick={()=>setDraft(null)}>{label('מחיקת הטיוטה וטעינת העדכון','Discard draft and load update')}</button>
    </div>}
    <button type="submit" className="button secondary" disabled={a.busy||r.loading||stale}>שמירת אלרגיות</button>
   </form>}</div>
   <div className="medical-passport-section" hidden={selected!=='professional'} data-passport-panel="professional"><h3>{navigation[1].title}</h3>{selected==='professional'&&<ConsultationActionsInbox clientId={d.clientId} initialAppointmentId={initialSection==='professional'?initialRecordId:undefined}/>}{!d.notes.length&&!d.reviews.length&&<p>{label('טרם תועדו הנחיות רפואיות נוספות מחוץ לסיכומי הייעוץ.','No additional medical guidance outside the consultation summaries.')}</p>}{d.notes.map(n=><article className="medical-record-entry" key={n.id} id={medicalRecordAnchor('recommendation',n.id)} tabIndex={-1}><strong data-no-translate>{n.authorName} · {n.createdAt.slice(0,10)}</strong><p data-no-translate>{n.content}</p></article>)}{d.reviews.map(review=><article className="medical-record-entry" key={review.id} id={medicalRecordAnchor('review',review.id)} tabIndex={-1}><strong data-no-translate>{review.reviewer||label('בקשת בדיקה רפואית','Medical review request')} · {review.updatedAt.slice(0,10)}</strong><p data-no-translate>{review.response||label(review.state==='in_review'?'בבדיקה':'טרם תועד מענה רפואי',review.state==='in_review'?'In review':'No medical response recorded')}</p></article>)}{!d.self&&<form onSubmit={async e=>{e.preventDefault();if(await a.run(()=>saveNote({id:requestId(),clientId:d.clientId,kind:'medical',shared:true,content:note}),'ההנחיה הרפואית נשמרה.')){setNote('');void r.reload();}}}><label className="care-field">הערכה או המלצה רפואית לשיתוף עם המטופל<textarea required maxLength={4000} value={note} onChange={e=>setNote(e.target.value)}/></label><p className="care-muted">{label('השמירה תשתף את ההמלצה עם המטופל בתיק הרפואי.','Saving shares this recommendation with the patient in their medical record.')}</p><button className="button primary" disabled={a.busy}>שמירת הנחיה רפואית</button></form>}</div>
   <div className="medical-passport-section" hidden={selected!=='injuries'} data-passport-panel="injuries"><h3>{navigation[2].title}</h3>{!d.episodes.length?<p>לא תועדו פציעות בתיק.</p>:d.episodes.map(e=><article className="medical-record-entry" key={e.id} id={medicalRecordAnchor('injury',e.id)} tabIndex={-1}><strong data-no-translate>{e.data.label}</strong><p data-no-translate>{[e.data.region,e.data.side,e.data.status,e.updatedAt.slice(0,10)].filter(Boolean).join(' · ')}</p></article>)}</div>
   <div className="medical-passport-section" hidden={selected!=='documents'} data-passport-panel="documents"><h3>{navigation[3].title}</h3><MedicalDocuments key={d.clientId+':'+initialRecordId} initialRecordId={initialSection==='documents'?initialRecordId:undefined} clientId={d.clientId} documents={d.documents} reload={r.reload} canReview={!d.self}/>{d.self&&<DocumentRetention onChanged={()=>{void r.reload();}}/>}</div>
   <div className="medical-passport-section" hidden={selected!=='labs'} data-passport-panel="labs">{selected==='labs'&&viewerId&&<MedicalLabCenter viewerId={viewerId} onDenied={closeFile} key={d.clientId} clientId={d.clientId} onDocuments={()=>setSelected('documents')}/>}</div>
   <div className="medical-passport-section" hidden={selected!=='export'} data-passport-panel="export"><h3>{navigation[4].title}</h3><p>בחרו במפורש מה לכלול. לא מתבצע שיתוף אוטומטי.</p>{[['patient','מידע שמסר המשתמש'],['injuries','פציעות שתועדו בידי המשתמש'],['professional','הנחיות רפואיות שתועדו בידי איש מקצוע'],['documents','רשימת מסמכים בלבד']].map(([key,text])=><label className="care-check" key={key}><input type="checkbox" checked={sections.includes(key)} onChange={e=>setSections(s=>e.target.checked?[...s,key]:s.filter(v=>v!==key))}/>{text}</label>)}<button className="button secondary" disabled={!sections.length} onClick={exportPdf}>הדפסה / שמירה כ־PDF</button></div>
   <p className="note">אבחנה שמסר המשתמש אינה אבחנה מאומתת. צוות האימון אינו מקבל גישה למסמכים הרפואיים.</p>
  </>}<CareFeedback {...a}/></section></Localize>;
}

