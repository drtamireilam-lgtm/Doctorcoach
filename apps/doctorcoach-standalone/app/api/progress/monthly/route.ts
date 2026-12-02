import {getChatGPTUser} from '../../../chatgpt-auth';
import {getRawDb} from '../../../../db/raw';
import {apiError} from '../../../../lib/api-helpers';
import {privateJson} from '../../../../lib/private-json';
import {TrainingError} from '../../../../lib/training';
import {readMonthlyProgress} from '../../../../lib/monthly-progress-store';
export async function GET(request:Request){
 try{
  const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);
  const q=new URL(request.url).searchParams;if(q.has('client')||q.has('owner'))throw new TrainingError('הדוח זמין לחשבון האישי בלבד.',403);
  return privateJson(await readMonthlyProgress(getRawDb(),user.userId,q.get('month')));
 }catch(e){return apiError(e);}
}
