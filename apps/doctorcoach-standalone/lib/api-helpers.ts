import { TrainingError, WorkoutAccessChanged } from './training.ts';
import { ServiceError } from './services.ts';
import { privateJson } from './private-json.ts';

export async function readPayload(request: Request,maxChars=16000): Promise<unknown> {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new TrainingError('נדרשת בקשת JSON.', 415);
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new TrainingError('הבקשה אינה מאושרת.', 403);
  const text = await request.text();
  if (text.length > maxChars) throw new TrainingError('הבקשה גדולה מדי.', 413);
  try { return JSON.parse(text); } catch { throw new TrainingError('הבקשה אינה תקינה.'); }
}
// A tab may still show the previous account after a cookie change. This is
// only a precondition. The authenticated server identity always owns the write.
// Older clients without the header keep their existing API contract.
export async function readTrainingPayload(request:Request,owner:string,maxChars?:number):Promise<unknown>{
  const expected=request.headers.get('X-DC-Training-Owner');
  if(expected!==null&&expected!==encodeURIComponent(owner)){
    throw new TrainingError('החשבון השתנה. התחברו מחדש לפני השמירה.',401);
  }
  return readPayload(request,maxChars);
}
export function apiError(error: unknown): Response {
  if (error instanceof ServiceError) return privateJson({ error: error.message, current: error.current }, { status: error.status });
  if (error instanceof WorkoutAccessChanged) return privateJson({ error: error.message, code: error.code }, { status: error.status });
  if (error instanceof TrainingError) return privateJson({ error: error.message, session: error.session }, { status: error.status });
  // Keep database diagnostics server-side and do not log user payloads.
  console.error('DoctorCoach database operation failed', error instanceof Error ? error.message : 'unknown error');
  return privateJson({ error: 'לא ניתן להשלים את הפעולה כרגע. הנתונים שהזנתם נשארו במסך; נסו שוב.' }, { status: 500 });
}
