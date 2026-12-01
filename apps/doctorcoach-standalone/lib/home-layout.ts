import {TrainingError,isRecord} from './training.ts';
export const homePrimaryCards=['training','progress','consult'] as const;
export const homeSecondaryChapters=['metrics','learning','support'] as const;
export type HomePrimary=typeof homePrimaryCards[number];
export type HomeSecondary=typeof homeSecondaryChapters[number];
export type HomeArrangement={primary:HomePrimary[];secondary:HomeSecondary[]};
export type HomeLayout={arrangement:HomeArrangement;version:number;ownerId:string};
export const defaultHomeArrangement=():HomeArrangement=>({primary:[...homePrimaryCards],secondary:[...homeSecondaryChapters]});
function permutation<T extends string>(value:unknown,choices:readonly T[]):T[]{
 if(!Array.isArray(value)||value.length!==choices.length||new Set(value).size!==choices.length||!value.every(v=>choices.includes(v as T)))throw new TrainingError('סדר דף הבית אינו תקין.');
 return [...value] as T[];
}
export function parseHomeArrangement(value:unknown):HomeArrangement{
 if(!isRecord(value))throw new TrainingError('סדר דף הבית אינו תקין.');
 return {primary:permutation(value.primary,homePrimaryCards),secondary:permutation(value.secondary,homeSecondaryChapters)};
}
export function moveHomeEntry<T>(order:readonly T[],id:T,offset:-1|1):T[]{
 const index=order.indexOf(id),target=index+offset;if(index<0||target<0||target>=order.length)return [...order];
 const next=[...order];[next[index],next[target]]=[next[target],next[index]];return next;
}
/** An active workout or unresolved onboarding/medical hold must remain immediately visible. */
export function effectiveHomeArrangement(arrangement:HomeArrangement,pinTraining:boolean):HomeArrangement{
 return {primary:pinTraining?['training',...arrangement.primary.filter(id=>id!=='training')]:[...arrangement.primary],secondary:[...arrangement.secondary]};
}
export function parseHomeLayout(value:unknown,ownerId:string):HomeLayout{
 if(!isRecord(value)||value.ownerId!==ownerId||!Number.isSafeInteger(value.version)||Number(value.version)<0||Number(value.version)>1000000)throw new TrainingError('לא ניתן לאמת את סדר דף הבית השמור.',409);
 return {ownerId,version:Number(value.version),arrangement:parseHomeArrangement(value.arrangement)};
}
export function homeLayoutStore(db:D1Database){return {
 async get(userId:string):Promise<HomeLayout>{
  const row=await db.prepare('SELECT arrangement_json,version FROM home_layouts WHERE user_id=?').bind(userId).first<{arrangement_json:string;version:number}>();
  return {ownerId:userId,arrangement:row?parseHomeArrangement(JSON.parse(row.arrangement_json)):defaultHomeArrangement(),version:row?.version??0};
 },
 async save(userId:string,payload:unknown):Promise<HomeLayout>{
  if(!isRecord(payload)||!Number.isSafeInteger(payload.version)||Number(payload.version)<0||Number(payload.version)>1000000)throw new TrainingError('גרסת סדר דף הבית אינה תקינה.');
  if(payload.expectedOwnerId!==userId)throw new TrainingError('החשבון השתנה. טענו מחדש את הסדר לפני שמירה.',409);
  const arrangement=parseHomeArrangement(payload.arrangement),json=JSON.stringify(arrangement),at=new Date().toISOString();
  const row=payload.version===0?await db.prepare('INSERT INTO home_layouts(user_id,arrangement_json,updated_at) VALUES(?,?,?) ON CONFLICT DO NOTHING RETURNING user_id').bind(userId,json,at).first():await db.prepare('UPDATE home_layouts SET arrangement_json=?,version=version+1,updated_at=? WHERE user_id=? AND version=? RETURNING user_id').bind(json,at,userId,payload.version).first();
  if(!row)throw new TrainingError('סדר דף הבית השתנה בחלון אחר. טענו את הסדר השמור לפני ניסיון נוסף.',409);
  return this.get(userId);
 }
};}
