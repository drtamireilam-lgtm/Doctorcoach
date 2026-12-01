import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {consultationSummaryStore} from '../../../lib/consultation-summary-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
export async function GET(request:Request){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams;return privateJson(await consultationSummaryStore(getRawDb(),careConfig()).get(user,p.get('client')??user.userId,p.get('appointment')??''));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);return privateJson(await consultationSummaryStore(getRawDb(),careConfig()).save(user,await readPayload(request)));}catch(e){return apiError(e);}}
