import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {consultationWorkspaceStore} from '../../../lib/consultation-workspace-store';
import {apiError} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
export async function GET(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const q=new URL(request.url).searchParams;return privateJson(await consultationWorkspaceStore(getRawDb(),careConfig()).get(u,q.get('client')??'',q.get('appointment')??''));}catch(e){return apiError(e);}}
