import {apiResponseFailure} from './api-response.ts';

export const CARE_READ_TIMEOUT_MS=15000;
export class CareRequestError extends Error {
 readonly status:number;
 constructor(message:string,status:number){super(message);this.status=status;}
}

/** Bound the complete private read, including response-body parsing. Never retry or time out writes. */
export async function careRequest<T>(url:string,body?:unknown,method='POST',options:{timeoutMs?:number;fetcher?:typeof fetch}={}):Promise<T>{
 const read=!body;
 const controller=read?new AbortController():undefined;
 const fetcher=options.fetcher??fetch;
 const execute=async()=>{
  let response:Response;
  try{
   response=await fetcher(url,{method:read?'GET':method,cache:'no-store',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,signal:controller?.signal});
  }catch{
   throw new CareRequestError('אין חיבור לשרת. הנתונים נשארו בטופס; נסו שוב.',0);
  }
  // The status alone invalidates the displayed private file. A stalled error
  // body must not turn a denial into a recoverable read timeout or hung save.
  const path=url.split('?',1)[0];
  const action=body&&typeof body==='object'&&'action' in body?body.action:undefined;
  const staffFile=path==='/api/care/team'&&(read||action==='note'||action==='reviewCheckin');
  const personalFile=path==='/api/care'||path==='/api/passport';
  const painMap=path==='/api/anatomy-pain';
  const appointments=path==='/api/appointments';
  const labs=path==='/api/medical-labs';
  if(painMap&&response.status===404){
   void response.body?.cancel().catch(()=>{});
   throw new CareRequestError('מפת הכאב אינה זמינה.',404);
  }
  if((response.status===401||response.status===403)&&(labs||appointments||painMap||path==='/api/wellness'||staffFile||personalFile||(path==='/api/onboarding'&&action!=='review'))){
   if(labs||appointments||painMap)void response.body?.cancel().catch(()=>{});
   throw new CareRequestError(response.status===401?'החיבור לחשבון פג. התחברו מחדש כדי להמשיך.':'אין הרשאה לגשת למידע הזה.',response.status);
  }
  const data=await response.json().catch(()=>null) as (T&{error?:string})|null;
  const failure=apiResponseFailure(response,data!==null);
  if(failure)throw new CareRequestError(failure.message,failure.status);
  if(!response.ok||!data)throw new CareRequestError(data?.error??'לא ניתן להשלים את הפעולה כרגע.',response.status);
  return data;
 };
 if(!controller)return execute();
 let timer:ReturnType<typeof setTimeout>|undefined;
 const deadline=new Promise<never>((_,reject)=>{
  timer=setTimeout(()=>{
   reject(new CareRequestError('לא ניתן לטעון נתונים כרגע. נסו שוב.',408));
   controller.abort();
  },options.timeoutMs??CARE_READ_TIMEOUT_MS);
 });
 try{return await Promise.race([execute(),deadline]);}
 finally{clearTimeout(timer);}
}
