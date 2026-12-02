import {monthWindows,monthMetrics,monthlyComparison,type MonthWindow} from './monthly-progress.ts';
import {trainingSessionFromRow} from './training-store.ts';
import {israelDateStart} from './retrospective-workout.ts';
const limit=200;
/** Private owner-only period query; never load a different user's records or return raw sessions. */
export async function readMonthlyProgress(db:D1Database,owner:string,month:unknown,now=new Date()){
 const windows=monthWindows(month,now);
 async function read(window:MonthWindow){
  const rows=await db.prepare(`SELECT * FROM training_sessions WHERE owner_id=? AND status='completed' AND
  ((retrospective_json IS NOT NULL AND json_extract(retrospective_json,'$.date')>=? AND json_extract(retrospective_json,'$.date')<?)
  OR (retrospective_json IS NULL AND finished_at>=? AND finished_at<?))
  ORDER BY started_at DESC,id DESC LIMIT ?`).bind(owner,window.start,window.end,israelDateStart(window.start),israelDateStart(window.end),limit+1).all<Parameters<typeof trainingSessionFromRow>[0]>();
  return monthMetrics(rows.results.slice(0,limit).map(trainingSessionFromRow),window,rows.results.length<=limit);
 }
 const [current,previous]=await Promise.all([read(windows.current),read(windows.previous)]);
 return monthlyComparison(owner,windows.month,current,previous);
}
