import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {consultationPreparationStore} from '../../../lib/consultation-preparation-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
export async function GET(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const q=new URL(request.url).searchParams;return privateJson(await consultationPreparationStore(getRawDb(),careConfig()).get(u,q.get('client')??u.userId,q.get('appointment')??''));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);if(request.headers.get('Sec-Fetch-Site')==='cross-site')throw new TrainingError('הבקשה אינה מאושרת.',403);return privateJson(await consultationPreparationStore(getRawDb(),careConfig()).save(u,await readPayload(request)));}catch(e){return apiError(e);}}
