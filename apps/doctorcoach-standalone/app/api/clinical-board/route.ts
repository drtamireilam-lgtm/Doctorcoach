import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {clinicalBoard} from '../../../lib/clinical-board-store';
import {apiError} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
export async function GET(request:Request){try{
 const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר לחשבון צוות.',401);
 const params=new URL(request.url).searchParams;
 return privateJson(await clinicalBoard(getRawDb(),user,{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL},{query:params.get('q')??undefined,filter:params.get('filter')??undefined}));
}catch(e){return apiError(e);}}
