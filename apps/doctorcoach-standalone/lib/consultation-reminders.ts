export type OpenConsultationTask={appointmentId:string;clientId:string;clientName:string;itemId:string;title:string;dueDay:string|null;summaryVersion:number};
export type ConsultationReminders={ownerId:string;today:string;items:OpenConsultationTask[];limited:boolean};
