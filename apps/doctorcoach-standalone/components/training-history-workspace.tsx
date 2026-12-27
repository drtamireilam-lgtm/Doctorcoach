'use client';
import type {WorkspaceProps} from './training-workspace';
import type {TrainingController} from '../hooks/use-training';
import type {TrainingSession} from '../lib/training';
import {formatDate} from '../lib/training';
import {useMemo} from 'react';
import {WhatsAppBooking} from './whatsapp-booking';
import {Localize,useLanguage} from './language-provider';
import {Check,Activity,Download} from 'lucide-react';
import {Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis,CartesianGrid} from 'recharts';
import {workoutHistoryAnchor} from '../lib/workout-history-navigation';
import {completedMuscleDisplayHistory} from '../lib/completed-muscle-map';
import {CompletedMuscleMap} from './completed-muscle-map';
import {RetrospectiveWorkout} from './retrospective-workout';
import {CompletedWorkoutCorrection} from './completed-workout-correction';
import {recordedWorkoutDuration,workoutPainChartData} from '../lib/retrospective-display';
import {WorkoutContext,WorkoutFollowupForm} from './workout-context';
import {WorkoutPainReport} from './workout-pain-report';
import {painContextForSession} from '../lib/anatomy-pain-context';
import {WorkoutSections} from './workout-sections';
import {workoutDayId,workoutDayLabel,planItemKey} from '../lib/workout-days';
import {SessionPrescription} from './session-flexibility';
import {CardioResultSummary} from './cardio-player';
import {WorkoutSetReadback} from './workout-set-readback';
import {TempoDetails} from './exercise-tempo';
import {CustomExerciseInstructions} from './custom-exercise-instructions';
import {workoutExportCsv} from '../lib/workout-export';
import {ProgressOverview} from './progress-overview';
import {ProgressDashboard} from './progress-dashboard';
import {MonthlyProgressSummary} from './monthly-progress-summary';
import {TrainingInsights} from './training-insights';
import {WeeklyProgressCard} from './weekly-progress';
import {ActivityDashboard} from './activity-dashboard';
import {CardioProgress} from './cardio-progress';
import {SmartReports} from './smart-reports';
import {SmartRecovery} from './smart-recovery';
import {anatomy3dLabEnabled} from '../lib/anatomy-lab';
import {SetLiftReview} from './set-lift-review';
import {TechniqueTrainingReviewPanel} from './technique-training-review';
import {TechniqueIntelligenceReview} from './technique-intelligence-review';
import {TechniqueMovementProfile} from './technique-movement-profile';
import {PerformancePanel} from './performance-workspace';
import {DeferredDetails} from './deferred-details';

