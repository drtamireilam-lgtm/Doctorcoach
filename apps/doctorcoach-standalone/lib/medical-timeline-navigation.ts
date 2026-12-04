import type {ProgressEvent} from './progress-timeline.ts';
export type MedicalPassportFocus='patient'|'professional'|'documents'|'injuries'|'labs';
export function medicalPassportFocus(kind:ProgressEvent['medicalKind']):MedicalPassportFocus{
 return kind==='document_upload'||kind==='document_review'?'documents':kind==='recommendation'||kind==='review_request'||kind==='review_response'?'professional':kind==='injury'?'injuries':'patient';
}
export function patientMedicalHref(section:MedicalPassportFocus,record?:string){
 const p=new URLSearchParams({medical:section});if(record&&record.length<=200&&section!=='patient')p.set('record',record);return '#care?'+p;
}
export function patientMedicalTarget(hash:string):{section:MedicalPassportFocus;record?:string}|null{
 const [route,query]=hash.split('?');if(route!=='#care')return null;
 const p=new URLSearchParams(query),section=p.get('medical'),record=p.get('record');
 if(section!=='patient'&&section!=='professional'&&section!=='documents'&&section!=='injuries'&&section!=='labs')return null;
 return {section,...(section!=='patient'&&record&&record.length<=200?{record}:{})};
}
export function staffTimelineTarget(event:ProgressEvent):{tab:string;focus?:string;record?:string}{
 if(event.destination==='passport'){
  const section=medicalPassportFocus(event.medicalKind);
  return {tab:'documents',focus:section==='patient'?'medical-background':section==='professional'?'medical-recommendations':section==='documents'?'medical-documents':'medical-injuries',record:section==='patient'?undefined:event.recordId};
 }
 if(event.destination==='history')return {tab:'progress',focus:'session',record:event.id.slice(event.id.indexOf(':')+1)};
 if(event.destination==='nutrition')return {tab:'nutrition',focus:'daily'};
 if(event.destination==='readiness')return {tab:'recovery',focus:'readiness'};
 if(event.destination==='return')return {tab:'recovery',focus:'return',record:event.recordId};
 return {tab:'recovery',focus:'rehab',record:event.id.startsWith('wellness:')?event.id.slice(9):undefined};
}
