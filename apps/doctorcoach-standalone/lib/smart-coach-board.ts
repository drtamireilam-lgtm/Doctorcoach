import type {DecisionPage,ClientDecision,DecisionKind} from './coach-training-decisions.ts';
import type {WorkspaceActivity} from './workspace-activity.ts';
import type {StaffActivity} from './staff-activity.ts';

export type CoachBoardClient={id:string;name:string;goal?:string;activity?:(WorkspaceActivity&{weeklyGoal?:number|null})|null;unread?:number;pendingCheckins?:number;pendingVideos?:number};
export type CoachBoardStatus='attention'|'progress'|'stable'|'unknown';
export type CoachBoardReason='decline'|'plateau'|'no-program'|'not-started'|'no-recent-workout'|'progressing'|'stable'|'insufficient';
export type CoachBoardFilter='all'|'attention'|'progress'|'messages'|'pending'|'stable'|'unknown';
export type CoachBoardRow=CoachBoardClient&{status:CoachBoardStatus;reason:CoachBoardReason;decision?:ClientDecision;pending:number};
const count=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?Math.floor(v):0;
const knownCount=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function coachBoardRows(roster:readonly CoachBoardClient[],decisions:readonly ClientDecision[],now=new Date()):CoachBoardRow[]{
 const byId=new Map(decisions.map(d=>[d.clientId,d]));
 return roster.map(c=>{
  const decision=byId.get(c.id),signal=(kind:DecisionKind)=>decision?.kind===kind||decision?.exercises.some(e=>e.kind===kind),a=c.activity;
  const last=Date.parse(a?.lastCompletedAt??''),old=Number.isFinite(last)&&now.getTime()-last>=7*86400000;
  const reason:CoachBoardReason=signal('decline')?'decline':signal('plateau')?'plateau':a&&!a.programTitle?'no-program':a?.programStarted===false?'not-started':a?.programTitle&&old?'no-recent-workout':decision?.kind==='progressing'?'progressing':decision?.kind==='stable'?'stable':'insufficient';
  const status:CoachBoardStatus=reason==='progressing'?'progress':reason==='stable'?'stable':reason==='insufficient'?'unknown':'attention';
  return {...c,decision,reason,status,pending:count(c.pendingCheckins)+count(c.pendingVideos)};
 }).sort((a,b)=>({attention:0,unknown:1,progress:2,stable:3}[a.status]-{attention:0,unknown:1,progress:2,stable:3}[b.status])||count(b.unread)-count(a.unread)||b.pending-a.pending||a.name.localeCompare(b.name));
}
export function matchesCoachBoard(row:CoachBoardRow,filter:CoachBoardFilter,query=''){
 return (filter==='all'||(filter==='messages'?count(row.unread)>0:filter==='pending'?row.pending>0:row.status===filter))&&(row.name+' '+(row.goal??'')+' '+(row.activity?.programTitle??'')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
export function coachBoardTotals(rows:readonly CoachBoardRow[]){
 const activity=rows.filter(r=>r.activity&&knownCount(r.activity.completedThisWeek));
 const goals=activity.filter(r=>knownCount(r.activity!.weeklyGoal)&&r.activity!.weeklyGoal!>0);
 return {clients:rows.length,attention:rows.filter(r=>r.status==='attention').length,progress:rows.filter(r=>r.status==='progress').length,stable:rows.filter(r=>r.status==='stable').length,unknown:rows.filter(r=>r.status==='unknown').length,messages:rows.filter(r=>count(r.unread)>0).length,pending:rows.filter(r=>r.pending>0).length,completed:activity.reduce((n,r)=>n+r.activity!.completedThisWeek,0),trained:activity.filter(r=>r.activity!.completedThisWeek>0).length,activityCoverage:activity.length,messageCoverage:rows.filter(r=>knownCount(r.unread)).length,goalCoverage:goals.length,planned:goals.reduce((n,r)=>n+r.activity!.weeklyGoal!,0),goalCompleted:goals.reduce((n,r)=>n+r.activity!.completedThisWeek,0)};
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
