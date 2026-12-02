import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {trainingCalendarStore} from '../../../lib/training-calendar-store';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {inputRecord,textField} from '../../../lib/care';
export async function GET(request:Request){const u=await getChatGPTUser();if(!u)return privateJson({error:'יש להתחבר.'},{status:401});try{const q=new URL(request.url).searchParams;return privateJson(await trainingCalendarStore(getRawDb(),careConfig()).get(u,q.get('from'),q.get('to'),q.has('client')?textField(q.get('client'),'מתאמן',200,1):undefined,q.get('workspace')??undefined));}catch(e){return apiError(e);}}
export async function POST(request:Request){const u=await getChatGPTUser();if(!u)return privateJson({error:'יש להתחבר.'},{status:401});try{const p=inputRecord(await readPayload(request));if(p.expectedOwnerId!==u.userId)throw new TrainingError('החשבון השתנה. רעננו.',409);return privateJson(await trainingCalendarStore(getRawDb(),careConfig()).write(u.userId,p));}catch(e){return apiError(e);}}
