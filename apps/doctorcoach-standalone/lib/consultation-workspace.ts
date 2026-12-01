import type {ConsultationSnapshot} from './consultation-summary.ts';
export type ConsultationBackground={age:string;history:string;additionalHistory:string;medications:string;allergies:string;priorInjuries:string;priorSurgeries:string;restrictions:string;reportedDiagnosis:string;updatedAt:string|null};
export type ConsultationWorkspaceDocument={id:string;filename:string;category:string;createdAt:string;reviewState:string};
export type ConsultationWorkspaceContext={clientId:string;appointmentId:string;background:ConsultationBackground;documents:ConsultationWorkspaceDocument[];previous:{appointmentId:string;title:string;startsAt:string|null;summary:ConsultationSnapshot}|null};
