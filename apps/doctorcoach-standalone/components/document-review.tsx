'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {careRequest,useCareAction,useCareResource} from '../hooks/use-care';
import {CareFeedback,CareGate,careDate} from './care-ui';
import {staffClientHref} from '../lib/staff-navigation';
import type {DocumentReview,DocumentReviewQueue as Queue,DocumentReviewState} from '../lib/document-review-types';
const empty:DocumentReview={state:'pending',version:0,reviewerName:null,updatedAt:null,sharedNote:''};
const labels:Record<DocumentReviewState,[string,string]>={pending:['ממתין לעיון','Awaiting review'],in_review:['בבדיקה','In review'],reviewed:['נבדק','Reviewed']};
export function DocumentReviewStatus({review}:{review?:DocumentReview}){
 const en=useLanguage().language==='en',r=review??empty;
 return <div className="document-review-status"><span className={'document-review-badge '+r.state}>{labels[r.state][en?1:0]}</span>{r.updatedAt&&<small>{r.reviewerName} · {careDate(r.updatedAt)}</small>}{r.sharedNote&&<div className="document-review-note"><strong>{en?'Shared medical comment':'התייחסות רפואית ששותפה'}</strong><p data-no-translate>{r.sharedNote}</p></div>}</div>;
}
export function DocumentReviewControls({id,review,reload}:{id:string;review?:DocumentReview;reload:()=>void|Promise<void>}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,r=review??empty,a=useCareAction();
 const [state,setState]=useState<'in_review'|'reviewed'>(r.state==='reviewed'?'reviewed':'in_review'),[note,setNote]=useState(''),[share,setShare]=useState(false),[confirmed,setConfirmed]=useState(false);
 const changed=state!==r.state||!!note.trim();
 return <details className="document-review-editor"><summary>{t('עדכון עיון רפואי','Update medical review')}</summary><form className="care-form" onSubmit={async e=>{e.preventDefault();if(!changed||state==='reviewed'&&!confirmed||note.trim()&&!share)return;if(await a.run(()=>careRequest('/api/documents/reviews',{id,version:r.version,state,note,share,confirmed}),t('העיון נשמר.','Review saved.'))){setNote('');setShare(false);setConfirmed(false);await reload();}}}>
 <label className="care-field">{t('מצב העיון','Review status')}<select value={state} disabled={a.busy} onChange={e=>{setState(e.target.value as typeof state);setConfirmed(false);}}><option value="in_review">{labels.in_review[en?1:0]}</option><option value="reviewed">{labels.reviewed[en?1:0]}</option></select></label>
 <label className="care-field">{t('התייחסות רפואית אופציונלית לשיתוף','Optional medical comment to share')}<textarea maxLength={4000} rows={3} value={note} disabled={a.busy} onChange={e=>{setNote(e.target.value);setShare(false);}}/></label>
 {r.sharedNote&&<p className="care-muted">{t('אם לא תוזן התייחסות חדשה, הקודמת תישמר.','Leaving the comment blank preserves the previous shared comment.')}</p>}
 {!!note.trim()&&<label className="care-check"><input type="checkbox" checked={share} disabled={a.busy} onChange={e=>setShare(e.target.checked)}/>{t('אישור שיתוף ההתייחסות עם המטופל','I confirm sharing this comment with the patient')}</label>}
 {state==='reviewed'&&<label className="care-check"><input type="checkbox" checked={confirmed} disabled={a.busy} onChange={e=>setConfirmed(e.target.checked)}/>{t('אישרתי שעיינתי במסמך בפועל','I confirm I have reviewed the document')}</label>}
 <button type="submit" className="button primary" disabled={a.busy||!changed||state==='reviewed'&&!confirmed||!!note.trim()&&!share}>{t('שמירת מצב העיון','Save review status')}</button><CareFeedback {...a}/>
 </form></details>;
}
export function DocumentReviewQueue(){return <DocumentReviewQueueView resource={useCareResource<Queue>('/api/documents/reviews')}/>;}
export function DocumentReviewQueueView({resource:r}:{resource:ReturnType<typeof useCareResource<Queue>>}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 if(!r.data||r.error)return <section className="panel care-form"><h2>{t('מסמכים הממתינים לעיון רפואי','Medical documents awaiting review')}</h2><CareGate {...r} section="dashboard"/></section>;
 return <section className="panel care-form document-review-queue"><div className="care-row"><div><h2>{t('מסמכים הממתינים לעיון רפואי','Medical documents awaiting review')}</h2><p role="status">{r.data.items.length}{r.data.limited?'+':''} {t('מסמכים בתור העיון','documents in the review queue')}</p></div><button type="button" className="button secondary" disabled={r.loading} onClick={r.reload}>{t('רענון','Refresh')}</button></div><p className="care-muted">{t('פתיחת מסמך אינה מסמנת אותו כנבדק. ניתן לסמן עיון או לשתף התייחסות רק בפעולה מפורשת.','Opening a document does not mark it reviewed. Status and patient comments require an explicit action.')}</p>
 {!r.data.items.length?<p>{t('אין מסמכים הממתינים לעיון.','No documents awaiting review.')}</p>:r.data.items.map(item=><article className="medical-record-entry document-review-queue-card" key={item.id}><strong data-no-translate>{item.clientName||t('מטופל','Patient')}</strong><p data-no-translate>{item.filename}</p><small>{careDate(item.createdAt)}</small><DocumentReviewStatus review={item.review}/><div className="care-actions"><a className="button primary" href={'/api/documents/'+item.id+'?inline=1'} target="_blank" rel="noopener noreferrer">{t('פתיחת מסמך','Open document')}</a><a className="button secondary" href={staffClientHref(item.clientId,'documents','medical-documents')}>{t('פתיחת תיק רפואי','Open medical record')}</a></div><DocumentReviewControls key={item.id+':'+item.review.version} id={item.id} review={item.review} reload={r.reload}/></article>)}</section>;
}
