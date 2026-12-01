import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {teamTasksStore} from '../../../lib/team-tasks-store';
import {consultationSummaryStore} from '../../../lib/consultation-summary-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
import {inputRecord,textField,validId} from '../../../lib/care';
export async function GET(){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);return privateJson(await teamTasksStore(getRawDb(),careConfig()).followups(user));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);if(request.headers.get('Sec-Fetch-Site')==='cross-site')throw new TrainingError('הבקשה אינה מאושרת.',403);const p=inputRecord(await readPayload(request));return privateJson(p.action==='ensure'?await consultationSummaryStore(getRawDb(),careConfig()).ensureFollowup(user,textField(p.clientId,'מטופל',200,1),validId(p.appointmentId)):await teamTasksStore(getRawDb(),careConfig()).updateFollowup(user,p));}catch(e){return apiError(e);}}
