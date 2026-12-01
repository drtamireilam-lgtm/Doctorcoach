import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {medicalTimelineStore} from '../../../lib/medical-timeline-store';
import {apiError} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
export async function GET(request:Request){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams,client=p.get('client')??user.userId,visit=p.get('visit'),store=medicalTimelineStore(getRawDb(),careConfig());return privateJson(visit?await store.visit(user,client,visit):await store.list(user,client));}catch(e){return apiError(e);}}
