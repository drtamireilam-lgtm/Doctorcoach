export type DocumentReviewState='pending'|'in_review'|'reviewed';
export type DocumentReview={state:DocumentReviewState;version:number;reviewerName:string|null;updatedAt:string|null;sharedNote:string};
export type DocumentReviewQueueItem={id:string;clientId:string;clientName:string;filename:string;category:string;createdAt:string;review:DocumentReview};
export type DocumentReviewQueue={items:DocumentReviewQueueItem[];limited:boolean};
export type ReviewColumns={review_state?:'in_review'|'reviewed'|null;review_version?:number|null;reviewer_name?:string|null;review_note?:string|null;review_at?:string|null};
export const reviewColumns='r.state AS review_state,r.version AS review_version,r.reviewer_name,r.shared_note AS review_note,r.created_at AS review_at';
export const latestReviewJoin='LEFT JOIN document_review_events r ON r.document_id=d.id AND r.version=(SELECT MAX(v.version) FROM document_review_events v WHERE v.document_id=d.id)';
export function reviewDto(row:ReviewColumns):DocumentReview{return {state:row.review_state??'pending',version:row.review_version??0,reviewerName:row.reviewer_name??null,updatedAt:row.review_at??null,sharedNote:row.review_note??''};}
