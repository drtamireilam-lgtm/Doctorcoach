import type {ConsultationAction} from './consultation-summary.ts';
export type ConsultationTaskDocument={id:string;filename:string;category:string};
export type ConsultationTaskProgress=ConsultationAction&{revision:number;reportedDone:boolean;updatedAt:string|null;documents:ConsultationTaskDocument[]};
export type ConsultationPatientProgress={appointmentId:string;clientId:string;summaryVersion:number;isPatient:boolean;canRespond:boolean;acknowledgedAt:string|null;items:ConsultationTaskProgress[]};
export type ConsultationActionListItem={appointmentId:string;title:string;startsAt:string|null;summaryVersion:number;acknowledgedAt:string|null;taskCount:number;reportedCount:number};
export type ConsultationActionList={items:ConsultationActionListItem[];limited:boolean};
