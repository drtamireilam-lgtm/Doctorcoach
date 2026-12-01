'use client';
import {useId,useRef,useState} from 'react';
import {ClipboardList,FileDown,LockKeyhole,CheckCircle2,Mic} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareFeedback,CareGate} from './care-ui';
import {consultationFields,emptyConsultation,consultationFilled,type ConsultationSummary,type ConsultationContent,type ConsultationSnapshot} from '../lib/consultation-summary';
import {requestId} from '../lib/request-id';
import {appointmentDate} from '../lib/appointments';
import {printReport} from '../lib/print-report';
import {ConsultationDictation} from './consultation-dictation';
import type {DictationTarget} from '../lib/consultation-dictation';

export function ConsultationSummaryPanel({appointmentId,clientId,initialOpen=false}:{appointmentId:string;clientId:string;initialOpen?:boolean}){
 const en=useLanguage().language==='en',[loaded,setLoaded]=useState(initialOpen);
 return <details className="consultation-summary-panel" data-consultation-summary={appointmentId} open={initialOpen} onToggle={e=>{if(e.currentTarget.open)setLoaded(true);}}>
  <summary data-no-translate><ClipboardList size={19} aria-hidden="true"/>{en?'Consultation summary':'סיכום ייעוץ רפואי'}</summary>
  {loaded&&<ConsultationSummaryContent appointmentId={appointmentId} clientId={clientId}/>}
 </details>;
}
function ConsultationSummaryContent({appointmentId,clientId}:{appointmentId:string;clientId:string}){
 const {language}=useLanguage(),en=language==='en',t=(he:string,english:string)=>en?english:he;
 const r=useCareResource<ConsultationSummary>('/api/consultation-summary?'+new URLSearchParams({appointment:appointmentId,client:clientId}));
 const d=!r.error&&!r.loading&&r.data?.clientId===clientId&&r.data?.appointment.id===appointmentId?r.data:null;
 const [printError,setPrintError]=useState(false);
 const print=(shared:ConsultationSnapshot)=>{
  if(!d)return;
  const rows=[{label:t('שם המטופל','Patient name'),value:d.appointment.clientName},{label:t('ייעוץ','Consultation'),value:d.appointment.title},{label:t('מועד הייעוץ','Visit date'),value:d.appointment.startsAt?appointmentDate(d.appointment.startsAt,language):t('לא נקבע','Not recorded')},{label:t('רופא','Clinician'),value:shared.authorName},{label:t('מועד השיתוף','Shared on'),value:appointmentDate(shared.createdAt,language)},{label:t('גרסת סיכום','Summary version'),value:String(shared.version)}];
  const details:{label:string;value:string}[]=consultationFields.filter(f=>shared.content[f.key]).map(f=>({label:en?f.en:f.he,value:shared.content[f.key]}));
  if(shared.content.followupDate)details.push({label:t('מועד למעקב הבא','Next follow-up date'),value:shared.content.followupDate});
  setPrintError(!printReport(t('סיכום ייעוץ רפואי','Medical consultation summary'),[{title:t('פרטי הייעוץ','Visit details'),rows},{title:t('סיכום הרופא','Clinician summary'),rows:details}],language,appointmentDate(shared.createdAt,language)));
 };
 if(!d)return <CareGate {...r} section="appointments"/>;
 return <div className="care-stack consultation-summary-content" data-no-translate>
  {d.shared?<section className="consultation-shared-view" data-consultation-shared={d.shared.version}>
   <div className="care-row"><div><span className="document-review-badge reviewed"><CheckCircle2 size={15}/>{t('סיכום ששותף','Shared summary')}</span><h3>{t('סיכום הייעוץ שנשמר','Saved consultation summary')}</h3><small>{d.shared.authorName} · {appointmentDate(d.shared.createdAt,language)} · {t('גרסה','Version')} {d.shared.version}</small></div><button type="button" className="button secondary" data-consultation-print onClick={()=>print(d.shared!)}><FileDown size={17}/>{t('הדפסה / שמירה כ־PDF','Print / Save as PDF')}</button></div>
   <dl className="consultation-summary-fields">{consultationFields.filter(f=>d.shared!.content[f.key]).map(f=><div key={f.key}><dt>{en?f.en:f.he}</dt><dd data-no-translate>{d.shared!.content[f.key]}</dd></div>)}{d.shared.content.followupDate&&<div><dt>{t('מועד למעקב הבא','Next follow-up date')}</dt><dd>{new Intl.DateTimeFormat(en?'en-GB':'he-IL',{dateStyle:'medium',timeZone:'Asia/Jerusalem'}).format(new Date(d.shared.content.followupDate+'T12:00:00Z'))}</dd></div>}</dl>
   {printError&&<p role="alert">{t('הדפדפן חסם את חלון ההדפסה. אפשרו חלונות קופצים ונסו שוב.','The browser blocked the print window. Allow pop-ups and try again.')}</p>}
  </section>:<p className="care-muted" data-consultation-empty>{t('טרם שותף סיכום ייעוץ עם המטופל.','No consultation summary has been shared yet.')}</p>}
  {d.canEdit&&d.editor&&<ConsultationEditor key={d.appointment.id+':'+d.editor.version} d={d} onSaved={r.setData} reload={r.reload}/>}
  {!d.canEdit&&<button type="button" className="text-button" onClick={r.reload}>{t('רענון סיכום','Refresh summary')}</button>}
 </div>;
}
function ConsultationEditor({d,onSaved,reload}:{d:ConsultationSummary;onSaved:(v:ConsultationSummary)=>void;reload:()=>void}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const initial=d.editor!.latest?.content??emptyConsultation(),version=d.editor!.version,[content,setContent]=useState<ConsultationContent>(()=>({...initial})),[confirmed,setConfirmed]=useState(false),a=useCareAction();
 const fieldId=useId();
 const [dictation,setDictation]=useState<DictationTarget|null>(null);
 const prior=useRef<{fingerprint:string;id:string}|null>(null),changed=JSON.stringify(initial)!==JSON.stringify(content),filled=consultationFilled(content),shareChanged=changed||d.editor!.latest?.state!=='shared';
 const edit=(key:keyof ConsultationContent,value:string)=>{setContent(c=>({...c,[key]:value}));setConfirmed(false);prior.current=null;};
 async function save(state:'draft'|'shared'){
  if(a.busy||dictation||state==='shared'&&(!confirmed||!d.canShare||!filled||!shareChanged))return;
  const fingerprint=JSON.stringify({version,state,content});if(prior.current?.fingerprint!==fingerprint)prior.current={fingerprint,id:requestId()};
  const result=await a.run(()=>careRequest<ConsultationSummary>('/api/consultation-summary',{appointmentId:d.appointment.id,clientId:d.clientId,version,state,content,requestId:prior.current!.id,confirmed:state==='shared'&&confirmed}),t('הסיכום נשמר.','Summary saved.'));
  if(result){prior.current=null;setConfirmed(false);onSaved(result);}
 }
 return <section className="panel care-form consultation-summary-editor" data-consultation-editor>
  <div className="care-row"><div><span className="care-pill"><LockKeyhole size={15}/>{t('עריכה פרטית של הרופא','Private clinician editor')}</span><h3>{t('כתיבת סיכום ייעוץ','Write consultation summary')}</h3></div><button type="button" className="text-button" disabled={!!dictation||a.busy} onClick={()=>{if(!changed||window.confirm(t('לרענן ולוותר על שינויים שלא נשמרו?','Reload and discard unsaved changes?')))reload();}}>{t('טעינה מחדש','Reload')}</button></div>
  <p className="care-muted">{t('כתבו רק ממצאים, בדיקות והמלצות שתועדו או ניתנו בפועל. הטיוטה אינה מוצגת למטופל; שיתוף מחייב פעולה נפרדת.','Record only findings, tests and recommendations actually documented or given. Drafts are hidden from the patient; sharing requires a separate action.')}</p>
  {d.editor!.latest&&<small>{d.editor!.latest.state==='draft'?t('טיוטה פרטית נשמרה','Private draft saved'):t('הגרסה האחרונה שותפה','Latest version shared')} · {d.editor!.latest.createdAt.slice(0,10)}</small>}
  <div className="care-actions"><button type="button" className="button secondary" data-dictation-open="full" disabled={a.busy||!!dictation} onClick={()=>setDictation('full')}><Mic size={18}/>{t('הכתבת ייעוץ מלא','Dictate full consultation')}</button></div>
  {dictation==='full'&&<ConsultationDictation target="full" content={content} en={en} onClose={()=>setDictation(null)} onApply={next=>{setContent(next);setConfirmed(false);prior.current=null;setDictation(null);}}/>}
  {consultationFields.map(f=><div className="care-stack" key={f.key}><div className="care-row"><label htmlFor={`${fieldId}-${f.key}`}>{en?f.en:f.he}</label><button type="button" className="button secondary" aria-label={t('הכתבה — '+f.he,'Dictate — '+f.en)} data-dictation-open={f.key} disabled={a.busy||!!dictation} onClick={()=>setDictation(f.key)}><Mic size={16}/>{t('הכתבה','Dictate')}</button></div><div className="care-field"><textarea id={`${fieldId}-${f.key}`} aria-label={en?f.en:f.he} data-consultation-field={f.key} maxLength={4000} rows={3} disabled={a.busy||!!dictation} value={content[f.key]} onChange={e=>edit(f.key,e.target.value)}/></div>{dictation===f.key&&<ConsultationDictation target={f.key} content={content} en={en} onClose={()=>setDictation(null)} onApply={next=>{setContent(next);setConfirmed(false);prior.current=null;setDictation(null);}}/>}</div>)}
  <label className="care-field">{t('מועד למעקב הבא (אופציונלי)','Next follow-up date (optional)')}<input data-consultation-field="followupDate" type="date" min="2000-01-01" max="2100-12-31" value={content.followupDate} onChange={e=>edit('followupDate',e.target.value)} disabled={a.busy||!!dictation}/></label>
  <p className="care-muted">{t('מועד מעקב בסיכום שמפורסם ייווצר בלוח הרפואי. לשירה תיווצר משימת תיאום בלבד אם היא משויכת ומורשית. שמירת טיוטה פרטית אינה שולחת עדכון.','A follow-up date in a shared summary creates a medical follow-up. Shira receives a coordination-only task if linked and authorized. A private draft sends no update.')}</p>
  {d.shared?.content.followupDate&&<button type="button" className="button secondary" disabled={a.busy||!!dictation} onClick={()=>void a.run(()=>careRequest('/api/medical-followups',{action:'ensure',clientId:d.clientId,appointmentId:d.appointment.id}),t('המעקב הקיים נבדק. אם שירה מורשית נוצרה משימת תיאום; אפשר לראות את מצבה בלוח המעקבים.','Existing follow-up checked. Coordination is created when Shira is authorized; see its status in the follow-up queue.'))}>{t('ווידוא מעקב מהסיכום ששיתפתי','Ensure follow-up from shared summary')}</button>}
  {!d.canShare?<p className="inline-note">{t('ניתן לשמור טיוטה כעת. לשיתוף המטופל, סמנו תחילה את הייעוץ כבוצע או למעקב באזור התורים.','Save a draft now. To share, first mark the visit completed or for follow-up in the appointment area.')}</p>:<label className="care-check"><input data-consultation-confirm type="checkbox" checked={confirmed} disabled={a.busy||!!dictation||!filled||!shareChanged} onChange={e=>setConfirmed(e.target.checked)}/>{t('אישרתי את תוכן הסיכום ואני בוחר לשתף גרסה זו עם המטופל.','I have reviewed this summary and explicitly choose to share this version with the patient.')}</label>}
  {d.shared&&d.editor!.latest?.state==='draft'&&<p className="care-muted">{t('המטופל ממשיך לראות את הגרסה ששותפה לפני הטיוטה הזאת.','The patient still sees the version shared before this draft.')}</p>}
  <div className="care-actions"><button type="button" className="button secondary" data-consultation-save="draft" disabled={a.busy||!!dictation||!changed} onClick={()=>void save('draft')}>{t('שמירת טיוטה פרטית','Save private draft')}</button><button type="button" className="button primary" data-consultation-save="shared" disabled={a.busy||!!dictation||!d.canShare||!confirmed||!filled||!shareChanged} onClick={()=>void save('shared')}>{t('שמירה ושיתוף סיכום','Save and share summary')}</button></div>
  <CareFeedback {...a}/>
 </section>;
}


