import {getChatGPTUser} from '../../../chatgpt-auth';
import {getRawDb} from '../../../../db/raw';
import {careConfig} from '../../../../lib/care-server';
import {trainingStore} from '../../../../lib/training-store';
import {textField} from '../../../../lib/care';
import {privateJson} from '../../../../lib/private-json';
import {apiError} from '../../../../lib/api-helpers';
export async function GET(request:Request){const user=await getChatGPTUser();if(!user)return privateJson({error:'יש להתחבר.'},{status:401});try{const q=new URL(request.url).searchParams;return privateJson(await trainingStore(getRawDb(),careConfig()).alternatives(user.userId,textField(q.get('session'),'אימון',64,1),{exerciseId:textField(q.get('exercise'),'תרגיל',200,1),...(q.has('occurrence')?{occurrenceId:textField(q.get('occurrence'),'מופע',200,1)}:{})}));}catch(e){return apiError(e);}}
