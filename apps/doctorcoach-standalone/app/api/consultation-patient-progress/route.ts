import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {consultationPatientProgressStore} from '../../../lib/consultation-patient-progress-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
import {integerField} from '../../../lib/care';
export async function GET(request:Request){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);const q=new URL(request.url).searchParams,client=q.get('client')??user.userId,appointment=q.get('appointment'),s=consultationPatientProgressStore(getRawDb(),careConfig());return privateJson(appointment?await s.get(user,client,appointment,integerField(Number(q.get('version')),'גרסת סיכום',1,1000000)):await s.list(user,client,q.get('focus')??undefined));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);if(request.headers.get('Sec-Fetch-Site')==='cross-site')throw new TrainingError('הבקשה אינה מאושרת.',403);return privateJson(await consultationPatientProgressStore(getRawDb(),careConfig()).update(user,await readPayload(request)));}catch(e){return apiError(e);}}
