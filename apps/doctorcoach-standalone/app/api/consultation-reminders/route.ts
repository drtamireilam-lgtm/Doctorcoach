import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {consultationRemindersStore} from '../../../lib/consultation-reminders-store';
import {apiError} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
export async function GET(request:Request){
 try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);
 return privateJson(await consultationRemindersStore(getRawDb(),careConfig()).list(user,new URL(request.url).searchParams.get('view')==='overdue'));
 }catch(e){return apiError(e);}
}
