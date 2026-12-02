import type {DecisionPage,ClientDecision,DecisionKind} from './coach-training-decisions.ts';
import type {WorkspaceActivity} from './workspace-activity.ts';
import type {StaffActivity} from './staff-activity.ts';

export type CoachBoardClient={id:string;name:string;goal?:string;activity?:(WorkspaceActivity&{weeklyGoal?:number|null})|null;unread?:number;pendingCheckins?:number;pendingVideos?:number};
export type CoachBoardStatus='attention'|'progress'|'stable'|'unknown';
export type CoachBoardReason='decline'|'plateau'|'no-program'|'not-started'|'no-recent-workout'|'unrecorded-schedule'|'progressing'|'stable'|'insufficient';
export type CoachBoardFilter='all'|'attention'|'progress'|'messages'|'pending'|'stable'|'unknown'|'calendar'|'action'|'recovery';
export type CoachBoardRow=CoachBoardClient&{status:CoachBoardStatus;reason:CoachBoardReason;decision?:ClientDecision;pending:number};
const count=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?Math.floor(v):0;
const knownCount=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function coachBoardRows(roster:readonly CoachBoardClient[],decisions:readonly ClientDecision[],now=new Date()):CoachBoardRow[]{
 const byId=new Map(decisions.map(d=>[d.clientId,d]));
 return roster.map(c=>{
  const decision=byId.get(c.id),signal=(kind:DecisionKind)=>decision?.kind===kind||decision?.exercises.some(e=>e.kind===kind),a=c.activity;
  const last=Date.parse(a?.lastCompletedAt??''),old=Number.isFinite(last)&&now.getTime()-last>=7*86400000;
  const reason:CoachBoardReason=signal('decline')?'decline':signal('plateau')?'plateau':(decision?.calendar?.unrecorded??0)>0?'unrecorded-schedule':a&&!a.programTitle?'no-program':a?.programStarted===false?'not-started':a?.programTitle&&old?'no-recent-workout':decision?.kind==='progressing'?'progressing':decision?.kind==='stable'?'stable':'insufficient';
  const status:CoachBoardStatus=reason==='progressing'?'progress':reason==='stable'?'stable':reason==='insufficient'?'unknown':'attention';
  return {...c,decision,reason,status,pending:count(c.pendingCheckins)+count(c.pendingVideos)};
 }).sort((a,b)=>({attention:0,unknown:1,progress:2,stable:3}[a.status]-{attention:0,unknown:1,progress:2,stable:3}[b.status])||coachActionPriority(a)-coachActionPriority(b)||count(b.unread)-count(a.unread)||b.pending-a.pending||a.name.localeCompare(b.name));
}
export function recoveryReview(row:CoachBoardRow){return (row.decision?.recovery?.deloadReview??0)>0||(row.decision?.recovery?.fatigue?.change??0)>0;}
export function matchesCoachBoard(row:CoachBoardRow,filter:CoachBoardFilter,query=''){
 return (filter==='all'||(filter==='messages'?count(row.unread)>0:filter==='pending'?row.pending>0:filter==='calendar'?(row.decision?.calendar?.unrecorded??0)>0:filter==='action'?coachNextAction(row)!==null:filter==='recovery'?recoveryReview(row):row.status===filter))&&(row.name+' '+(row.goal??'')+' '+(row.activity?.programTitle??'')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
export function coachBoardTotals(rows:readonly CoachBoardRow[]){
 const activity=rows.filter(r=>r.activity&&knownCount(r.activity.completedThisWeek));
 const goals=activity.filter(r=>knownCount(r.activity!.weeklyGoal)&&r.activity!.weeklyGoal!>0);
 return {clients:rows.length,attention:rows.filter(r=>r.status==='attention').length,progress:rows.filter(r=>r.status==='progress').length,stable:rows.filter(r=>r.status==='stable').length,unknown:rows.filter(r=>r.status==='unknown').length,messages:rows.filter(r=>count(r.unread)>0).length,pending:rows.filter(r=>r.pending>0).length,completed:activity.reduce((n,r)=>n+r.activity!.completedThisWeek,0),trained:activity.filter(r=>r.activity!.completedThisWeek>0).length,activityCoverage:activity.length,messageCoverage:rows.filter(r=>knownCount(r.unread)).length,goalCoverage:goals.length,planned:goals.reduce((n,r)=>n+r.activity!.weeklyGoal!,0),goalCompleted:goals.reduce((n,r)=>n+r.activity!.completedThisWeek,0)};
}
export type CoachAction={kind:'review-trend'|'review-calendar'|'review-program'|'review-activity'|'review-recovery'|'messages'|'checkins'|'videos';tab:'progress'|'programs'|'messages'|'checkins'|'videos'};
export function coachNextAction(row:CoachBoardRow):CoachAction|null{
 if(row.reason==='decline'||row.reason==='plateau')return {kind:'review-trend',tab:'progress'};
 if(row.reason==='unrecorded-schedule')return {kind:'review-calendar',tab:'programs'};
 if(recoveryReview(row))return {kind:'review-recovery',tab:'progress'};
 if(count(row.unread)>0)return {kind:'messages',tab:'messages'};
 if(count(row.pendingCheckins)>0)return {kind:'checkins',tab:'checkins'};
 if(count(row.pendingVideos)>0)return {kind:'videos',tab:'videos'};
 if(row.reason==='no-program'||row.reason==='not-started')return {kind:'review-program',tab:'programs'};
 if(row.reason==='no-recent-workout')return {kind:'review-activity',tab:'progress'};
 return null;
}
const actionPriority:Record<CoachAction['kind'],number>={'review-trend':0,'review-calendar':1,'review-recovery':2,messages:3,checkins:4,videos:5,'review-program':6,'review-activity':7};
export function coachActionPriority(row:CoachBoardRow){const action=coachNextAction(row);return action?actionPriority[action.kind]:99;}
export function coachCalendarTotals(rows:readonly CoachBoardRow[]){
 const covered=rows.filter(r=>r.decision?.calendar!=null),scheduled=covered.filter(r=>r.decision!.calendar!.planned>0);
 return {coverage:covered.length,scheduled:scheduled.length,planned:scheduled.reduce((n,r)=>n+r.decision!.calendar!.planned,0),recorded:scheduled.reduce((n,r)=>n+r.decision!.calendar!.recorded,0),unrecorded:scheduled.reduce((n,r)=>n+r.decision!.calendar!.unrecorded,0),needsReview:scheduled.filter(r=>r.decision!.calendar!.unrecorded>0).length,actions:rows.filter(r=>coachNextAction(r)!==null).length};
}
export function clinicBoardRoster(roster:readonly {userId:string;name:string;goal:string;pendingCheckins:number;pendingVideos:number}[],activity:readonly {id:string;activity?:StaffActivity|null;unread?:number}[]):CoachBoardClient[]{
 const byId=new Map(activity.map(c=>[c.id,c]));
 return roster.map(c=>({id:c.userId,name:c.name,goal:c.goal,pendingCheckins:c.pendingCheckins,pendingVideos:c.pendingVideos,activity:byId.get(c.userId)?.activity??null,unread:byId.get(c.userId)?.unread}));
}
export const coachDecisionPageLimit=10;
/** Read the existing scoped endpoint, never request arbitrary client IDs. Reject
 * changing pagination, duplicate identities or any failed page; callers discard
 * the whole snapshot on errors. Return coverage explicitly if capped. */
export async function readCoachBoardDecisions(fetchPage:(page:number)=>Promise<DecisionPage>,allowedIds:ReadonlySet<string>,isCurrent:()=>boolean){
 const decisions:ClientDecision[]=[],seen=new Set<string>();let total=0,size=0;
 if(!allowedIds.size)return {decisions,limited:false};
 for(let page=0;page<coachDecisionPageLimit;page++){
  if(!isCurrent())throw Error('cancelled');
  const result=await fetchPage(page);
  if(!isCurrent())throw Error('cancelled');
  if(!Number.isSafeInteger(result.total)||result.total<0||!Number.isSafeInteger(result.pageSize)||result.pageSize<1||result.pageSize>100||result.page!==page||!Array.isArray(result.clients))throw Error('invalid decision response');
  if(page===0){total=result.total;size=result.pageSize;}
  if(total!==result.total||size!==result.pageSize||result.clients.length!==Math.max(0,Math.min(size,total-page*size)))throw Error('decision roster changed');
  for(const c of result.clients){if(!c.clientId||seen.has(c.clientId))throw Error('duplicate decision');seen.add(c.clientId);if(allowedIds.has(c.clientId))decisions.push(c);}
  if((page+1)*size>=total)return {decisions,limited:false};
 }
 return {decisions,limited:true};
}
