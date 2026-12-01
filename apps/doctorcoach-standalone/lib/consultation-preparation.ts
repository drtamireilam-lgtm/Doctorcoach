export type PreparationDocument={id:string;filename:string;category:string};
export type PreparationContent={changes:string;questions:string;documentIds:string[]};
export type ConsultationPreparation={appointmentId:string;clientId:string;isPatient:boolean;canEdit:boolean;version:number;submittedAt:string|null;content:PreparationContent;documents:PreparationDocument[];availableDocuments:PreparationDocument[]};
