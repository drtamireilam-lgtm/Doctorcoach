export type MedicalTimelineKind='visit'|'consultation_summary'|'document_upload'|'document_review'|'recommendation'|'review_request'|'review_response'|'background'|'injury';
export type MedicalTimelineRecord={id:string;kind:MedicalTimelineKind;recordId:string;at:string;label:string;state:string;actor:string};
export type MedicalTimeline={clientId:string;events:MedicalTimelineRecord[];limited:boolean};
export type MedicalVisitDetails={id:string;title:string;state:string;startsAt:string|null;createdAt:string;staffNote:string;feedbackResponse:string};
export type MedicalVisitResponse={clientId:string;visit:MedicalVisitDetails};
export const medicalRecordAnchor=(kind:'document'|'recommendation'|'review'|'injury',id:string)=>'medical-'+kind+'-'+encodeURIComponent(id);