function HistoryItem({session,controller}:{session:TrainingSession;controller:TrainingController}) {
  const {language}=useLanguage();
  const english=language==='en';
  const past=session.retrospective;
  return <Localize>{<DeferredDetails className="history-session" id={workoutHistoryAnchor(session.id)} tabIndex={-1}>
  <summary>
    <div className="history-session-icon"><Check size={21}/></div>
    <div>
      <strong>{formatDate(session.finishedAt??session.startedAt,language)}{session.planMode==='coached'&&session.items[0]&&` · ${workoutDayLabel(workoutDayId(session.items[0]))}`}</strong>
      <span data-no-translate><bdi dir="ltr">{session.completedSets} / {session.plannedSets}</bdi> {english?'sets':'סטים'} · {recordedWorkoutDuration(session,language)}</span>
    </div>
    <span className="history-pain" data-no-translate>
      {english?'Pain':'כאב'} · <bdi dir={english?'ltr':'rtl'}>{english?'Before':'לפני'} {session.before??'—'}</bdi> · <bdi dir={english?'ltr':'rtl'}>{english?'After':'אחרי'} {session.after??'—'}</bdi>
    </span>
    <span className="history-expand">פרטי האימון +</span>
  </summary>
  <div className="session-details">
  {past&&<p className="inline-note" data-no-translate>
    {english?'Past workout':'תיעוד בדיעבד'} · {past.time&&(english?`Workout time (Israel) ${past.time} · `:`שעת ביצוע (ישראל): ${past.time} · `)}
    {english?'Logged on ':'מועד הזנה: '}{formatDate(past.recordedAt,language)} · {past.source==='program'?(english?'From program':'מתוך התוכנית'):(english?'Free workout':'אימון חופשי')}
  </p>}
  {session.retrospective&&<RetrospectiveWorkout controller={controller} sessionId={session.id}/>}
{!session.retrospective&&<CompletedWorkoutCorrection session={session} controller={controller}/>}<WorkoutContext session={session}/><WorkoutFollowupForm session={session} controller={controller}/><WorkoutPainReport controller={controller} context={painContextForSession(session,undefined,'after')}/><WorkoutSections items={session.items}>{item=><div key={planItemKey(item)}><strong>{item.name}</strong><SessionPrescription item={item}/>{item.cardio?<><CardioResultSummary item={item}/></>:<>{!!item.warmupResults?.length&&<WorkoutSetReadback item={item} warmup/>}<WorkoutSetReadback item={item}/>{anatomy3dLabEnabled&&controller.feed.ownerId&&item.results.map((set,index)=>set.done?<SetLiftReview key={index} owner={controller.feed.ownerId} session={session.id} item={item} index={index} history/>:null)}<TempoDetails item={item}/><CustomExerciseInstructions item={item}/>{item.notes&&<small>{item.notes}</small>}</>}</div>}</WorkoutSections></div></DeferredDetails>}</Localize>;
}
export function HistoryWorkspace({controller,go,weeklyPlanReady=false,weeklyBlocked=false}:WorkspaceProps&{weeklyPlanReady?:boolean;weeklyBlocked?:boolean}) {
  const {language}=useLanguage();
  const sourceHistory=controller.feed.history,history=useMemo(()=>completedMuscleDisplayHistory(sourceHistory),[sourceHistory]);const legacy=controller.legacy;
  const chartData=useMemo(()=>workoutPainChartData(history,language),[history,language]);
  function download(){
    const csv=workoutExportCsv(history);
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const anchor=document.createElement('a');anchor.href=url;anchor.download='DoctorCoach-workouts.csv';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const painChart=chartData.length>1&&<section className="panel progress-chart"><div className="section-heading compact"><h2>תחושה לאורך האימונים</h2><div className="chart-legend"><span><i/>לפני</span><span><i/>אחרי</span></div></div><p>דיווח עצמי בסולם 0–10 · שמונת האימונים האחרונים לכל היותר</p><div className="pain-chart" dir="ltr" aria-label="גרף דרגת כאב לפני ואחרי אימון"><ResponsiveContainer width="100%" height={240}><LineChart data={chartData} margin={{top:12,right:18,bottom:4,left:-22}}><CartesianGrid stroke="var(--dc-chart-grid)" strokeDasharray="3 4"/><XAxis dataKey="date" tick={{fill:'var(--dc-card-muted)',fontSize:12}} axisLine={false} tickLine={false}/><YAxis domain={[0,10]} ticks={[0,2,4,6,8,10]} tick={{fill:'var(--dc-card-muted)',fontSize:12}} axisLine={false} tickLine={false}/><Tooltip labelFormatter={label=>`תאריך ${label}`} formatter={(value,name)=>[value,name==='before'?'לפני האימון':'אחרי האימון']}/><Line type="linear" dataKey="before" stroke="var(--dc-chart-2)" strokeDasharray="5 3" strokeWidth={2} dot={{r:4}} isAnimationActive={false}/><Line type="linear" dataKey="after" stroke="var(--dc-chart-1)" strokeWidth={2} dot={{r:4}} isAnimationActive={false}/></LineChart></ResponsiveContainer></div></section>;
  return <Localize>{<div><div className="workspace-heading dc-progress-heading"><div><span className="eyebrow">התמדה שאפשר לראות</span><h1>ההתקדמות שלי</h1><p>אפשר לסדר את כרטיסי ההתקדמות לפי מה שחשוב לכם.</p></div><WhatsAppBooking/></div>
    {controller.auth==='ready'&&<ProgressOverview key={controller.feed.ownerId??'unverified'} controller={controller} go={s=>go(s as Parameters<typeof go>[0])} painChart={painChart}
     overviewContent={<>{controller.feed.ownerId&&<MonthlyProgressSummary key={controller.feed.ownerId} ownerId={controller.feed.ownerId}/>}<TrainingInsights history={history} view="overview"/>{controller.feed.ownerId&&<WeeklyProgressCard key={'weekly:'+controller.feed.ownerId} ownerId={controller.feed.ownerId} canPlan={weeklyPlanReady} blocked={weeklyBlocked}/>}</>}
     activityContent={<><ActivityDashboard expanded/><CardioProgress history={history}/></>}>
    <ProgressDashboard key={'progress:'+(controller.feed.ownerId??'unverified')} controller={controller}/>
    {controller.auth==='ready'&&controller.feed.ownerId&&<SmartReports key={'reports:'+controller.feed.ownerId} ownerId={controller.feed.ownerId}/>}
    {controller.auth==='ready'&&<SmartRecovery key={'recovery:'+(controller.feed.ownerId??'unverified')} feed={controller.feed} ownerId={controller.feed.ownerId} program={controller.access?.canStart?{id:controller.access.programId,mode:controller.access.mode}:undefined} onOpenReadiness={()=>go('readiness')}/>}
    <RetrospectiveWorkout controller={controller}/>
    <CompletedMuscleMap key={controller.feed.ownerId??'unverified'} history={sourceHistory} periodComparison/>
    {anatomy3dLabEnabled&&<DeferredDetails key={'technique:'+(controller.feed.ownerId??'unverified')} className="panel browse-advanced dc-progress-technique"><summary>כלי ניתוח טכניקה מתקדמים · LAB</summary><div className="care-stack"><TechniqueTrainingReviewPanel/><TechniqueIntelligenceReview/><TechniqueMovementProfile/></div></DeferredDetails>}
    <div className="care-actions"><button className="button secondary" disabled={!history.length||controller.auth!=='ready'} onClick={download}><Download size={18}/>ייצוא CSV</button></div>
    <details className="panel browse-advanced"><summary>סיכום כלל האימונים</summary><dl className="care-definition"><dt>אימונים מפורטים שנשמרו</dt><dd>{controller.feed.stats.total}</dd><dt>סטים שבוצעו</dt><dd>{controller.feed.stats.sets}</dd></dl></details>
    {history.length>0&&<DeferredDetails className="panel browse-advanced dc-progress-advanced-analysis"><summary>ניתוח ביצועים מתקדם</summary><div className="care-stack"><PerformancePanel history={history}/><TrainingInsights history={history} view="advanced"/></div></DeferredDetails>}
    <>{history.length?<details className="panel browse-advanced"><summary id="workout-history-list" tabIndex={-1}>האימונים שלך · {history.length}</summary><p className="history-limit">מציגים עד 50 אימונים אחרונים</p><div className="history-sessions">{history.map(s=><HistoryItem key={s.id} session={s} controller={controller}/>)}</div></details>:<div className="panel compact-empty"><Activity size={34}/><h3>האימון הראשון יופיע כאן</h3><p>התחילו אימון מתוך התוכנית, סמנו סטים ובחרו ״סיום ושמירת אימון״.</p><button className="button primary" onClick={()=>go('plan')}>לתוכנית שלי</button></div>}</>
    {!!legacy.length&&<details className="panel legacy-history"><summary>רישומים מהגרסה הקודמת</summary><p>נשמרו כפי שתועדו, ללא פירוט סטים. אינם כלולים בסיכום האימונים המפורטים.</p><div className="legacy-table"><table><thead><tr><th>תאריך</th><th>תרגילים</th><th>כאב לפני</th><th>כאב אחרי</th></tr></thead><tbody>{legacy.map(l=><tr key={l.id}><td>{formatDate(l.createdAt,language)}</td><td>{l.exerciseCount}</td><td>{l.before}</td><td>{l.after}</td></tr>)}</tbody></table></div></details>}
    </ProgressOverview>}
  </div>}</Localize>;
}

