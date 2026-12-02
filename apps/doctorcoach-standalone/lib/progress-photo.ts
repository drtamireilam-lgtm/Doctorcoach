/** Local-only comparison. No network or body-analysis service. */
export const progressPhotoTypes=['image/jpeg','image/png','image/webp'] as const;
export const progressPhotoMaxBytes=15*1024*1024;
export function validProgressPhoto(file:{type:string;size:number}){
 return progressPhotoTypes.some(type=>type===file.type)&&Number.isInteger(file.size)&&file.size>0&&file.size<=progressPhotoMaxBytes;
}
export function validPhotoDates(earlier:string,later:string,today:string){
 const valid=(d:string)=>!d||/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(Date.parse(d)).toISOString().slice(0,10)===d&&d>='1900-01-01'&&d<=today;
 return valid(earlier)&&valid(later)&&(!earlier||!later||earlier<=later);
}
