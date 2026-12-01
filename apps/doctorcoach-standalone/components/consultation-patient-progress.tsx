'use client';
import {useState} from 'react';
import {CheckCircle2,FileText,Paperclip} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareFeedback} from './care-ui';
import {requestId} from '../lib/request-id';
import {DocumentUpload} from './document-upload';
import {appointmentDate} from '../lib/appointments';
import type {PrivateDocument} from '../lib/private-documents';
import type {ConsultationPatientProgress,ConsultationTaskProgress} from '../lib/consultation-patient-progress';
const endpoint='/api/consultation-patient-progress';
type Change={action:'acknowledge'|'report'|'attach'|'detach';revision:number;itemId?:string;done?:boolean;documentId?:string};
function AttachmentEditor({clientId,item,busy,change}:{clientId:string;item:ConsultationTaskProgress;busy:boolean;change:(v:Change)=>Promise<boolean>}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[selected,setSelected]=useState('');
 const r=useCareResource<{documents:PrivateDocument[]}>('/api/documents?purpose=medical&client='+encodeURIComponent(clientId));
 const available=(r.error?[]:r.data?.documents??[]).filter(d=>d.clientId===clientId&&d.uploaderId===clientId&&d.purpose==='medical'&&!item.documents.some(f=>f.id===d.id));
 return <div className="panel care-form" data-task-attachment-editor><p className="care-muted">{t('אפשר לבחור מסמך רפואי שכבר העלית או להעלות קובץ חדש. הקישור למשימה אינו מחליף בדיקה של הרופא.','Select a medical file you already uploaded or upload a new private file. Linking is not a medical review.')}</p>
 <label className="care-field">{t('מסמך לשיוך','Document to link')}<select data-task-document-select value={selected} disabled={busy||r.loading} onChange={e=>setSelected(e.target.value)}><option value="">{t('בחרו מסמך','Choose a document')}</option>{available.map(d=><option key={d.id} value={d.id} dir="auto">{d.filename}</option>)}</select></label>
 <button type="button" className="button secondary" data-task-document-link disabled={busy||!selected||!available.some(d=>d.id===selected)||item.documents.length>=5} onClick={async()=>{if(await change({action:'attach',itemId:item.id,documentId:selected,revision:item.revision}))setSelected('');}}><Paperclip size={16}/>{t('שיוך למשימה','Link to task')}</button>
 {r.error&&<p role="alert" className="care-error">{t('רשימת המסמכים לא זמינה.','Document list unavailable.')}</p>}
 <details><summary>{t('העלאת מסמך רפואי חדש','Upload a new medical document')}</summary><DocumentUpload clientId={clientId} onUploaded={id=>{setSelected(id);void r.reload();}}/></details>
 <p className="care-muted">{t('לאחר ההעלאה, לחצו על שיוך למשימה. העלאת מסמך לא מסמנת ביצוע אוטומטי.','After upload, click Link to task. Uploading does not mark completion.')}</p>
 </div>;
}
function ProgressRow({item,d,busy,change}:{item:ConsultationTaskProgress;d:ConsultationPatientProgress;busy:boolean;change:(v:Change)=>Promise<boolean>}){
 const {language}=useLanguage(),en=language==='en',t=(h:string,e:string)=>en?e:h,[attachments,setAttachments]=useState(false);
 return <article className="panel care-form" data-consultation-task={item.id}><div className="care-row"><strong dir="auto" data-no-translate>{item.title}</strong><span className={item.reportedDone?'care-pill':'care-muted'}>{item.reportedDone?t('דווח כבוצע','Reported completed'):t('טרם דווח שבוצע','Not reported completed')}</span></div>
 {item.dueDay&&<p className="care-muted">{t('מועד יעד','Due date')}: <bdi>{item.dueDay}</bdi></p>}
 {item.updatedAt&&<small>{t('עודכן','Updated')} · {appointmentDate(item.updatedAt,language)}</small>}
 {!!item.documents.length&&<div className="care-stack">{item.documents.map(f=><div className="care-row" key={f.id}><a className="text-button" href={'/api/documents/'+encodeURIComponent(f.id)+'?inline=1'} target="_blank" rel="noopener noreferrer"><FileText size={15}/><span data-no-translate dir="auto">{f.filename}</span></a>{d.canRespond&&<button type="button" className="text-button" disabled={busy} onClick={()=>void change({action:'detach',itemId:item.id,documentId:f.id,revision:item.revision})}>{t('ביטול שיוך','Unlink')}</button>}</div>)}</div>}
 {d.canRespond&&<div className="care-actions"><button type="button" data-task-report className={'button '+(item.reportedDone?'secondary':'primary')} disabled={busy} onClick={()=>void change({action:'report',itemId:item.id,revision:item.revision,done:!item.reportedDone})}>{item.reportedDone?t('ביטול דיווח ביצוע','Undo completion report'):t('דיווח שביצעתי','Report completed')}</button><button type="button" data-task-attachment className="button secondary" disabled={busy||item.documents.length>=5} onClick={()=>setAttachments(v=>!v)}><Paperclip size={17}/>{t('שיוך מסמך','Link document')}</button></div>}
 {attachments&&d.canRespond&&<AttachmentEditor clientId={d.clientId} item={item} busy={busy} change={change}/>}
 </article>;
}
export function ConsultationPatientProgressPanel({appointmentId,clientId,version,onChanged}:{appointmentId:string;clientId:string;version:number;onChanged?:()=>void}){
 const {language}=useLanguage(),en=language==='en',t=(h:string,e:string)=>en?e:h;
 const r=useCareResource<ConsultationPatientProgress>(endpoint+'?'+new URLSearchParams({appointment:appointmentId,client:clientId,version:String(version)})),a=useCareAction();
 const d=!r.error&&!r.loading&&r.data?.appointmentId===appointmentId&&r.data.clientId===clientId&&r.data.summaryVersion===version?r.data:null;
 async function change(v:Change){if(!d?.canRespond||a.busy)return false;const result=await a.run(()=>careRequest<ConsultationPatientProgress>(endpoint,{appointmentId,clientId,summaryVersion:version,requestId:requestId(),confirmed:true,...v}),t('הדיווח נשמר.','Report saved.'));if(result){r.setData(result);onChanged?.();return true;}return false;}
 const completed=d?.items.filter(i=>i.reportedDone).length??0;
 return <section className="panel care-form consultation-patient-progress" data-consultation-patient-progress data-no-translate>
 <div className="care-row"><h3>{t('אישור קריאה ומשימות למעקב','Read acknowledgment and follow-up tasks')}</h3><button type="button" className="text-button" disabled={r.loading||a.busy} onClick={r.reload}>{t('רענון','Refresh')}</button></div>
 {r.loading&&<p role="status">{t('טוען משימות…','Loading tasks…')}</p>}{r.error&&<p role="alert" className="care-error">{t('הדיווחים אינם זמינים כרגע. רעננו את הסיכום במקרה של גרסה חדשה.','Reports are unavailable. Refresh the summary if a new version was published.')}</p>}
 {d&&<><div className="care-row"><div><strong>{d.acknowledgedAt?t('המטופל אישר קריאה','Patient acknowledged reading'):t('טרם אושרה קריאת הסיכום','Reading not yet acknowledged')}</strong>{d.acknowledgedAt&&<p><CheckCircle2 size={15}/> {appointmentDate(d.acknowledgedAt,language)}</p>}</div>{d.canRespond&&!d.acknowledgedAt&&<button type="button" data-consultation-ack className="button primary" disabled={a.busy} onClick={()=>void change({action:'acknowledge',revision:0})}>{t('קראתי את הסיכום','I have read the summary')}</button>}</div>
 <p className="care-muted">{t('אישור קריאה אינו אישור הבנה או הסכמה רפואית. ביצוע הוא דיווח עצמי של המטופל, ולא אימות על ידי רופא.','Acknowledging reading does not establish understanding or medical consent. Completion is patient-reported, not clinician-verified.')}</p>
 {d.isPatient&&!d.canRespond&&<p className="care-muted">{t('עדכנו הסכמות בתיק האישי כדי לדווח.','Update your personal consent settings to report.')}</p>}
 {!!d.items.length?<><p role="status" data-task-count>{t('דווחו כבוצעו','Reported completed')}: {completed}/{d.items.length}</p><progress value={completed} max={d.items.length} aria-label={t('התקדמות בדיווח','Reported task progress')}/>{d.items.map(item=><ProgressRow key={item.id} item={item} d={d} busy={a.busy} change={change}/>)}</>:<p className="care-muted">{t('לא הוגדרו משימות אישיות בגרסה זו.','No personal tasks were assigned in this version.')}</p>}
 </>}
 <CareFeedback {...a}/>
 </section>;
}
