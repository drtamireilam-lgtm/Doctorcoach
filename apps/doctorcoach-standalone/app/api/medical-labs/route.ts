import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {integratedCareStore} from '../../../lib/integrated-care-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {inputRecord} from '../../../lib/care';
import {TrainingError} from '../../../lib/training';
const store=()=>integratedCareStore(getRawDb(),careConfig());
// The patient and physician may both have access to the same lab record.
// Never change roles inside an open file when the session changes in another tab.
function checkViewer(expected:unknown,actual:string){
 if(expected!==actual)throw new TrainingError('החשבון השתנה. יש לטעון מחדש את התיק.',403);
}
export async function GET(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams;
 if(p.has('expectedViewerId'))checkViewer(p.get('expectedViewerId'),u.userId);
 return privateJson(p.get('queue')==='1'?await store().labQueue(u):await store().labs(u,p.get('client')||u.userId,Number(p.get('offset')??0)));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams;
 const payload=inputRecord(await readPayload(request));
 checkViewer(payload.expectedViewerId,u.userId);
 return privateJson(await store().changeLab(u,p.get('client')||u.userId,payload));}catch(e){return apiError(e);}}
