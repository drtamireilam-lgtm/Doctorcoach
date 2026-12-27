import {checkLocalDictationRecovery} from './local-dictation-recovery.mjs';
import {verifyInlineBooking,verifyActionEdges} from './fixtures/home-booking-browser.mjs';
import {workoutHistoryAnchor} from '../lib/workout-history-navigation.ts';
import {workoutExerciseAnchor,workoutSetAnchor,workoutToolAnchor} from '../lib/workout-navigation.ts';
import {verifyWorkoutRecovery} from './fixtures/workout-recovery-browser.mjs';
// Actual application components, synthetic local responses only. No remote service access.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,client} from '../tests/platform-db.mjs';
import {defaultPrescription} from '../lib/training.ts';
import {weeklyProgress,shiftDay} from '../lib/weekly-progress.ts';
import {weeklySmartSummary} from '../lib/weekly-smart-summary.ts';
import {weeklyProgressStore} from '../lib/weekly-progress-store.ts';
import {monthWindows,monthMetrics,monthlyComparison} from '../lib/monthly-progress.ts';
import {readMonthlyProgress} from '../lib/monthly-progress-store.ts';
import {currentWeek} from '../lib/care.ts';
import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {defaultServices} from '../lib/services.ts';
import {defaultAppearance} from '../lib/appearance.ts';
import {appearanceWithMode,colorsFor,contrast} from '../lib/advanced-theme.ts';
import {chromium,webkit} from '@playwright/test';
const workout4=process.env.DC_WORKOUT4==='1';
const voiceSetMode=process.env.DC_SET_VOICE_ONLY==='1';
const offline=process.env.DC_OFFLINE==='1';
// Explicit widths let focused acceptance include the narrowest supported screen.
const configuredWidths=process.env.DC_UI3_WIDTHS?.split(',').map(Number);
if(configuredWidths)assert.ok(configuredWidths.length&&configuredWidths.every(w=>Number.isInteger(w)&&w>=280&&w<=2560),'DC_UI3_WIDTHS must contain supported integer widths');
const matrixWidths=configuredWidths??(process.env.DC_UI3_QUICK?[390]:workout4?[390,430,768,1440]:[320,375,390,430,768,1024,1440]);
const theme=process.env.DC_UI3_THEME??'dark';assert.ok(['light','dark'].includes(theme));
const appearance=appearanceWithMode(defaultAppearance,theme);
const rgbHex=value=>'#'+value.match(/[\d.]+/g).slice(0,3).map(n=>Math.round(Number(n)).toString(16).padStart(2,'0')).join('');
const buttonRgb='rgb('+colorsFor(appearance).button.slice(1).match(/../g).map(part=>parseInt(part,16)).join(', ')+')';
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'ui3-browser-'));
const evidence=resolve(process.env.DC_UI3_EVIDENCE??join(runtime,'ui3-evidence'));await mkdir(evidence,{recursive:true});
const imports=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('\n');
await writeFile(join(fixture,'index.html'),'<html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="root"></div><script type="module" src="/main.tsx"></script></body></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import {createRoot} from 'react-dom/client';import Page from '../../app/page';import {ThemeProvider} from '../../components/theme-provider';import {LanguageProvider} from '../../components/language-provider';${offline?"import * as cache from '../../lib/workout-draft-cache';import * as draftDomain from '../../lib/workout-drafts';window.__workoutDraftTest={...cache,...draftDomain};":''}${imports}\ncreateRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><Page/></LanguageProvider></ThemeProvider>);`);
const now=new Date().toISOString();
const item={exerciseId:'bench',sets:3,reps:10,unit:'reps',weight:20,notes:'',targetRpe:7};
const active={id:'synthetic-ui3-session',status:'active',planMode:'self',items:[{...item,name:'לחיצת חזה — שם תרגיל ארוך לבדיקת פריסה',results:[{done:true,amount:10,weight:20,actualRpe:7},{done:false,amount:10,weight:20},{done:false,amount:10,weight:20}]}],startedAt:now,finishedAt:null,before:0,after:null,plannedSets:3,completedSets:1,version:1};
const history=[1,3,6,12].map((days,i)=>({...active,id:'synthetic-history-'+i,status:'completed',startedAt:new Date(Date.now()-days*86400000).toISOString(),finishedAt:new Date(Date.now()-days*86400000+1800000).toISOString(),completedSets:3,after:1,items:active.items.map(item=>({...item,results:item.results.map(r=>({...r,done:true,weight:30-i*2,actualRpe:7}))}))}));
const feed={ownerId:'synthetic-ui3',active,history,stats:{total:4,week:3,sets:12}};
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const access={mode:'self',canBuild:true,canStart:true,selfUntil:'2099-01-01',programId:null,programTitle:null};
const onboarding={intake:{answers:{name:'חשבון בדיקה מקומי'},completed:true,tourCompleted:true,version:1,updatedAt:now},consents:{terms:true,privacy:true,health:true,team:true},consentRevision:'2026-09-28.1',reviews:[],team:[],staffRole:null,canAdmin:false,trainingBlocked:false};
const consultationSummaryMode=process.env.DC_CONSULT_SUMMARY_ONLY==='1';
const medicalTimelineMode=process.env.DC_MEDICAL_TIMELINE_ONLY==='1'||consultationSummaryMode;
const timelineClient='timeline-patient',timelineDoc='11111111-1111-4111-8111-111111111111',timelineVisit='22222222-2222-4222-8222-222222222222',timelineNote='33333333-3333-4333-8333-333333333333',timelineEpisode='44444444-4444-4444-8444-444444444444';
let timelineAllowed=true,timelineClinical=true,timelineReads=0;
const timelineEvents=[
 {id:'visit:'+timelineVisit,kind:'visit',recordId:timelineVisit,at:'2026-11-30T10:00:00Z',label:'Synthetic consultation',state:'completed',actor:''},
 {id:'review:'+timelineDoc,kind:'document_review',recordId:timelineDoc,at:'2026-11-28T10:00:00Z',label:'Synthetic blood result.pdf',state:'reviewed',actor:'Synthetic clinician'},
 {id:'document:'+timelineDoc,kind:'document_upload',recordId:timelineDoc,at:'2026-11-25T10:00:00Z',label:'Synthetic blood result.pdf',state:'',actor:'Synthetic patient'},
 {id:'recommendation:'+timelineNote,kind:'recommendation',recordId:timelineNote,at:'2026-11-24T10:00:00Z',label:'',state:'',actor:'Synthetic clinician'}
];
const timelineEpisodeRecord={id:timelineEpisode,kind:'episode',slot:timelineEpisode,day:'2026-11-22',data:{label:'Synthetic knee episode',region:'ברך',side:'שמאל',status:'active'},version:1,updatedAt:'2026-11-22T10:00:00Z',authorName:'Synthetic clinician'};
const timelineReturn={id:'synthetic-return',kind:'return',slot:timelineEpisode,day:'2026-11-22',data:{episodeId:timelineEpisode,stage:'הערכה',milestones:'[]',restrictions:'',criteria:'',plan:'',nextReview:''},version:1,updatedAt:'2026-11-22T10:00:00Z',authorName:'Synthetic clinician'};
let consultationActor='clinician',consultationStatus='scheduled',consultationVersion=1,summaryDenied=false;
let preparation={version:0,submittedAt:null,content:{changes:'',questions:'',documentIds:[]}};let summaryRows=[],summaryWrites=0;let patientProgress={acknowledgedAt:null,items:[]},patientFiles=[];
const consultationAppointment=()=>({id:timelineVisit,clientId:consultationActor==='clinician'?timelineClient:feed.ownerId,clientName:'Synthetic patient',serviceId:'medical-video',title:'Synthetic consultation',provider:'tamir',duration:30,priceAgorot:5000,preference:'Synthetic visit',state:consultationStatus,startsAt:'2026-11-30T10:00:00Z',endsAt:'2026-11-30T10:30:00Z',meetingUrl:'',staffNote:'',paymentState:'confirmed',paymentReference:'',version:consultationVersion,createdAt:'2026-11-29T10:00:00Z',updatedAt:'2026-11-30T10:00:00Z',calendarStatus:'none'});
function summaryResponse(owner){
 const a=consultationAppointment(),latest=summaryRows.at(-1)??null,shared=[...summaryRows].reverse().find(x=>x.state==='shared')??null;
 return {clientId:owner,appointment:{id:a.id,title:a.title,clientName:a.clientName,state:a.state,startsAt:a.startsAt},canEdit:consultationActor==='clinician',canShare:consultationActor==='clinician'&&consultationStatus==='completed',...(consultationActor==='clinician'?{editor:{version:latest?.version??0,latest}}:{}),shared};
}
const responses={
 '/api/consultation-reminders':{ownerId:feed.ownerId,today:day,items:[],limited:false},
 '/api/preferences/appearance':{ownerId:'synthetic-ui3',version:1,appearance},
 '/api/preferences/home':{ownerId:'synthetic-ui3',version:0,arrangement:{primary:['training','progress','consult'],secondary:['metrics','learning','support']}},
 '/api/account':{signedIn:true,canManageServices:false,careRole:null},
 '/api/medical-timeline':{clientId:'synthetic-ui3',events:[],limited:false},
 '/api/program':{items:[item],access,split:null,workoutPreference:{mode:'fixed',version:0}},
 '/api/training':feed,'/api/logs':{logs:[]},'/api/favorites':{favorites:[]},'/api/onboarding':onboarding,
 '/api/media':{videos:[],canManageDemo:false},
 '/api/exercises':{items:[],assigned:[],canCreate:false},'/api/messages':{ownerId:'synthetic-ui3',threads:[{clientId:'synthetic-ui3',name:'Synthetic trainee',channel:'training',unread:2,latestAt:now,available:true}]},
 '/api/services':{services:defaultServices},'/api/notifications':{ownerId:'synthetic-ui3',enabled:false,items:[]},
 '/api/activity':{accountScope:'synthetic-ui3',connection:null,days:[{date:day,timezone:'Asia/Jerusalem',startAt:now,endAt:now,steps:8420,observedAt:now,partial:true,method:'healthkit_cumulative',provenance:['Synthetic fixture']}],goal:{dailyTarget:10000,weeklyTarget:8000,version:1},shares:[],summary:{today:8420,weeklyAverage:8420,observedDays:1}},
 '/api/wellness':{viewerId:'synthetic-ui3',ownerId:'synthetic-ui3',records:[{id:'synthetic-readiness',kind:'readiness',slot:day,day,data:{sleep:7,energy:7,stress:3,note:''},version:1,authorName:'Synthetic trainee',updatedAt:now},{id:'synthetic-rehab',kind:'rehab',slot:day,day,data:{region:'כתף',side:'שמאל',motion:'הרמה קדמית',response:'ללא אימון',pain:4,rom:90,functionScore:6,note:'נתון בדיקה סינתטי'},version:1,authorName:'Synthetic trainee',updatedAt:now}],self:true,canNutrition:false,canPlan:false,canReturn:false,today:day,summary:null,nutritionShared:false},
 '/api/care':{profile:{userId:medicalTimelineMode?feed.ownerId:'synthetic',name:'חשבון בדיקה מקומי',goal:'בדיקת ממשק',experience:'מתחיל',equipment:'משקולות',days:3,version:1,updatedAt:now},connections:[{id:'synthetic-coach',name:'מאמן בדיקה',role:'coach'}],notes:[],programs:[],activeProgramId:null,checkins:[],training:feed,canViewMedical:false,canViewNutrition:false,canPlanNutrition:false,viewerRole:null,week:day},
 '/api/appointments':{viewerId:'synthetic-doctor',ownerId:'synthetic',appointments:[{id:'synthetic-appointment',clientId:'synthetic',clientName:'חשבון בדיקה',serviceId:'medical-video',title:'פגישת בדיקה סינתטית',provider:'tamir',duration:30,priceAgorot:30000,preference:'מועד בדיקה',state:'scheduled',startsAt:new Date(Date.now()+86400000).toISOString(),endsAt:new Date(Date.now()+88200000).toISOString(),meetingUrl:'https://example.test/synthetic-consultation',staffNote:'',paymentState:'unpaid',paymentReference:'',version:1,createdAt:now,updatedAt:now,calendarStatus:'error'}],nextOffset:null,total:1},
};
// Probe is injected only into this synthetic Vite fixture, never production files.
const controllerProbe={name:'synthetic-workout-controller',enforce:'pre',transform(code,id){
 if(!offline||!id.replaceAll('\\','/').split('?')[0].endsWith('/hooks/use-training.ts'))return;
 // Other controller fields can precede split. Match the return that contains it.
 const field=code.indexOf('split,saveSplit,');
 const start=code.lastIndexOf('  return {',field),end=code.indexOf('};',start)+2;
 if(field<0||start<0||end<=field)throw new Error('Synthetic controller probe could not find the return object');
 return code.slice(0,start)+code.slice(start,end).replace('return {','const syntheticController = {')+"\n if(typeof window!=='undefined')window.__workoutController=syntheticController;return syntheticController;"+code.slice(end);
}};
const server=await createServer({configFile:false,cacheDir:resolve('.sites-runtime/ui3-vite-cache'),define:{'process.env.NEXT_PUBLIC_DC_ANATOMY_TARGET':JSON.stringify('local-development')},resolve:{alias:{'@':resolve('.')}},root:fixture,publicDir:resolve('public'),plugins:[controllerProbe,react()],server:{watch:null,host:'127.0.0.1',port:0,strictPort:false,fs:{allow:[resolve('.')]}}});
let browser,trainingFixture,bootstrapGate=null,failSetWrites=false,failTrainingReads=false,patchGate=null,releasePatch=null,trainingReads=0,portraitAccountGate=null,doctorDashboardGate=null,doctorDashboardDenied=false;const cleanups=[],errors=[],checks=[],workoutChecks=[];
try{
 await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;browser=(voiceSetMode||process.env.DC_SELF_SETS_ONLY==='1')&&process.env.DC_EDITOR_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.DC_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:390,height:900},reducedMotion:'reduce'});
 await context.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.pathname==='/lab-motion/index.html'&&u.origin===origin)return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><h1>Powerlifting Judge fixture</h1>'});
  if(u.hostname!=='127.0.0.1')return route.abort();
  if(u.pathname==='/api/account'&&portraitAccountGate)await portraitAccountGate;
  if(u.pathname==='/api/dashboard'&&doctorDashboardGate)await doctorDashboardGate;
  if(u.pathname==='/api/dashboard'&&doctorDashboardDenied)return route.fulfill({status:403,json:{error:'Synthetic permission change'}});
  // The synthetic shell must serve the current bootstrap contract, not a false 401.
  // Stateful workout fixtures deliberately exercise the supported legacy fallback.
  if(u.pathname==='/api/training/bootstrap'&&r.method()==='GET'){
   if(bootstrapGate)await bootstrapGate;
   if(trainingFixture)return route.fulfill({status:404,json:{error:'Synthetic legacy training route'}});
   return route.fulfill({json:{program:responses['/api/program'],feed:responses['/api/training'],logs:responses['/api/logs'].logs,favorites:responses['/api/favorites'].favorites}});
  }
  if(u.pathname==='/api/training'&&trainingFixture){
   if(r.method()==='GET')trainingReads++;
   if(failTrainingReads&&r.method()==='GET')return route.fulfill({status:503,json:{error:'Synthetic complete disconnection'}});
   if(failSetWrites&&r.method()==='PATCH'&&r.postDataJSON()?.action==='set')return route.fulfill({status:503,json:{error:'Synthetic offline write failure'}});
   if(patchGate&&r.method()==='PATCH')await patchGate;
   // Reproduce slow persistence of the corrected load. The local summary can
   // already display 61.5 while the disposable store still holds 60.
   if(workout4&&r.method()==='PATCH'&&r.postDataJSON().weight===61.5)await new Promise(resolve=>setTimeout(resolve,1250));
   try{const json=r.method()==='GET'?await trainingFixture.training.feed(client.userId):r.method()==='PATCH'?{session:await trainingFixture.training.patch(client.userId,r.postDataJSON())}:null;
    return route.fulfill({status:json?200:405,json:json??{error:'Unsupported synthetic training operation'}});
   }catch(e){return route.fulfill({status:e.status??400,json:{error:e.message}});}
  }
  if(trainingFixture&&u.pathname==='/api/messages'&&r.method()==='GET'&&!u.searchParams.has('client'))return route.fulfill({status:200,json:{ownerId:client.userId,threads:[]}});
  if(trainingFixture&&u.pathname==='/api/wellness'&&r.method()==='GET')return route.fulfill({status:200,json:{...responses['/api/wellness'],viewerId:client.userId,ownerId:client.userId}});
  if(u.pathname==='/api/progress/monthly'){
   if(r.method()!=='GET')return route.fulfill({status:405,json:{error:'Unsupported synthetic monthly operation'}});
   try{
    const month=u.searchParams.get('month');
    if(trainingFixture)return route.fulfill({json:await readMonthlyProgress(trainingFixture.db,client.userId,month)});
    const w=monthWindows(month),sessions=responses['/api/training'].history;
    return route.fulfill({json:monthlyComparison('synthetic-ui3',w.month,monthMetrics(sessions,w.current),monthMetrics(sessions,w.previous))});
   }catch(e){return route.fulfill({status:e.status??400,json:{error:e.message}});}
  }
  if(u.pathname==='/api/progress'){
   if(trainingFixture){try{const store=weeklyProgressStore(trainingFixture.db),data=r.method()==='GET'?await store.report(client,client.userId,u.searchParams.get('week')??undefined):r.method()==='POST'?await store.saveGoal(client,r.postDataJSON()):null;return route.fulfill({status:data?200:405,json:data??{error:'Unsupported synthetic progress operation'}});}catch(e){return route.fulfill({status:e.status??400,json:{error:e.message}});}}
   const week=u.searchParams.get('week')??currentWeek(),sessions=responses['/api/training'].history,planned=4;
   return route.fulfill({status:r.method()==='GET'?200:405,json:{...weeklyProgress(sessions,[],week,planned),ownerId:'synthetic-ui3',self:true,goalVersion:1,smart:weeklySmartSummary(sessions,week,planned,false),nextGoal:week===currentWeek()?{week:shiftDay(week,7),planned:3,version:1}:null}});
  }
  if(consultationSummaryMode&&u.pathname==='/api/appointments'){
   const a=consultationAppointment();
   if(r.method()==='POST'){const p=r.postDataJSON();assert.equal(p.action,'complete');assert.equal(p.expectedViewerId,'synthetic-doctor');assert.equal(p.id,timelineVisit);consultationStatus='completed';consultationVersion++;return route.fulfill({json:{appointment:consultationAppointment()}});}
   const manage=u.searchParams.get('manage')==='1',view=u.searchParams.get('view');
   return route.fulfill({json:{viewerId:manage?'synthetic-doctor':undefined,ownerId:manage?undefined:a.clientId,appointments:manage&&(view==='history')!==(consultationStatus==='completed')?[]:[a],canComplete:consultationActor==='clinician',canConfigureCalendar:false,pendingCount:0,nextOffset:null}});
  }
  if(consultationSummaryMode&&u.pathname==='/api/consultation-workspace'){
   assert.equal(consultationActor,'clinician');
   return route.fulfill({json:{clientId:u.searchParams.get('client'),appointmentId:timelineVisit,background:{age:'40',history:'Synthetic clinical history',additionalHistory:'',medications:'Synthetic medication',allergies:'Synthetic allergy',priorInjuries:'',priorSurgeries:'',restrictions:'',reportedDiagnosis:'',updatedAt:now},documents:[{id:timelineDoc,filename:'Synthetic recent medical file.pdf',category:'blood',createdAt:now,reviewState:'pending'}],previous:{appointmentId:timelineNote,title:'Synthetic previous visit',startsAt:'2026-11-18T10:00:00Z',summary:{version:1,state:'shared',authorName:'Synthetic clinician',createdAt:'2026-11-18T10:00:00Z',content:{reason:'Synthetic previous reason',findings:'',recommendations:'Synthetic previous recommendation',trainingLimitations:'',tests:'',followupDate:''}}}}});
  }
  if(consultationSummaryMode&&u.pathname==='/api/consultation-preparation'){
   const isPatient=consultationActor==='patient',canEdit=isPatient&&consultationStatus==='scheduled',doc={id:timelineDoc,filename:'Synthetic existing preparation.pdf',category:'blood'};
   if(r.method()==='POST'){assert.ok(canEdit);const p=r.postDataJSON();assert.equal(p.appointmentId,timelineVisit);assert.equal(p.version,preparation.version);assert.equal(p.confirmed,true);preparation={version:p.version+1,submittedAt:now,content:p.content};}
   return route.fulfill({json:{appointmentId:timelineVisit,clientId:u.searchParams.get('client')??r.postDataJSON()?.clientId,isPatient,canEdit,...preparation,documents:preparation.content.documentIds.includes(timelineDoc)?[doc]:[],availableDocuments:canEdit?[doc]:[]}});
  }
  if(consultationSummaryMode&&u.pathname==='/api/consultation-summary'){
   if(summaryDenied)return route.fulfill({status:403,json:{error:'Synthetic permission revoked'}});
   if(r.method()==='POST'){assert.equal(consultationActor,'clinician');const p=r.postDataJSON();assert.equal(p.appointmentId,timelineVisit);assert.equal(p.clientId,timelineClient);assert.equal(p.version,summaryRows.length);if(p.state==='shared'){assert.equal(consultationStatus,'completed');assert.equal(p.confirmed,true);}summaryWrites++;summaryRows.push({version:p.version+1,state:p.state,content:p.content,authorName:'Synthetic clinician',createdAt:new Date().toISOString()});if(p.state==='shared')patientProgress={acknowledgedAt:null,items:(p.content.actions??[]).map(a=>({...a,revision:0,reportedDone:false,updatedAt:null,documents:[]}))};return route.fulfill({json:summaryResponse(p.clientId)});}
   return route.fulfill({json:summaryResponse(u.searchParams.get('client'))});
  }
  if(consultationSummaryMode&&u.pathname==='/api/consultation-reminders'){
   const shared=summaryRows.filter(x=>x.state==='shared').at(-1);
   return route.fulfill({json:{ownerId:feed.ownerId,today:day,limited:false,items:shared&&consultationActor==='patient'?patientProgress.items.filter(i=>!i.reportedDone).map(i=>({appointmentId:timelineVisit,clientId:feed.ownerId,clientName:'Synthetic patient',itemId:i.id,title:i.title,dueDay:i.dueDay??null,summaryVersion:shared.version})):[]}});
  }
  if(consultationSummaryMode&&u.pathname==='/api/consultation-patient-progress'){
   if(summaryDenied)return route.fulfill({status:403,json:{error:'Synthetic denied'}});
   const shared=summaryRows.filter(x=>x.state==='shared').at(-1);if(!shared)return route.fulfill({json:{items:[],limited:false}});
   const owner=u.searchParams.get('client')??(consultationActor==='clinician'?timelineClient:feed.ownerId);
   if(r.method()==='POST'){assert.equal(consultationActor,'patient');const p=r.postDataJSON();assert.equal(p.summaryVersion,shared.version);assert.equal(p.confirmed,true);if(p.action==='acknowledge')patientProgress.acknowledgedAt=now;else{const item=patientProgress.items.find(x=>x.id===p.itemId);assert.ok(item);assert.equal(p.revision,item.revision);item.revision++;item.updatedAt=now;if(p.action==='report')item.reportedDone=p.done;else if(p.action==='attach'){const doc=patientFiles.find(f=>f.id===p.documentId);assert.ok(doc);item.documents.push({id:doc.id,filename:doc.filename,category:doc.category});}}}
   if(!u.searchParams.has('appointment')&&r.method()==='GET')return route.fulfill({json:{items:[{appointmentId:timelineVisit,title:'Synthetic consultation',startsAt:'2026-11-30T10:00:00Z',summaryVersion:shared.version,acknowledgedAt:patientProgress.acknowledgedAt,taskCount:patientProgress.items.length,reportedCount:patientProgress.items.filter(i=>i.reportedDone).length}],limited:false}});
   return route.fulfill({json:{appointmentId:timelineVisit,clientId:owner,summaryVersion:shared.version,isPatient:consultationActor==='patient',canRespond:consultationActor==='patient',...patientProgress}});
  }
  if(consultationSummaryMode&&u.pathname==='/api/documents'&&consultationActor==='patient'){
   if(r.method()==='POST'){const p=r.postDataJSON();patientFiles.push({id:p.id,clientId:p.clientId,uploaderId:p.clientId,uploaderName:'Synthetic patient',purpose:'medical',category:p.category,filename:p.filename,mime:p.mime,bytes:p.bytes,createdAt:now,canArchive:true});return route.fulfill({json:{id:p.id,status:'uploading'}});}
   return route.fulfill({json:{documents:patientFiles}});
  }
  if(consultationSummaryMode&&u.pathname.startsWith('/api/documents/')&&r.method()==='PUT'&&consultationActor==='patient')return route.fulfill({json:{ok:true}});
  if(medicalTimelineMode&&u.pathname==='/api/medical-timeline'){
   timelineReads++;if(!timelineAllowed)return route.fulfill({status:403,json:{error:'Synthetic consent revoked'}});
   const owner=u.searchParams.get('client')??feed.ownerId;
   const shared=consultationSummaryMode?summaryRows.filter(x=>x.state==='shared').at(-1):null;
   return route.fulfill({json:u.searchParams.has('visit')?{clientId:owner,visit:{id:timelineVisit,title:'Synthetic consultation',state:consultationSummaryMode?consultationStatus:'completed',startsAt:'2026-11-30T10:00:00Z',createdAt:'2026-11-29T10:00:00Z',staffNote:'Synthetic recorded team update',feedbackResponse:''}}:{clientId:owner,events:shared?[...timelineEvents,{id:'consultation-summary:'+timelineVisit,kind:'consultation_summary',recordId:timelineVisit,at:shared.createdAt,label:'Synthetic consultation',state:'shared',actor:'Synthetic clinician'}]:timelineEvents,limited:false}});
  }
  if(medicalTimelineMode&&u.pathname==='/api/care/team'){
   const bundle={...responses['/api/care'],viewerId:'synthetic-ui3',profile:{...responses['/api/care'].profile,userId:timelineClient,name:'Synthetic patient'},training:{...feed,ownerId:timelineClient,active:null},canViewMedical:timelineClinical,viewerRole:timelineClinical?'clinician':'coach',canManagePrograms:false};
   return route.fulfill({json:u.searchParams.has('client')?bundle:{viewerId:'synthetic-ui3',me:{email:'synthetic@example.invalid',name:'Synthetic clinician',role:timelineClinical?'clinician':'coach'},canManage:false,clients:[{userId:timelineClient,name:'Synthetic patient',goal:'Synthetic goal',pendingCheckins:0,pendingVideos:0}],staff:[]}});
  }
  if(medicalTimelineMode&&u.pathname==='/api/passport'){
   const owner=u.searchParams.get('client')??feed.ownerId;
   return route.fulfill({json:{clientId:owner,name:'Synthetic patient',self:!u.searchParams.has('client'),answers:{},answersUpdatedAt:null,details:null,version:0,updatedAt:null,notes:[{id:timelineNote,authorName:'Synthetic clinician',content:'Synthetic shared recommendation',createdAt:'2026-11-24T10:00:00Z'}],reviews:[],episodes:[{id:timelineEpisode,data:timelineEpisodeRecord.data,updatedAt:timelineEpisodeRecord.updatedAt}],documents:[{id:timelineDoc,clientId:owner,uploaderId:owner,uploaderName:'Synthetic patient',purpose:'medical',category:'blood',filename:'Synthetic blood result.pdf',mime:'application/pdf',bytes:16,createdAt:'2026-11-25T10:00:00Z',canArchive:false,review:{state:'reviewed',version:2,reviewerName:'Synthetic clinician',updatedAt:'2026-11-28T10:00:00Z',sharedNote:'Synthetic current document comment'}}]}});
  }
  if(medicalTimelineMode&&u.pathname==='/api/wellness')return route.fulfill({json:{...responses['/api/wellness'],self:!u.searchParams.has('client'),records:[...responses['/api/wellness'].records,timelineEpisodeRecord,timelineReturn],returnHistory:[{...timelineReturn,baseline:false}],returnHistoryTotals:{[timelineEpisode]:1},returnHistoryTotal:1}});
  if(medicalTimelineMode&&u.pathname==='/api/team-tasks')return route.fulfill({json:{tasks:[],options:[],today:day,selfEmail:'synthetic@example.invalid'}});
  if(medicalTimelineMode&&u.pathname==='/api/documents/lifecycle')return route.fulfill({json:{documents:[]}});
  if(medicalTimelineMode&&u.pathname==='/api/pain-modifications')return route.fulfill({json:{ownerId:timelineClient,reviews:[]}});
  if(process.env.DC_DOCTOR_HOME_ONLY==='1'&&u.pathname==='/api/medical-followups'&&r.method()==='POST'){
   const p=r.postDataJSON(),data=responses[u.pathname],item=data?.items?.find(x=>x.id===p.id&&x.version===p.version);if(!item)return route.fulfill({status:409,json:{error:'Synthetic conflict'}});
   if(p.action==='complete')data.items=data.items.filter(x=>x.id!==p.id);else if(p.action==='reschedule'){item.dueDay=p.dueDay;item.version++;item.coordination='open';}else return route.fulfill({status:400,json:{error:'Synthetic invalid action'}});
   return route.fulfill({json:{ok:true}});
  }
  if(u.pathname.startsWith('/api/')){
   if(u.pathname==='/api/onboarding'&&r.method()==='POST'&&r.postDataJSON()?.action==='tour'){
    const current=responses['/api/onboarding'];if(current.intake?.completed)current.intake.tourCompleted=true;
    return route.fulfill({status:200,json:current});
   }

   if(u.pathname==='/api/preferences/home'&&r.method()==='POST'){
    const payload=r.postDataJSON(),old=responses['/api/preferences/home'];if(payload.expectedOwnerId!==old.ownerId||payload.version!==old.version)return route.fulfill({status:409,json:{error:'Synthetic layout conflict'}});
    responses['/api/preferences/home']={...old,version:old.version+1,arrangement:payload.arrangement};return route.fulfill({status:200,json:responses['/api/preferences/home']});
   }
   if(u.pathname==='/api/notifications'&&u.searchParams.get('settings')==='1'&&r.method()==='GET')return route.fulfill({status:200,json:{version:0,pushSupported:false,preferences:{categories:{training:true,progress:true,team:true,appointments:true,rehab:true},quietEnabled:false,quietStart:'22:00',quietEnd:'08:00'}}});
   if(u.pathname==='/api/notifications'&&r.method()==='POST'){
    const payload=r.postDataJSON(),old=responses['/api/notifications'];if(payload.action!=='dismiss'||payload.expectedOwnerId!==old.ownerId)return route.fulfill({status:409,json:{error:'Synthetic notification conflict'}});
    responses['/api/notifications']={...old,items:old.items.filter(i=>i.id!==payload.id)};return route.fulfill({status:200,json:{ok:true}});
   }
   if(r.method()!=='GET')return route.fulfill({status:405,json:{error:'Synthetic screenshot fixture does not accept mutations'}});
   const headers=trainingFixture&&['/api/program','/api/logs','/api/favorites'].includes(u.pathname)
    ?{'X-DC-Training-Owner':encodeURIComponent(client.userId)}:undefined;
   const value=responses[u.pathname];return route.fulfill({status:value?200:401,headers,json:value??{error:'No synthetic data for this resource'}});
  }
  return route.continue();
 });
 const page=await context.newPage();const duplicateKeyErrors=[];page.on('console',m=>{if(m.type()==='error'&&m.text().includes('Encountered two children with the same key'))duplicateKeyErrors.push(m.text());});page.setDefaultTimeout(120000);page.setDefaultNavigationTimeout(120000);page.on('pageerror',e=>{errors.push(e.message);console.error('Browser error:',e.message);});
 if(consultationSummaryMode){
  page.setDefaultTimeout(25000);const cases=[];
  const panel=()=>page.locator('[data-consultation-summary="'+timelineVisit+'"]').first();
  const editor=()=>panel().locator('[data-consultation-editor]');
  const shared=()=>panel().locator('[data-consultation-shared]');
  const field=key=>editor().locator('[data-consultation-field='+key+']');
  const save=state=>editor().locator('[data-consultation-save='+state+']');
  const setRole=role=>{consultationActor=role;responses['/api/account']={signedIn:true,canManageServices:role==='clinician',careRole:role==='clinician'?'clinician':null};if(role==='clinician')responses['/api/user-management']={permission:'owner'};else delete responses['/api/user-management'];};
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:900});consultationStatus='scheduled';consultationVersion=1;summaryRows=[];summaryWrites=0;summaryDenied=false;patientProgress={acknowledgedAt:null,items:[]};patientFiles=[];preparation={version:0,submittedAt:null,content:{changes:'',questions:'',documentIds:[]}};
   const en=language==='en',base=origin+'/?lang='+language+'&summaryWidth='+width;
   setRole('clinician');await page.goto(base+'#appointments');await panel().locator(':scope > summary').click();await editor().waitFor();
   const workspace=panel().locator('[data-consultation-workspace]');await workspace.waitFor();await panel().locator('[data-workspace-background]').getByText('Synthetic medication',{exact:true}).waitFor();await panel().locator('[data-workspace-previous]').getByText('Synthetic previous recommendation',{exact:true}).waitFor();assert.equal(await panel().locator('[data-consultation-preparation]').count(),1);assert.equal(await page.locator('[data-consultation-preparation]').count(),1);
   const file=panel().locator('[data-workspace-documents] article a');assert.match(await file.getAttribute('href'),/inline=1/);assert.equal(await file.getAttribute('target'),'_blank');
   await workspace.locator('[data-workspace-jump=editor]').click();assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('dc-consultation-workspace-writing')),true);
   await workspace.locator('[data-workspace-jump=context]').click();assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('dc-consultation-workspace-context')),true);
   assert.equal(await save('shared').isDisabled(),true);
   // Synthetic on-device implementation: never requests microphone or uses a remote service.
   await page.evaluate(()=>{
    window.__dictationCalls={started:0,stopped:0,aborted:0,local:false};
    class SyntheticLocalRecognition{
     processLocally=false;lang='';continuous=false;interimResults=false;
     static async available(options){return options.processLocally===true?'available':'unavailable';}
     start(){if(!this.processLocally)throw new Error('Remote recognition must never start');window.__dictationCalls.started++;window.__dictationCalls.local=true;
      this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:'Synthetic reason for visit'}},{isFinal:false,0:{transcript:'discarded interim'}}]});}
     stop(){window.__dictationCalls.stopped++;this.onend?.();}abort(){window.__dictationCalls.aborted++;}
    }
    Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:SyntheticLocalRecognition});
   });
   await editor().locator('[data-dictation-open=reason]').click();
   if(width===390)await checkLocalDictationRecovery(page,'dictation',language,gate=>{bootstrapGate=gate;});
   assert.equal(await save('draft').isDisabled(),true);await editor().locator('[data-dictation-start]').click();
   await page.waitForFunction(()=>document.querySelector('[data-dictation-transcript]')?.value==='Synthetic reason for visit');
   assert.equal(await field('reason').inputValue(),'');assert.equal(await editor().locator('[data-dictation-review]').isDisabled(),true);
   await editor().locator('[data-dictation-start]').click();await editor().locator('[data-dictation-review]').click();
   assert.equal(await editor().locator('[data-dictation-review-field=reason]').inputValue(),'Synthetic reason for visit');
   await editor().locator('[data-dictation-apply]').click();assert.equal(await field('reason').inputValue(),'Synthetic reason for visit');
   assert.deepEqual(await page.evaluate(()=>window.__dictationCalls),{started:1,stopped:1,aborted:0,local:true});
   // Closing a summary must abort a live microphone and must not apply the transcript.
   await editor().locator('[data-dictation-open=findings]').click();await editor().locator('[data-dictation-start]').click();
   await page.waitForFunction(()=>window.__dictationCalls.started===2);
   await panel().locator(':scope > summary').click();await page.waitForFunction(()=>window.__dictationCalls.aborted===1);
   await panel().locator(':scope > summary').click();await editor().locator('[data-dictation-review]').waitFor();
   page.once('dialog',dialog=>dialog.accept());
   await editor().locator('[data-consultation-dictation]').getByRole('button',{name:en?'Close':'סגירה',exact:true}).click();
   assert.equal(await field('findings').inputValue(),'');assert.equal(summaryWrites,0);
   // Legacy/server-only recognition must not be invoked; native keyboard/manual input fallback.
   await page.evaluate(()=>{class LegacyRecognition{start(){window.__dictationCalls.started++;}}Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:LegacyRecognition});Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:LegacyRecognition});});
   await editor().locator('[data-dictation-open=full]').click();await editor().locator('[data-dictation-start]').click();
   await page.waitForFunction(()=>document.querySelector('[data-dictation-transcript]')?.readOnly===false);
   assert.equal(await page.evaluate(()=>window.__dictationCalls.started),2);
   await editor().locator('[data-dictation-transcript]').fill(en?'Synthetic restriction\nFindings: Synthetic observed finding\nRecommendations: Synthetic documented advice\nTests: Synthetic investigation':'Synthetic restriction\nממצאים: Synthetic observed finding\nהמלצות: Synthetic documented advice\nבדיקות: Synthetic investigation');
   await editor().locator('[data-dictation-review]').click();assert.equal(await editor().locator('[data-dictation-apply]').isDisabled(),true);
   assert.equal(await editor().locator('[data-dictation-unassigned]').inputValue(),'Synthetic restriction');
   await editor().locator('[data-consultation-dictation] select').selectOption('trainingLimitations');await editor().locator('[data-dictation-assign]').click();
   assert.equal(await editor().locator('[data-dictation-review-field=trainingLimitations]').inputValue(),'Synthetic restriction');
   await editor().locator('[data-dictation-apply]').click();assert.equal(summaryWrites,0);
   assert.equal(await field('reason').inputValue(),'Synthetic reason for visit');assert.equal(await field('findings').inputValue(),'Synthetic observed finding');assert.equal(await field('recommendations').inputValue(),'Synthetic documented advice');assert.equal(await field('trainingLimitations').inputValue(),'Synthetic restriction');assert.equal(await field('tests').inputValue(),'Synthetic investigation');await field('followupDate').fill('2026-12-15');
   await editor().locator('[data-consultation-task-new]').fill('Synthetic laboratory task');await editor().locator('[data-consultation-task-add]').click();await editor().locator('[data-consultation-task-due]').first().fill('2026-12-10');await editor().locator('[data-consultation-task-new]').fill('Synthetic rehab task');await editor().locator('[data-consultation-task-add]').click();
   await save('draft').click();await editor().locator('small').filter({hasText:en?'Private draft saved':'טיוטה פרטית נשמרה'}).waitFor();await page.waitForFunction(()=>document.querySelector('[data-consultation-field=reason]')?.value==='Synthetic reason for visit'&&document.querySelector('[data-consultation-save=draft]')?.disabled===true);
   assert.equal(summaryWrites,1);assert.equal(summaryRows[0].state,'draft');assert.equal(await shared().count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await editor().screenshot({path:join(evidence,'draft-'+language+'-'+width+'.png')});
   setRole('patient');await page.goto(base+'&patient=draft#appointments');await panel().locator(':scope > summary').click();await panel().locator('[data-consultation-empty]').waitFor();assert.equal(await editor().count(),0);assert.equal(await panel().locator('[data-consultation-workspace]').count(),0);assert.equal(await panel().getByText('Synthetic reason for visit',{exact:true}).count(),0);
   const prep=()=>page.locator('[data-consultation-preparation="'+timelineVisit+'"]').first();
   await prep().locator('[data-preparation-changes]').fill('Synthetic pre-visit change');await prep().locator('[data-preparation-questions]').fill('Synthetic pre-visit question');
   await prep().locator('[data-preparation-document]').selectOption(timelineDoc);await prep().locator('[data-preparation-link]').click();await prep().locator('[data-preparation-share]').click();
   await page.waitForFunction(()=>document.querySelector('[data-preparation-share]')?.disabled===true&&document.querySelector('[data-preparation-changes]')?.value==='Synthetic pre-visit change');
   assert.equal(preparation.version,1);assert.deepEqual(preparation.content.documentIds,[timelineDoc]);assert.equal(preparation.content.questions,'Synthetic pre-visit question');
   setRole('clinician');await page.goto(base+'&complete=1#appointments');await panel().locator(':scope > summary').click();await prep().getByText('Synthetic pre-visit change',{exact:true}).waitFor();assert.equal(await prep().locator('[data-preparation-share]').count(),0);assert.match(await prep().getByRole('link',{name:'Synthetic existing preparation.pdf'}).getAttribute('href'),/inline=1/);await page.locator('.appointment-card').getByRole('button',{name:en?'Mark appointment completed':'סימון המפגש כהסתיים',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('[data-consultation-summary]'));
   await page.getByRole('button',{name:en?'Consultation history':'היסטוריית ייעוצים',exact:true}).click();const record=page.locator('.care-stack details').filter({has:page.locator('[data-consultation-summary="'+timelineVisit+'"]')}).first();await record.locator(':scope>summary').click();await panel().locator(':scope > summary').click();await editor().waitFor();
   assert.equal(await field('reason').inputValue(),'Synthetic reason for visit');assert.equal(await save('shared').isDisabled(),true);
   await editor().locator('[data-consultation-confirm]').check();await save('shared').click();await shared().waitFor();assert.equal(summaryRows.length,2);assert.equal(summaryRows[1].state,'shared');assert.equal(summaryWrites,2);assert.ok(await shared().getByText('Synthetic observed finding',{exact:true}).isVisible());
   setRole('patient');await page.goto(base+'&patient=shared#history?timeline=1');const ev=page.locator('[data-timeline-event="consultation-summary:'+timelineVisit+'"] button');await ev.waitFor();await ev.click();await shared().waitFor();assert.equal(await editor().count(),0);assert.ok(await shared().getByText('Synthetic documented advice',{exact:true}).isVisible());
   const progress=panel().locator('[data-consultation-patient-progress]');await progress.locator('[data-consultation-ack]').waitFor();assert.equal(patientProgress.acknowledgedAt,null);assert.equal(patientProgress.items.length,2);assert.equal(patientProgress.items[0].dueDay,'2026-12-10');await progress.getByText('2026-12-10',{exact:true}).waitFor();
   await progress.locator('[data-consultation-ack]').click();await page.waitForFunction(()=>!document.querySelector('[data-consultation-ack]'));assert.ok(patientProgress.acknowledgedAt);
   const task=progress.locator('[data-consultation-task]').first();await task.locator('[data-task-report]').click();await page.waitForFunction(()=>document.querySelector('[data-task-count]')?.textContent.includes('1/2'));assert.equal(patientProgress.items[0].reportedDone,true);
   await task.locator('[data-task-attachment]').click();const attachment=task.locator('[data-task-attachment-editor]');await attachment.locator('details > summary').click();
   await attachment.locator('input[type=file]').setInputFiles({name:'Synthetic uploaded result.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 synthetic fixture')});await attachment.locator('button[type=submit],.document-upload button').first().click();
   await page.waitForFunction(()=>document.querySelector('[data-task-document-select]')?.value);await attachment.locator('[data-task-document-link]').click();await task.getByText('Synthetic uploaded result.pdf',{exact:true}).waitFor();assert.equal(patientProgress.items[0].documents.length,1);
   const popupPromise=page.waitForEvent('popup');await shared().locator('[data-consultation-print]').click();const popup=await popupPromise;await popup.waitForLoadState();assert.match(await popup.locator('body').innerText(),/Synthetic patient/);assert.match(await popup.locator('body').innerText(),/Synthetic observed finding/);assert.match(await popup.locator('body').innerText(),/2026-12-15/);assert.match(await popup.locator('body').innerText(),/Synthetic laboratory task/);await popup.close();
   await shared().screenshot({path:join(evidence,'shared-'+language+'-'+width+'.png')});
   await page.goto(base+'&inbox=1#care?medical=professional');const inbox=page.locator('[data-consultation-actions-inbox]');await inbox.waitFor();await inbox.getByText('Synthetic consultation',{exact:true}).waitFor();assert.match(await inbox.innerText(),/1\/2/);await inbox.locator('[data-consultation-summary] > summary').click();await inbox.locator('[data-task-count]').waitFor();await page.goto(base+'&focus=1#care?medical=professional&record='+timelineVisit);await inbox.locator('[data-task-count]').waitFor();assert.equal(await inbox.locator('[data-consultation-summary]').getAttribute('open'),'');
   setRole('clinician');await page.goto(base+'&revision=1#team?client='+timelineClient+'&tab=progress');await page.locator('[data-timeline-event="consultation-summary:'+timelineVisit+'"] button').click();await editor().waitFor();await panel().locator('[data-task-count]').waitFor();assert.match(await panel().locator('[data-task-count]').innerText(),/1\/2/);assert.equal(await panel().locator('[data-task-report]').count(),0);assert.equal(await panel().locator('[data-consultation-ack]').count(),0);await panel().getByText('Synthetic uploaded result.pdf',{exact:true}).waitFor();await field('findings').fill('Synthetic private revision');await save('draft').click();await editor().locator('small').filter({hasText:en?'Private draft saved':'טיוטה פרטית נשמרה'}).waitFor();await page.waitForFunction(()=>document.querySelector('[data-consultation-field=findings]')?.value==='Synthetic private revision'&&document.querySelector('[data-consultation-save=draft]')?.disabled===true);
   assert.equal(summaryRows.length,3);assert.equal(summaryRows[2].state,'draft');assert.ok(await shared().getByText('Synthetic observed finding',{exact:true}).isVisible());
   setRole('patient');await page.goto(base+'&patient=revision#history?timeline=1');await page.locator('[data-timeline-event="consultation-summary:'+timelineVisit+'"] button').click();await shared().waitFor();assert.ok(await shared().getByText('Synthetic observed finding',{exact:true}).isVisible());assert.equal(await panel().getByText('Synthetic private revision',{exact:true}).count(),0);assert.equal(await editor().count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   cases.push({language,width,draft:true,sharing:true,pdf:true,timeline:true,privateRevision:true,appointment:true,localDictation:true,fullDictationReview:true,patientTasks:true,acknowledgment:true,documentLink:true,inbox:true});console.log('PASS structured consultation summary',language,width,theme);
  }
  setRole('clinician');summaryDenied=true;await page.goto(origin+'/?lang=en&denied=1#team?client='+timelineClient+'&tab=progress');await page.locator('[data-timeline-event="consultation-summary:'+timelineVisit+'"] button').click();await panel().locator('.care-gate').waitFor();assert.equal(await editor().count(),0);assert.equal(await shared().count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);await writeFile(join(evidence,'consultation-summary-results.json'),JSON.stringify({theme,cases,denied:true,errors},null,2));console.log(JSON.stringify({theme,consultationSummaries:cases,errors}));
 }else if(medicalTimelineMode){
  page.setDefaultTimeout(25000);
  const cases=[];
  const timeline=page.locator('.progress-timeline');
  const event=(id)=>page.locator('[data-timeline-event="'+id+'"] button.medical-timeline-event');
  const focus=async(id)=>page.waitForFunction(id=>document.activeElement?.id===id,id);
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:900});timelineAllowed=true;timelineClinical=true;
   responses['/api/account']={signedIn:true,canManageServices:false,careRole:null};
   const base=origin+'/?lang='+language+'&timelineWidth='+width;
   await page.goto(base+'#care');await page.locator('[data-file-section=timeline]').click();
   await page.waitForFunction(()=>location.hash==='#history?timeline=1');
   await page.locator('#medical-progress-timeline[open]').waitFor();await event('review:'+timelineDoc).waitFor();
   assert.equal(await timeline.locator('select').inputValue(),'all');
   await timeline.locator('select').selectOption('documents');assert.equal(await timeline.locator('[data-timeline-event]').count(),2);
   await timeline.locator('.medical-timeline-dates summary').click();await timeline.locator('input[type=date]').first().fill('2026-11-28');assert.equal(await timeline.locator('[data-timeline-event]').count(),1);
   await event('review:'+timelineDoc).click();await page.waitForFunction(()=>location.hash.startsWith('#care?medical=documents'));await focus('medical-document-'+timelineDoc);
   assert.ok(await page.getByText('Synthetic current document comment',{exact:true}).isVisible());
   await page.goto(base+'&visit=1#history?timeline=1');await event('visit:'+timelineVisit).waitFor();await event('visit:'+timelineVisit).click();await page.getByText('Synthetic recorded team update',{exact:true}).waitFor();await event('visit:'+timelineVisit).click();assert.equal(await page.locator('[data-medical-visit]').count(),0);
   responses['/api/account']={signedIn:true,canManageServices:true,careRole:'clinician'};
   await page.goto(base+'&direct=1#team?client='+timelineClient+'&tab=progress&focus=visit&record='+timelineVisit);await page.locator('[data-followup-visit] [data-medical-visit="'+timelineVisit+'"]').waitFor();await page.locator('[data-followup-visit]').getByText('Synthetic recorded team update',{exact:true}).waitFor();
   await page.goto(base+'&staff=1#team?client='+timelineClient+'&tab=summary');await page.locator('[data-staff-action=timeline]').click();await event('recommendation:'+timelineNote).waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await timeline.locator('select').selectOption('medical');assert.equal(await timeline.locator('[data-timeline-event]').count(),1);
   await event('recommendation:'+timelineNote).click();await focus('medical-recommendation-'+timelineNote);assert.ok(await page.getByText('Synthetic shared recommendation',{exact:true}).isVisible());
   await page.locator('[data-staff-return]').click();await page.locator('[data-staff-action=timeline]').click();await event('review:'+timelineDoc).waitFor();await event('review:'+timelineDoc).click();await focus('medical-document-'+timelineDoc);
   await page.locator('[data-staff-return]').click();await page.locator('[data-staff-action=timeline]').click();await event('return-revision:synthetic-return').waitFor();await event('return-revision:synthetic-return').click();await page.waitForFunction(()=>new URLSearchParams(location.hash.split('?')[1]).get('focus')==='return');
   await page.locator('[data-staff-return]').click();await page.locator('[data-staff-action=timeline]').click();await event('review:'+timelineDoc).waitFor();
   await timeline.evaluate(el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:join(evidence,'medical-timeline-'+language+'-'+width+'.png')});
   cases.push({language,width,patient:true,staff:true,filters:true,visit:true,document:true,recommendation:true,rehab:true});console.log('PASS medical timeline',language,width,theme);
  }
  timelineAllowed=false;await timeline.getByRole('button',{name:'Refresh timeline',exact:true}).click();await timeline.getByRole('alert').filter({hasText:'Medical events are currently unavailable'}).waitFor();assert.equal(await timeline.locator('[data-timeline-category=documents]').count(),0);
  timelineClinical=false;responses['/api/account']={signedIn:true,canManageServices:false,careRole:'coach'};const reads=timelineReads;
  await page.goto(origin+'/?lang=en&role=limited#team?client='+timelineClient+'&tab=progress');await timeline.locator('select').waitFor();assert.equal(await timeline.locator('option[value=documents]').count(),0);assert.equal(timelineReads,reads);
  assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);await writeFile(join(evidence,'medical-timeline-results.json'),JSON.stringify({theme,cases,revoked:true,limitedRole:true,errors},null,2));console.log(JSON.stringify({theme,medicalTimeline:cases,errors}));
 }else if(process.env.DC_DOCTOR_HOME_ONLY==='1'){
  const account={signedIn:true,canManageServices:true,careRole:'clinician'};
  const reports={week:day,completedThisWeek:1,completedTotal:3,lastCompletedAt:now,programTitle:'Synthetic plan',programStarted:true,pendingCheckins:2};
  const dashboard={role:'clinician',canAdmin:false,newUsers:1,unread:3,clients:[{id:'synthetic-client',name:'Synthetic patient',phone:'',createdAt:now,unread:3,activity:reports,appointments:[{id:'today',title:'Synthetic visit',state:'scheduled',startsAt:now,paymentState:'unpaid'},{id:'other',title:'Later',state:'scheduled',startsAt:new Date(Date.now()+86400000).toISOString(),paymentState:'unpaid'}]}],reviews:[],requests:[],audit:[]};
  const pendingFile={id:'synthetic-doc',clientId:'synthetic-client',clientName:'Synthetic patient',filename:'Synthetic medical document.pdf',category:'blood',createdAt:now,review:{state:'pending',version:0,reviewerName:null,updatedAt:null,sharedNote:''}};
  responses['/api/dashboard']=dashboard;responses['/api/medical-labs']={items:[],limited:false};responses['/api/messages']={ownerId:'synthetic-doctor',threads:[{clientId:'synthetic-client',name:'Synthetic patient',channel:'medical',unread:3,latestAt:now,available:true}]};responses['/api/appointments']={...responses['/api/appointments'],appointments:dashboard.clients[0].appointments.map(a=>({...responses['/api/appointments'].appointments[0],...a})),nextOffset:null};responses['/api/documents/reviews']={items:[pendingFile],limited:false};responses['/api/staff-review-queue']={items:[],limited:false};
  responses['/api/user-management']={permission:'owner',users:[]};responses['/api/account']=account;
  const cases=[];
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   responses['/api/consultation-reminders']={ownerId:'synthetic-doctor',today:day,limited:false,items:[{appointmentId:'synthetic-linked-visit',clientId:'synthetic-client',clientName:'Synthetic patient',itemId:'synthetic-task',title:'Synthetic overdue task',dueDay:shiftDay(day,-1),summaryVersion:1}]};
   responses['/api/medical-followups']={today:day,limited:false,items:[{id:'followup-1',appointmentId:'synthetic-linked-visit',clientId:'synthetic-client',clientName:'Synthetic patient',dueDay:day,state:'open',version:1,coordination:'open'},{id:'followup-2',appointmentId:'synthetic-linked-visit-2',clientId:'synthetic-client',clientName:'Synthetic second patient',dueDay:shiftDay(day,-1),state:'open',version:1,coordination:'unavailable'}]};
   await page.setViewportSize({width,height:900});
   await page.goto(origin+'/?lang='+language+'&doctorWidth='+width);
   await page.waitForFunction(()=>location.hash==='#dashboard');
   const center=page.locator('[data-doctor-home]');await center.waitFor();
   await page.waitForFunction(()=>document.querySelector('[data-doctor-metric=documents] .doctor-work-metric-number')?.textContent==='1'&&document.querySelector('[data-doctor-metric=appointments] .doctor-work-metric-number')?.textContent==='1'&&document.querySelector('[data-doctor-metric=followups] .doctor-work-metric-number')?.textContent==='2'&&document.querySelector('[data-doctor-metric=overdue-tasks] .doctor-work-metric-number')?.textContent==='1');
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-doctor-home] .doctor-work-metric-number')).map(n=>n.textContent).join(',')==='0,2,1,1,3,1,2,0');
   assert.deepEqual(await center.locator('.doctor-work-metric-number').allTextContents(),['0','2','1','1','3','1','2','0']);
   await center.locator('[data-doctor-metric=overdue-tasks]').click();assert.equal(await page.evaluate(()=>document.activeElement?.id),'doctor-overdue-tasks');assert.match(await page.locator('[data-open-consultation-task=synthetic-task] a').getAttribute('href'),/#team\?client=synthetic-client&tab=progress&focus=visit&record=synthetic-linked-visit/);
   assert.equal(await page.locator('.dc-premium-hero').count(),0,'Doctor work center is the first home, not training.');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(width<1000){const nav=page.locator('.dc-doctor-task-nav');assert.deepEqual(await nav.locator('button').evaluateAll(nodes=>nodes.map(n=>n.dataset.navTarget)),['dashboard','team','messages','appointments','more']);assert.equal(await nav.locator('[aria-current=page]').getAttribute('data-nav-target'),'dashboard');}
   await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:join(evidence,'doctor-home-'+language+'-'+width+'.png')});
   await center.locator('[data-doctor-metric=followups]').click();assert.equal(await page.evaluate(()=>document.activeElement?.id),'doctor-followups');
   const followQueue=page.locator('[data-medical-followup-queue]'),firstFollow=followQueue.locator('[data-medical-followup=followup-1]');
   assert.match(await firstFollow.locator('a').getAttribute('href'),/#team\?client=synthetic-client&tab=progress&focus=visit&record=synthetic-linked-visit/);
   await firstFollow.getByRole('button',{name:language==='en'?'Reschedule':'קביעת מועד חדש',exact:true}).click();await firstFollow.locator('input[type=date]').fill(shiftDay(day,2));
   await firstFollow.getByRole('button',{name:language==='en'?'Save new date':'שמירת מועד חדש',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-medical-followup=followup-1]')?.getAttribute('data-medical-followup')==='followup-1'&&!document.querySelector('[data-medical-followup=followup-1] input[type=date]'));
   page.once('dialog',d=>d.accept());await firstFollow.getByRole('button',{name:language==='en'?'Mark completed':'סימון כהושלם',exact:true}).click();await firstFollow.waitFor({state:'detached'});await page.waitForFunction(()=>document.querySelector('[data-doctor-metric=followups] .doctor-work-metric-number')?.textContent==='1');
   await center.locator('[data-doctor-metric=documents]').click();assert.equal(await page.evaluate(()=>document.activeElement?.id),'doctor-documents');
   await center.locator('[data-doctor-metric=reports]').click();assert.equal(await page.evaluate(()=>document.activeElement?.id),'doctor-patient-roster');
   await center.locator('[data-doctor-metric=medical]').click();assert.equal(await page.evaluate(()=>document.activeElement?.id),'doctor-medical-requests');
   await center.locator('[data-doctor-action=patients]').click();await page.waitForFunction(()=>location.hash==='#team');
   await page.locator('.dc-topbar-home').click();await center.waitFor();
   await center.locator('[data-doctor-action=personal]').click();await page.waitForFunction(()=>location.hash==='#home');await page.locator('.dc-premium-hero').waitFor();
   await page.reload();await page.locator('.dc-premium-hero').waitFor();assert.equal(await page.evaluate(()=>location.hash),'#home');
   await page.locator('.dc-topbar-home').click();await center.waitFor();
   await center.locator('[data-doctor-metric=messages]').click();await page.waitForFunction(()=>location.hash==='#messages');
   await page.locator('.dc-topbar-home').click();await center.waitFor();
   await center.locator('[data-doctor-metric=appointments]').click();await page.waitForFunction(()=>location.hash==='#appointments');
   cases.push({language,width,defaultClinical:true,deepLinks:true,personalHome:true,counts:true,taskFocus:true});console.log('PASS medical home',language,width,theme);
  }
  await page.goto(origin+'/?lang=en&installed=1#launch');await page.locator('[data-doctor-home]').waitFor();assert.equal(await page.evaluate(()=>location.hash),'#dashboard');
  // Explicit or newly chosen routes must not be hijacked by a late role response.
  await page.goto(origin+'/?lang=en#library');await page.locator('.library-toolbar').waitFor();assert.equal(await page.evaluate(()=>location.hash),'#library');
  let release;portraitAccountGate=new Promise(resolve=>{release=resolve;});
  await page.goto(origin+'/?lang=en&delay=1');await page.locator('.content .care-empty[role=status]').waitFor();
  assert.equal(await page.locator('[data-doctor-home]').count(),0);
  await page.locator('.dc-find-shortcut').click();await page.waitForFunction(()=>location.hash==='#more');release();portraitAccountGate=null;await page.locator('.dc-directory-search').waitFor();assert.equal(await page.evaluate(()=>location.hash),'#more');
  // A slow roster must not block authorized independent clinical queues or navigation.
  let releaseRoster;doctorDashboardGate=new Promise(resolve=>{releaseRoster=resolve;});
  try{
   await page.setViewportSize({width:390,height:900});
   await page.goto(origin+'/?lang=en&slowRoster=1#dashboard');
   const center=page.locator('[data-doctor-home]');await center.waitFor({timeout:10000});
   await page.waitForFunction(()=>{const count=id=>document.querySelector('[data-doctor-metric='+id+'] .doctor-work-metric-number')?.textContent;return count('documents')==='1'&&count('appointments')==='1'&&count('messages')==='3'&&count('reports')==='—'&&count('medical')==='—';},{},{timeout:10000});
   assert.equal(await center.locator('[data-doctor-action=patients]').isEnabled(),true);
  }finally{releaseRoster();doctorDashboardGate=null;}
  await page.waitForFunction(()=>document.querySelector('[data-doctor-metric=reports] .doctor-work-metric-number')?.textContent==='2');
  // A revoked permission must remove the independently mounted clinical surface.
  doctorDashboardDenied=true;await page.goto(origin+'/?lang=en&deniedRoster=1#dashboard');
  await page.getByRole('alert').filter({hasText:'Synthetic permission change'}).waitFor();
  assert.equal(await page.locator('[data-doctor-home]').count(),0);doctorDashboardDenied=false;
  // A failed document request is never represented as zero.
  delete responses['/api/documents/reviews'];delete responses['/api/appointments'];await page.goto(origin+'/?lang=en&docerror=1');await page.locator('[data-doctor-home]').waitFor();await page.waitForFunction(()=>document.querySelector('[data-doctor-metric=documents] small')?.textContent==='Currently unavailable');assert.equal(await page.locator('[data-doctor-metric=documents] .doctor-work-metric-number').innerText(),'—');await page.waitForFunction(()=>document.querySelector('[data-doctor-metric=appointments] small')?.textContent==='Currently unavailable');assert.equal(await page.locator('[data-doctor-metric=appointments] .doctor-work-metric-number').innerText(),'—');
  // Role isolation: no patient, coach, signed-out or admin-only default redirects.
  for(const role of [null,'coach','dietitian','coordinator','admin','signedOut','error']){
   responses['/api/account']=role==='error'?undefined:{signedIn:role!=='signedOut',canManageServices:role==='admin',careRole:['admin','signedOut'].includes(role)?null:role};
   if(role==='admin')responses['/api/account'].careRole=null;
   await page.goto(origin+'/?lang=en&role='+role);await page.locator('.dc-premium-hero').waitFor();
   assert.equal(await page.evaluate(()=>location.hash),'');assert.equal(await page.locator('[data-doctor-home],.dc-doctor-task-nav').count(),0);
  }
  responses['/api/account']={signedIn:true,canManageServices:false,careRole:null};await page.goto(origin+'/?lang=en&installed=patient#launch');await page.waitForFunction(()=>location.hash==='#plan');assert.equal(await page.locator('[data-doctor-home]').count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);await writeFile(join(evidence,'doctor-home-results.json'),JSON.stringify({theme,cases,roleIsolation:true,delayedRole:true,documentFailure:true,errors},null,2));console.log(JSON.stringify({theme,doctorHome:cases,errors}));
 }else if(process.env.DC_OWNER_ONLY==='1'){
  responses['/api/team-photos']={photos:[{memberId:'tamir',url:'/branding/doctorcoach-drc-v1.webp',version:1},{memberId:'nadav',url:'/branding/doctorcoach-drc-v1.webp',version:1},{memberId:'lior',url:'/branding/doctorcoach-drc-v1.webp',version:1}]};
  responses['/api/services']={services:[...defaultServices,{...defaultServices[0],id:'old-coach',provider:'nadav',title:'Retired coach service'},{...defaultServices[0],id:'old-dietitian',provider:'lior',title:'Retired dietitian service'}]};
  const cases=[];
  for(const language of ['he','en'])for(const width of [390,1440]){
   await page.setViewportSize({width,height:900});
   for(const section of ['pro','consult','contact']){
    await page.goto(origin+'/?lang='+language+'&ownerWidth='+width+'#'+section);await page.locator('.dc-ui3').waitFor();await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);
    if(section==='pro'){const names=page.locator('.team-card h2');await names.first().waitFor();assert.equal(await names.count(),2);assert.deepEqual(await names.allTextContents(),language==='he'?['ד״ר תמיר עילם','ליאור זליקסון']:['Dr. Tamir Eilam','Lior Zelikson']);assert.equal(await page.locator('.team-card').nth(1).locator('img.team-portrait').count(),0);assert.equal(await page.locator('.team-card').nth(1).locator('a[href="#nutrition"]').count(),1);}
    if(section==='consult'){await page.locator('.consultation-workspace .service-catalog .service-card').first().waitFor();assert.equal(await page.locator('.consultation-workspace .service-catalog .service-card').count(),3);}
    const content=await page.locator('main').innerText();assert.doesNotMatch(content,/נדב|Nadav|Retired coach service|Retired dietitian service/iu);assert.doesNotMatch(await page.locator('main a[href]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')).join(' ')),/nadav\.ron|liorzelikson|נדב/u);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:join(evidence,`owner-${section}-${language}-${width}.png`),fullPage:true});cases.push({language,width,section});
   }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);await writeFile(join(evidence,'owner-results.json'),JSON.stringify({cases,errors},null,2));console.log(JSON.stringify({ownerOnly:cases,errors}));
 }else if(process.env.DC_SELF_SETS_ONLY==='1'){
  page.setDefaultTimeout(25000);
  const local=platform({after:fn=>cleanups.push(fn)});await local.connect();
  let writes=0;
  await page.route(origin+'/api/program',async route=>{
   if(route.request().method()!=='POST')return route.fallback();
   writes++;
   const saved=await local.training.savePlan(client.userId,route.request().postDataJSON());
   responses['/api/program'].items=await local.training.getPlan(client.userId);
   return route.fulfill({json:{item:saved}});
  });
  responses['/api/training']={...feed,active:null};
  for(const language of ['he','en'])for(const width of configuredWidths??[320,390]){
   const before=writes;
   await local.training.savePlan(client.userId,{...item,weight:82.5,repsMax:null,targetRpe:7,targetRpes:[6,8.5,9]});
   responses['/api/program'].items=await local.training.getPlan(client.userId);
   await page.setViewportSize({width,height:900});
   await page.goto(origin+'/?lang='+language+'&setsWidth='+width+'#plan');
   const edit=async()=>{
    await page.locator('.program-rows .exercise-disclosure-toggle').first().click();
    await page.locator('.program-rows .program-row-actions .icon-label').first().click();
   };
   await edit();
   const form=page.locator('.plan-edit-form');
   const count=form.locator('[data-program-decimal=sets]');
   const amount=form.locator('[data-program-decimal=reps]');
   await amount.clear();
   await amount.pressSequentially('8,5');
   await amount.blur();
   assert.deepEqual([await amount.inputValue(),await form.locator('button[type=submit]').isDisabled()],['8,5',true]);
   assert.equal(writes,before);
   await amount.fill('8');await amount.press('Enter');
   const upper=form.locator('[data-program-decimal=repsMax]');
   await upper.pressSequentially('9,5');await upper.blur();
   assert.equal(await upper.inputValue(),'9,5');
   assert.equal(await upper.getAttribute('aria-invalid'),'true');
   assert.ok(await form.locator('button[type=submit]').isDisabled());
   await upper.fill('12');await upper.blur();
   assert.equal(await count.inputValue(),'3');
   await count.fill('21');await count.blur();
   assert.equal(await count.getAttribute('aria-invalid'),'true');
   assert.ok(await form.locator('button[type=submit]').isDisabled());
   assert.equal(writes,before);
   await count.clear();await count.pressSequentially('4');await count.blur();
   await form.locator('button[type=submit]').click();
   await form.waitFor({state:'hidden'});
   assert.equal(writes,before+1);
   const [saved]=await local.training.getPlan(client.userId);
   assert.deepEqual([saved.reps,saved.repsMax],[8,12]);
   assert.equal(saved.weight,82.5);
   assert.deepEqual(saved.targetRpes,[6,8.5,9,7]);
   await page.reload();await edit();
   assert.equal(await count.inputValue(),'4');
   assert.deepEqual([await amount.inputValue(),await upper.inputValue()],['8','12']);
   assert.equal(await form.locator('[data-program-decimal="1"]').inputValue(),'8.5');
   console.log('PASS self plan set count',language,width);
  }
  assert.deepEqual(errors,[]);
 }else if(process.env.DC_PROGRAM_NAV_ONLY==='1'){
  responses['/api/program']={...responses['/api/program'],split:{kind:'ab',days:[{id:'1',label:'A'},{id:'2',label:'B'}],version:1},items:[{...item,dayId:'1',occurrenceId:'program-a',workoutSection:'main'},{...defaultPrescription('goblet'),dayId:'2',occurrenceId:'program-b',workoutSection:'warmup'}]};
  responses['/api/training']={...feed,active:null};const cases=[];
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:900});await page.goto(origin+'/?lang='+language+'&programWidth='+width+'#plan');await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);
   const overview=page.locator('.program-day-overview');await overview.waitFor();const tiles=overview.locator('[data-program-day]');assert.equal(await tiles.count(),2);assert.equal(await tiles.first().getAttribute('aria-pressed'),'true');await tiles.nth(1).click();assert.equal(await tiles.nth(1).getAttribute('aria-pressed'),'true');assert.deepEqual(await overview.locator('.program-part-readonly small').allTextContents(),['1','0','0']);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await overview.screenshot({path:join(evidence,`self-program-${language}-${width}.png`),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});
   await page.getByRole('button',{name:language==='he'?'הוספת תרגיל לאימון הנבחר':'Add exercise to selected session',exact:true}).click();await page.waitForFunction(()=>location.hash.startsWith('#library'));await page.locator('.exercise-library .note strong[data-no-translate],.library-workspace .note strong[data-no-translate],.note strong[data-no-translate]').filter({hasText:'B'}).first().waitFor();cases.push({language,width,selectedDay:'B',readOnlyCounts:true,libraryTarget:true});console.log('PASS self program navigator',language,width,theme);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);await writeFile(join(evidence,'self-program-results.json'),JSON.stringify({theme,cases,errors},null,2));console.log(JSON.stringify({theme,selfProgram:cases,errors}));
 }else if(process.env.DC_PROGRESS_TOPICS_ONLY==='1'){
  const performedDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(history[1].finishedAt));
  const retrospective={source:'free',date:performedDay,recordedAt:history[0].finishedAt,durationMinutes:null,before:0,prescription:[],requestFingerprint:'synthetic'};
  responses['/api/training']={...feed,history:history.map((session,i)=>{
   if(i===1)return {...session,retrospective};
   if(i===2)return {
    ...session,before:6,after:2,startedAt:new Date(Date.parse(session.finishedAt)-75*60000).toISOString(),
    items:session.items.map(item=>({...item,results:item.results.map((r,j)=>({...r,painDuring:[0,5,3][j]}))})),
    finishFeedback:{effort:7,note:'כאב'}
   };
   if(i===3)return {...session,startedAt:session.finishedAt,after:null};
   return session;
  })};
  responses['/api/logs']={logs:[{id:1,exerciseCount:1,before:0,after:0,createdAt:'2026-06-30 21:00:00'}]};
  const dates=['2026-11-01','2026-11-08','2026-11-22'];
  responses['/api/wellness']={...responses['/api/wellness'],canNutrition:true,records:dates.map((day,i)=>({id:'measure-'+i,kind:'daily',slot:day,day,data:{weight:[80,79.5,79.2][i],armRight:[31,32,33][i]},version:1,authorName:'Synthetic',updatedAt:day+'T08:00:00Z'}))};
  responses['/api/preferences/progress']={order:['consistency','performance','recovery','body','timeline'],version:0};
  responses['/api/notifications']={ownerId:'synthetic-ui3',enabled:true,quiet:false,items:[{id:'record:'+history[0].id,category:'progress',section:'history',text:'Synthetic',count:1,at:history[0].finishedAt}]};
  const cases=[];
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:900});await page.goto(origin+'/?lang='+language+'&topicWidth='+width+'#history');
   const nav=page.locator('.dc-progress-topic-nav');await nav.waitFor();
   await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);
   const tiles=nav.locator('button[data-progress-topic]');
   assert.deepEqual(await tiles.evaluateAll(nodes=>nodes.map(n=>n.dataset.progressTopic)),['overview','strength','body','activity']);
   await page.waitForFunction(()=>[...document.querySelectorAll('.dc-progress-topic-art img')].length===4&&[...document.querySelectorAll('.dc-progress-topic-art img')].every(i=>i.complete&&i.naturalWidth>0));
   assert.equal(await nav.locator('[aria-pressed=true]').getAttribute('data-progress-topic'),'overview');
   assert.equal(await page.locator('[data-progress-topic-panel=overview]:visible').count(),2);
   assert.equal(await page.locator('[data-progress-topic-panel=strength]:visible').count(),0);
   const expectOnly=async(topic)=>{assert.deepEqual(await page.locator('[data-progress-topic-panel]:visible').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.progressTopicPanel))]),[topic]);assert.equal(await page.evaluate(()=>location.hash),'#history');const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,overs:[...document.querySelectorAll('body *')].filter(el=>el instanceof HTMLElement&&!el.closest('.sidebar,.mobile-bottom-nav,.dc-task-nav')).map(el=>({cls:el.className,r:el.getBoundingClientRect()})).filter(({r})=>r.width>0&&(r.left<-1||r.right>innerWidth+1)).slice(0,25).map(({cls,r})=>({cls,left:r.left,right:r.right,width:r.width}))}));if(overflow.scroll>width)await page.screenshot({path:join(evidence,'overflow-'+topic+'-'+language+'-'+width+'.png'),fullPage:true});assert.equal(overflow.scroll>width,false,JSON.stringify(overflow));};
   await expectOnly('overview');
   // Synthetic history is relative to today and may be entirely in the previous month.
   await page.locator('.smart-training-insights select').first().selectOption('quarter');
   await page.locator('[data-overall-metric=sets]').click();await page.locator('[data-overall-trend=sets]').waitFor();
   await page.locator('[data-overall-metric=volumeKg]').click();await page.locator('[data-overall-trend=volumeKg]').waitFor();
   await page.evaluate(()=>scrollTo(0,0));await nav.screenshot({path:join(evidence,'topics-'+language+'-'+width+'.png'),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});
   await nav.locator('[data-progress-topic=strength]').click();await expectOnly('strength');
   await page.locator('.dc-progress-dashboard').waitFor();assert.equal(await page.locator('.dc-progress-advanced-analysis').getAttribute('open'),null);
   await nav.locator('[data-progress-topic=body]').click();await expectOnly('body');
   const body=page.locator('[data-progress-card=body] .dc-body-measurements');await body.waitFor();await body.locator('[data-body-metric]').selectOption('armRight');
   await nav.locator('[data-progress-topic=activity]').click();await expectOnly('activity');await page.locator('[data-progress-card=recovery] .activity-card').first().waitFor();
   await nav.locator('[data-progress-topic=body]').click();assert.equal(await body.locator('[data-body-metric]').inputValue(),'armRight');
   await nav.locator('[data-progress-topic=overview]').click();await expectOnly('overview');assert.equal(await page.locator('[data-overall-trend=volumeKg]').isVisible(),true);
   // Existing history links must reveal the hidden strength topic and keep their target.
   await page.locator('.dc-notification-trigger').click();
   await page.locator('.dc-notification-center [data-notification-kind=record] .dc-notification-row').click();
   await page.waitForFunction(id=>document.getElementById(id)?.open&&document.activeElement===document.getElementById(id),workoutHistoryAnchor(history[0].id));
   await expectOnly('strength');await page.locator('.history-session').first().waitFor();
   const expectedDates=await page.evaluate(([lang,finished])=>{
    const calendar=new Intl.DateTimeFormat(lang==='en'?'en-GB':'he-IL',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Jerusalem'});
    return [calendar.format(new Date(finished)),calendar.format(new Date('2026-07-01T12:00:00Z'))];
   },[language,history[0].finishedAt]);
   assert.equal(await page.locator('.history-session > summary strong').first().textContent(),expectedDates[0]);
   assert.equal(await page.locator('.legacy-history tbody td').first().textContent(),expectedDates[1]);
   const headings=page.locator('.history-session > summary');
   assert.equal(await headings.count(),4);
   const painLabels=await headings.locator('.history-pain').allTextContents();
   assert.equal(painLabels[0],language==='en'?'Pain · Before 0 · After 1':'כאב · לפני 0 · אחרי 1');
   assert.equal(painLabels[2],language==='en'?'Pain · Before 6 · After 2':'כאב · לפני 6 · אחרי 2');
   assert.equal(painLabels[3],language==='en'?'Pain · Before 0 · After —':'כאב · לפני 0 · אחרי —');
   assert.match(await headings.nth(1).textContent(),language==='en'?/Duration not reported/:/משך לא דווח/);
   assert.match(await headings.nth(2).textContent(),language==='en'?/1 h 15 min/:/שעה ו־15 דקות/);
   assert.match(await headings.nth(3).textContent(),language==='en'?/Less than a minute/:/פחות מדקה/);
   const details=page.locator('.history-session .workout-context').first();
   assert.match(await details.textContent(),language==='en'?/During sets: Not reported/:/במהלך הסטים: לא דווח/);
   await headings.nth(2).click();
   const expanded=page.locator('.history-session').nth(2).locator('.workout-context');
   const contextText=await expanded.textContent();
   assert.match(contextText,language==='en'?/Pain before: 6\/10 · During sets: 5\/10 \(highest reported\) · After: 2\/10/:/כאב לפני: 6\/10 · במהלך הסטים: 5\/10 \(הגבוה שדווח\) · בסיום: 2\/10/);
   assert.equal(await expanded.locator('.session-notes').textContent(),language==='en'?'Finish note: כאב':'הערה בסיום: כאב');
   if(language==='en')assert.doesNotMatch(contextText.replace('Finish note: כאב',''),/[א-ת]/);
   await headings.nth(2).click();
   const past=page.locator('.history-session').nth(1);
   await past.locator(':scope > summary').click();
   const note=await past.locator('.session-details > .inline-note').first().innerText();
   assert.ok(note.includes(expectedDates[0]),note);
   assert.match(note,language==='en'?/Logged on /:/מועד הזנה/);
   await past.locator(':scope > summary').click();
   await verifyActionEdges(page.locator('.history-session > summary').first());
   await verifyActionEdges(page.locator('.dc-progress-exercise-card').first());
   await verifyInlineBooking(page);
   // Existing arrangement editor stays accessible and shows all original sections when editing.
   await page.locator('.progress-layout-controls .care-actions button').first().click();assert.equal(await page.locator('[data-progress-card]:visible').count(),5);
   await page.locator('.progress-layout-controls .care-actions button').first().click();await expectOnly('strength');
   cases.push({language,width,images:4,topics:true,bodyState:true,history:true,arrangement:true});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);await writeFile(join(evidence,'progress-topics-results.json'),JSON.stringify({theme,cases,errors},null,2));console.log(JSON.stringify({theme,progressTopics:cases,errors}));
 }else if(process.env.DC_BODY_MEASUREMENTS_ONLY==='1'){
  const dates=['2026-11-01','2026-11-08','2026-11-22'];
  responses['/api/wellness']={...responses['/api/wellness'],canNutrition:true,records:dates.map((day,i)=>({id:'synthetic-measure-'+i,kind:'daily',slot:day,day,data:{weight:[80,79.5,79.2][i],armRight:[31,32,33][i],armLeft:[30,null,31][i],neck:37,waist:86,adherence:null,dayType:null},version:1,authorName:'Synthetic',updatedAt:day+'T08:00:00Z'}))};
  const cases=[];
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:900});
   await page.goto(origin+'/?lang='+language+'#history');
   await page.locator('[data-progress-topic=body]').click();
   const body=page.locator('[data-progress-card=body] .dc-body-measurements');
   await body.waitFor();
   await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);
   assert.equal(await body.locator('[data-body-point]').count(),3);
   const positions=await body.locator('[data-body-point] circle:first-child').evaluateAll(nodes=>nodes.map(n=>Number(n.getAttribute('cx'))));
   assert.ok(Math.abs((positions[1]-positions[0])/(positions[2]-positions[0])-1/3)<1e-8,'Actual seven versus twenty-one days must use proportional spacing');

   assert.equal(await body.locator('[data-body-from]').inputValue(),dates[0]);
   assert.equal(await body.locator('[data-body-to]').inputValue(),dates[2]);
   await body.locator('[data-body-point="'+dates[1]+'"]').click();
   assert.equal(await body.locator('[data-body-from]').inputValue(),dates[1]);
   assert.match(await body.locator('[data-body-weekly]').innerText(),/0\.15/);
   await body.locator('[data-body-from]').selectOption(dates[0]);
   await body.locator('[data-body-to]').selectOption(dates[1]);
   assert.match(await body.locator('[data-body-weekly]').innerText(),/0\.5/);
   await body.locator('[data-body-metric]').selectOption('armLeft');
   assert.equal(await body.locator('[data-body-point]').count(),2);
   await body.locator('[data-body-metric]').selectOption('armRight');
   assert.equal(await body.locator('[data-body-point]').count(),3);
   assert.match(await body.locator('[data-body-delta]').innerText(),/2/);
   await body.locator('[data-body-metric]').selectOption('calfRight');
   await body.locator('[data-body-empty]').waitFor();
   await body.locator('[data-body-metric]').selectOption('weight');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await body.screenshot({path:join(evidence,'body-measurements-'+language+'-'+width+'.png')});
   await page.goto(origin+'/?lang='+language+'#nutrition?tab=daily');
   const details=page.locator('.dc-body-entry-details').first();await details.waitFor();
   await details.locator('summary').click();
   const calf=page.getByLabel(language==='en'?'Right calf (cm)':'היקף תאומים ימין בס״מ',{exact:true});
   await calf.waitFor();assert.equal(await calf.getAttribute('required'),null);await calf.fill('36.2');
   assert.equal(await calf.inputValue(),'36.2');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   cases.push({language,width,dots:true,weekly:true,bodySides:true,optionalEntry:true});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);await writeFile(join(evidence,'body-measurements-results.json'),JSON.stringify({theme,cases,errors},null,2));console.log(JSON.stringify({theme,bodyMeasurements:cases,errors}));
 }else if(process.env.DC_NAV_ONLY==='1'){
  delete responses['/api/user-management'];
  const cases=[];
  async function verifyStablePortrait(){
  responses['/api/team-photos']={photos:[{memberId:'tamir',url:'/branding/doctorcoach-drc-v1.webp',version:1}]};
  let releasePortraitAccount;portraitAccountGate=new Promise(resolve=>{releasePortraitAccount=resolve;});
  await page.goto(origin+'/?lang=he&portrait=1#home');
  const portrait=page.locator('.dc-home-medical-portrait img');await portrait.waitFor({state:'attached'});
  assert.equal(await page.locator('[data-home-action-center=personal]').count(),0);
  await portrait.evaluate(img=>img.setAttribute('data-synthetic-stable-portrait','yes'));
  releasePortraitAccount();portraitAccountGate=null;
  await page.locator('[data-home-action-center=personal]').waitFor();
  assert.equal(await portrait.getAttribute('data-synthetic-stable-portrait'),'yes','Account verification must preserve the home visual shell instead of replacing it.');
  await page.locator('.dc-home-medical-art').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>{const i=document.querySelector('.dc-home-medical-portrait img');return i?.complete&&i.naturalWidth>0;});
  assert.equal(await page.locator('.dc-home-medical-portrait img').getAttribute('src'),'/branding/doctorcoach-drc-v1.webp');
  delete responses['/api/team-photos'];
  }

  for(const language of ['he','en'])for(const width of [320,390,1440]){
   const en=language==='en',seen=new Map();
   const auditNav=async()=>{
    const controls=await page.locator('button[data-nav-target]:visible').evaluateAll(nodes=>nodes.map(el=>({label:(el.getAttribute('aria-label')||(el.matches('.dc-directory-row,.dc-directory-categories>button,.dc-home-visual-card,.dc-home-support-list button')?el.querySelector('strong')?.textContent:null)||el.innerText).replace(/\s+/g,' ').trim().toLowerCase(),target:el.dataset.navTarget})));
    for(const {label,target} of controls){if(!label)continue;assert.ok(!seen.has(label)||seen.get(label)===target,`Ambiguous navigation: ${language} ${width}: ${label} -> ${seen.get(label)} / ${target}`);seen.set(label,target);}
   };
   await page.setViewportSize({width,height:900});await page.goto(`${origin}/?lang=${language}#home`);
   await page.locator('.dc-premium-hero').waitFor();await page.waitForFunction(()=>document.querySelector('.dc-premium-hero .button'));
   await page.locator('.dc-home-story [data-home-destination=consult]').waitFor();
   await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);
   const hub=page.locator('[data-home-action-center=personal]');await hub.waitFor();
   const messages=hub.locator('[data-home-action=messages]');await messages.waitFor();assert.equal(await messages.locator('.dc-home-action-count').innerText(),'2');
   assert.equal(await hub.locator('[data-home-action=messages]').count(),1);assert.equal(await hub.locator('[data-home-action=readiness]').count(),0);
   const actionInk=await messages.evaluate(el=>{const panel=el.closest('.dc-home-action-updates');return [{surface:getComputedStyle(el).backgroundColor,ink:getComputedStyle(el.querySelector('strong')).color},{surface:getComputedStyle(panel).backgroundColor,ink:getComputedStyle(panel.querySelector('header strong')).color}];});
   assert.ok(actionInk.every(x=>contrast(rgbHex(x.surface),rgbHex(x.ink))>=4.5),'Home action text contrast: '+JSON.stringify({theme,language,width,actionInk}));

   await hub.locator('[data-home-weekly="'+currentWeek()+'"]').waitFor();assert.equal(await page.locator('.home-activity-summary').count(),0);
   const today=page.locator('[data-today-workout]');await today.waitFor();assert.ok(['active','ready'].includes(await today.getAttribute('data-today-workout')));assert.equal(await today.locator('.dc-today-exercises li').count(),1);
   const priorHomeHash=await page.evaluate(()=>location.hash);
   const jumpButtons=page.locator('.dc-home-section-index [data-home-jump]');
   assert.deepEqual(await jumpButtons.evaluateAll(nodes=>nodes.map(n=>n.dataset.homeJump)),['metrics','learning','support']);
   assert.ok(await jumpButtons.evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().height>=44)));
   for(const id of ['metrics','learning','support']){
    await page.locator('[data-home-jump="'+id+'"]').click();
    await page.waitForFunction(id=>document.activeElement?.id==='dc-home-'+id,id);
    assert.equal(await page.evaluate(()=>location.hash),priorHomeHash);
   }

   if(process.env.DC_HOME_JUMP_ONLY==='1'){
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.locator('[data-home-destination=history]').click();
    await page.waitForFunction(()=>location.hash==='#history');
    await page.locator('[data-progress-topic=strength]').click();
    await page.locator('.dc-progress-technique').waitFor();
    assert.equal(await page.locator('.dc-progress-technique').count(),1);
    cases.push({language,width,homeJump:true,history:true});continue;
   }
   if(process.env.DC_HOME_HUB_ONLY==='1'){
    await hub.screenshot({path:join(evidence,`action-hub-${language}-${width}.png`),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});
    cases.push({language,width,homeHub:true,readability:true});continue;
   }
   const heroInk=await page.locator('.dc-home-training-card').evaluate(el=>{const copy=el.querySelector('.dc-home-card-copy');return {surface:getComputedStyle(el).backgroundColor,background:getComputedStyle(copy).backgroundColor,heading:getComputedStyle(copy.querySelector('h2')).color,body:getComputedStyle(copy.querySelector('p')).color}});
   assert.equal(heroInk.surface,'rgb(3, 11, 20)',JSON.stringify(heroInk));
   assert.equal(heroInk.background,'rgb(3, 11, 20)',JSON.stringify(heroInk));
   assert.ok(contrast(rgbHex(heroInk.heading),rgbHex(heroInk.background))>=4.5&&contrast(rgbHex(heroInk.body),rgbHex(heroInk.background))>=4.5,JSON.stringify(heroInk));
   if(width<=760){const nav=await page.locator('.dc-task-nav button.active').evaluate(el=>({text:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor}));assert.ok(contrast(rgbHex(nav.text),rgbHex(nav.background))>=4.5,JSON.stringify({theme,nav}));}
   await auditNav();
   const judgeShortcut=page.locator('.dc-judge-shortcut');
   assert.equal(await judgeShortcut.getAttribute('aria-label'),'Powerlifting Judge');
   assert.equal(await judgeShortcut.getAttribute('data-nav-target'),'judge');
   await judgeShortcut.locator('img').scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>{const image=document.querySelector('.dc-judge-art img');return image?.complete&&image.naturalWidth===1080;});
   await judgeShortcut.click();await page.waitForURL(`${origin}/lab-motion/index.html?lang=${language}`);
   await page.goBack();await page.locator('.dc-judge-shortcut').waitFor();
   const homeOrder=await page.locator('.dc-home-story [data-home-destination]').evaluateAll(nodes=>nodes.map(e=>e.dataset.homeDestination));
   assert.deepEqual(homeOrder,['plan','history','consult','learn','library']);
   const chapters=await page.locator('.dc-home-chapter').evaluateAll(nodes=>nodes.map(e=>e.getAttribute('aria-labelledby')));
   assert.deepEqual(chapters,['dc-home-start','dc-home-metrics','dc-home-learning','dc-home-support']);
   const boxes=await page.locator('.dc-home-primary-grid > *').evaluateAll(nodes=>nodes.map(e=>{const r=e.getBoundingClientRect();return {top:r.top,width:r.width,height:r.height}}));
   assert.ok(boxes.every(b=>b.width>=240&&b.height>=235),JSON.stringify({language,width,boxes}));
   if(width<=760)assert.ok(boxes[0].top<boxes[1].top&&boxes[1].top<boxes[2].top,JSON.stringify(boxes));
   else assert.ok(boxes[0].top<boxes[1].top&&Math.abs(boxes[1].top-boxes[2].top)<2,JSON.stringify(boxes));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Home ${language} ${width}`);
   assert.equal(await page.locator('.dc-home-medical-art .dc-home-consult-cover').getAttribute('src'),'/doctorcoach-clear/consult-cover.webp');
   assert.equal(await page.locator('.dc-home-medical-portrait').count(),0);
   await page.locator('.dc-home-story [data-home-destination=library]').scrollIntoViewIfNeeded();
   await page.locator('.dc-home-support-art').scrollIntoViewIfNeeded();
   const covers=page.locator('.dc-home-art img[src^="/doctorcoach-clear/"]');
   assert.equal(await covers.count(),6);
   await page.waitForFunction(()=>[...document.querySelectorAll('.dc-home-art img[src^="/doctorcoach-clear/"]')].every(i=>i.complete&&i.naturalWidth>0));
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:join(evidence,`home-story-${language}-${width}.png`),fullPage:true});
   if(language==='he'&&width===390){
    await page.locator('.dc-home-primary-grid').screenshot({path:join(evidence,'home-primary-he-390.png'),style:'.topbar,.mobile-bottom-nav,.whatsapp-booking{visibility:hidden!important}'});
    await page.locator('.dc-home-learning-grid').screenshot({path:join(evidence,'home-learning-he-390.png'),style:'.topbar,.mobile-bottom-nav,.whatsapp-booking{visibility:hidden!important}'});
   }
   await verifyInlineBooking(page);
   const profile=page.locator('.dc-home-profile');
   assert.equal(await profile.getAttribute('data-nav-target'),'care');
   assert.equal(await profile.getAttribute('aria-label'),en?'My file':'התיק שלי');
   assert.notEqual(await profile.locator('svg').getAttribute('class'),await page.locator('.account-shortcut svg').getAttribute('class'));
   await profile.click();await page.waitForFunction(()=>location.hash==='#care');
   await page.locator('.account-shortcut').click();await page.waitForFunction(()=>location.hash==='#settings');
   await page.locator('.dc-topbar-home').click();await page.waitForFunction(()=>location.hash==='#home');
   await page.locator('.dc-home-story [data-home-destination=consult]').click();await page.waitForFunction(()=>location.hash==='#consult');
   const topLogo=page.locator('.dc-topbar-home');
   assert.equal(await topLogo.getAttribute('aria-label'),en?'DoctorCoach — back to home':'DoctorCoach — חזרה לדף הבית');
   await topLogo.press('Enter');await page.waitForFunction(()=>location.hash==='#home');await page.locator('.dc-premium-hero').waitFor();
   await page.locator('.dc-home-story [data-home-destination=consult]').click();await page.waitForFunction(()=>location.hash==='#consult');
   if(width>760){await page.locator('.sidebar .dc-brand-home').click();await page.waitForFunction(()=>location.hash==='#home');await page.locator('.dc-home-story [data-home-destination=consult]').click();}
   await page.locator('.footer .dc-brand-home').click();await page.waitForFunction(()=>location.hash==='#home');await page.locator('.dc-premium-hero').waitFor();

   await page.locator('.dc-find-shortcut').click();await page.waitForFunction(()=>location.hash==='#more');await auditNav();
   const search=page.locator('.dc-directory-search input');await search.waitFor();assert.equal(await search.evaluate(e=>e===document.activeElement),true);
   await search.fill(en?'powerlifting judge':'שופט');
   await page.locator('.dc-directory-row[data-nav-target=judge]').click();await page.waitForURL(`${origin}/lab-motion/index.html?lang=${language}`);
   await page.goto(`${origin}/?lang=${language}#more`);await search.waitFor();
   await search.fill(en?'squat':'סקוואט');
   const result=page.getByRole('button',{name:en?/Exercise library/:/ספריית תרגילים/}).filter({has:page.locator('.dc-directory-icon')});
   await result.click();await page.locator('.dc-section-tabs').waitFor();assert.equal(await page.evaluate(()=>location.hash),'#library');
   await page.locator('.dc-section-tabs').getByRole('button',{name:en?'Anatomy & learning':'אנטומיה ולמידה',exact:true}).click();assert.equal(await page.evaluate(()=>location.hash),'#learn');
   if(width<=760)assert.equal(await page.locator('.dc-task-nav button[aria-current=page]').innerText(),en?'Library':'ספרייה');
   await page.locator('.dc-find-shortcut').click();await search.fill(en?'appointment':'תור');await page.locator('.dc-directory-list button').filter({hasText:en?'My appointments':'התורים שלי'}).click();assert.equal(await page.evaluate(()=>location.hash),'#appointments');
   await page.locator('.dc-find-shortcut').click();await search.fill(en?'xyznotfound':'xyznotfound');assert.equal(await page.locator('.dc-directory-list button').count(),0);
   await search.fill('');assert.equal(await page.locator('[data-category=staff]').count(),0);
   await page.locator('[data-category=personal]').click();await page.locator('.dc-directory-row').filter({hasText:en?'My file':'התיק שלי'}).waitFor();await auditNav();
   await page.locator('.dc-directory-back').click();await page.locator('[data-category=team]').waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.screenshot({path:join(evidence,`tools-${language}-${width}.png`),fullPage:true});
   if(width===390){
    // Exercise the real LAB note field with a read-only synthetic pain history.
    const painApi='**/api/anatomy-pain*',prompts=[],writes=[];
    let discard=false;
    const respond=async dialog=>{prompts.push(dialog.message());if(discard)await dialog.accept();else await dialog.dismiss();};
    const fixture=route=>{
     const request=route.request();
     if(request.method()!=='GET'){writes.push(request.method());return route.fulfill({status:405});}
     return route.fulfill({json:{ownerId:feed.ownerId,records:[],exercises:[{id:'barbell-curl',he:'כפיפת מרפקים',en:'Barbell curl',source:'builtin'}]}});
    };
    await page.route(painApi,fixture);
    page.on('dialog',respond);
    try{
     const library=page.locator('.dc-task-nav [data-nav-target="library"]');
     const detail=page.locator('main .detail-grid'),report=detail.locator('.workout-pain-report');
     const note=report.locator('.anatomy-pain-fieldset textarea');
     const draft=en?'SYNTHETIC DRAFT':'טיוטת בדיקה';
     const openReport=async()=>{
      await report.locator('button[aria-expanded]').first().click({timeout:15000});
      await page.evaluate(()=>{
       window.noteDirty=false;
       const dirty=e=>{if(e.detail.dirty){window.noteDirty=true;window.removeEventListener('dc-pain-draft',dirty);}};
       window.addEventListener('dc-pain-draft',dirty);
      });
      await note.fill(draft,{timeout:15000});
      await page.waitForFunction(()=>window.noteDirty,null,{timeout:5000});
     };
     await library.click();
     await page.locator('.exercise-card .card-bottom .text-button').first().click();
     await openReport();
     await page.evaluate(()=>{
      window.addEventListener('popstate',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{window.exerciseBackDone=true;})),{once:true});
      history.back();
     });
     await page.waitForFunction(()=>window.exerciseBackDone,null,{timeout:5000});
     assert.equal(prompts.length,1);
     assert.match(prompts[0],en?/unsaved workout changes/:/שינויים שטרם נשמרו/);
     assert.equal(await note.inputValue({timeout:5000}),draft);
     discard=true;
     await page.locator('main .back-link').click();
     await detail.waitFor({state:'detached',timeout:5000});
     assert.equal(prompts.length,2);

     const link='#library?exercise=barbell-curl';
     for(const exit of [library,page.locator('main .back-link')]){
      await page.evaluate(hash=>{location.hash=hash;},link);
      await openReport();
      const depth=await page.evaluate(()=>history.length);
      discard=false;
      prompts.length=0;
      await exit.click();
      assert.equal(prompts.length,1);
      assert.equal(new URL(page.url()).hash,link);
      assert.equal(await note.inputValue({timeout:5000}),draft);
      discard=true;
      await exit.click();
      await detail.waitFor({state:'detached',timeout:5000});
      assert.equal(prompts.length,2);
      assert.equal(new URL(page.url()).hash,'#library');
      assert.equal(await page.evaluate(()=>history.length),depth);
     }
     await page.reload();
     await page.locator('.library-toolbar').waitFor();
     assert.equal(await detail.count(),0);
     assert.deepEqual(writes,[]);
     console.log('PASS exercise pain note survived canceled Back and both library exits confirmed once',language,theme);
    }finally{
     page.off('dialog',respond);
     await page.unroute(painApi,fixture);
    }
   }
   // Use disposable fixture history for the personal progress overview and chart selection.
   const originalTraining=responses['/api/training'];
   responses['/api/training']={...feed,history:history.map(s=>({...s,items:[...s.items,{...s.items[0],exerciseId:'deadlift',name:'דדליפט',results:[{done:true,amount:5,weight:100,actualRpe:8}],sets:1}],plannedSets:4,completedSets:4})),stats:{...feed.stats,sets:16}};
   await page.goto(`${origin}/?lang=${language}#history`);await page.reload();
   const dashboard=page.locator('.dc-progress-dashboard');
   const report=page.locator('.dc-weekly-prominent');await report.locator('.dc-weekly-smart').waitFor();assert.equal(await page.locator('.weekly-progress').count(),1);
   // Performance 2 mounts the strength dashboard only after visiting its topic.
   assert.equal(await dashboard.count(),0,'Strength dashboard must not mount before opening the strength topic');
   await report.locator('[data-weekly-previous]').click();await report.locator('[data-smart-week="'+shiftDay(currentWeek(),-7)+'"]').waitFor();
   assert.equal(await report.locator('.dc-weekly-next-goal').count(),0);
   await report.locator('[data-weekly-next]').click();await report.locator('[data-smart-week="'+currentWeek()+'"]').waitFor();
   await report.locator('[data-weekly-details]').click();await report.locator('.weekly-table').first().waitFor();await report.locator('[data-weekly-details]').click();assert.equal(await report.locator('.weekly-table').first().isVisible(),false);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await report.screenshot({path:join(evidence,`weekly-summary-${language}-${width}.png`),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});

   await page.locator('[data-month-summary] .dc-month-metrics').waitFor();
   await page.locator('[data-progress-topic=strength]').click();
   await dashboard.waitFor();assert.equal(await report.isVisible(),false);
   assert.equal(await page.evaluate(()=>!!(document.querySelector('.dc-weekly-prominent').compareDocumentPosition(document.querySelector('.dc-progress-dashboard'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
   await dashboard.locator('[data-progress-exercise="bench"]').waitFor();assert.equal(await dashboard.locator('[data-progress-kpi="workouts"] strong').innerText(),'4');
   assert.equal(await dashboard.locator('[data-progress-exercise]').count(),2);
   await dashboard.locator('[data-progress-exercise="deadlift"]').click();assert.equal(await dashboard.locator('[data-progress-exercise="deadlift"]').getAttribute('aria-pressed'),'true');
   await dashboard.getByRole('button',{name:'e1RM',exact:true}).click();await dashboard.locator('[data-progress-chart="estimate"]').waitFor();
   await dashboard.getByRole('button',{name:'RPE',exact:true}).click();await dashboard.locator('[data-progress-chart="rpe"]').waitFor();
   await dashboard.getByRole('button',{name:en?'7 days':'7 ימים',exact:true}).click();assert.equal(await dashboard.locator('[data-progress-kpi="workouts"] strong').innerText(),'3');
   await dashboard.locator('[data-progress-exercise="bench"]').click();await dashboard.locator('[data-progress-chart="weight"]').waitFor();
   await dashboard.getByRole('button',{name:en?'Compare exercises':'השוואת תרגילים',exact:true}).click();
   const multi=dashboard.locator('[data-progress-multi]');await multi.locator('[data-comparison-exercise="deadlift"]').check();assert.equal(await multi.locator('[data-comparison-series]').count(),2);
   await multi.getByRole('button',{name:'%',exact:true}).click();await multi.locator('[data-progress-comparison-metric="percent"]').waitFor();
   await dashboard.getByRole('button',{name:en?'Single exercise':'תרגיל בודד',exact:true}).click();await dashboard.locator('[data-progress-chart="weight"]').waitFor();
   const muscleMap=dashboard.locator('.dc-period-muscles');await muscleMap.waitFor();assert.equal(await muscleMap.locator('[data-muscle-kpi="sessions"]').innerText(),'3');assert.equal(await muscleMap.locator('[data-muscle-kpi="sets"]').innerText(),'12');
   assert.equal(await muscleMap.locator('.dc-muscle-figure svg').count(),2);await muscleMap.locator('[data-muscle-group="chest"]').click();assert.equal(await muscleMap.locator('[data-muscle-selected]').getAttribute('data-muscle-selected'),'chest');
   await muscleMap.locator('.dc-muscle-expand').click();await muscleMap.locator('[data-muscle-group="lower-leg"]').click();assert.equal(await muscleMap.locator('[data-muscle-selected]').getAttribute('data-muscle-selected'),'lower-leg');await muscleMap.locator('.dc-muscle-expand').click();
   await muscleMap.screenshot({path:join(evidence,`muscle-map-${language}-${width}.png`),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});

   const metricButtons=await dashboard.locator('.dc-progress-chart-options button').evaluateAll(nodes=>nodes.map(el=>{const r=document.createRange();r.selectNodeContents(el);return {height:r.getBoundingClientRect().height,font:parseFloat(getComputedStyle(el).fontSize)}}));assert.ok(metricButtons.every(v=>v.height<=v.font*1.8),'Chart metric labels must remain on one line');
   const progressOverflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,overs:[...document.querySelectorAll('body *')].filter(el=>!el.closest('.sidebar, .mobile-bottom-nav, .dc-task-nav')&&el instanceof HTMLElement).map(el=>({tag:el.tagName,cls:typeof el.className==='string'?el.className:'',r:el.getBoundingClientRect()})).filter(({r})=>r.width>0&&(r.right>innerWidth+1||r.left< -1)).slice(0,80).map(({tag,cls,r})=>({tag,cls,left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width)}))}));
   if(progressOverflow.scroll>width)await page.screenshot({path:join(evidence,`progress-overflow-${language}-${width}.png`),fullPage:true});
   assert.equal(progressOverflow.scroll>width,false,`Progress ${language} ${width}: ${JSON.stringify(progressOverflow)}`);
   await dashboard.screenshot({path:join(evidence,`progress-dashboard-${language}-${width}.png`),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});
   const technique=page.locator('.dc-progress-technique');await technique.locator('summary').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Expanded technique tools ${language} ${width}`);await technique.locator('summary').click();
   responses['/api/training']=originalTraining;
   // Home arrangement uses a disposable account preference fixture; compare true DOM order after reload.
   const defaultHome=structuredClone(responses['/api/preferences/home']);responses['/api/training']={...feed,active:null};
   await page.goto(`${origin}/?lang=${language}#home`);await page.reload();
   const readyRow=page.locator('[data-home-action=readiness]');await readyRow.waitFor();assert.match(await readyRow.innerText(),en?/Readiness report saved today/:/דיווח מוכנות נשמר היום/);
   assert.equal(await page.locator('[data-home-action=readiness]').count(),1);
   if(width===390){await readyRow.click();await page.waitForFunction(()=>location.hash==='#readiness');await page.locator('.dc-topbar-home').click();await page.locator('[data-home-action=readiness]').waitFor();}
   const personalize=page.locator('.dc-home-personalization');await personalize.getByRole('button',{name:en?'Personalize':'התאמה אישית',exact:true}).click();
   await personalize.locator('[data-home-layout-entry="progress"]').getByRole('button',{name:en?'Move up: My progress':'הזזה למעלה: ההתקדמות שלי'}).click();
   const support=personalize.locator('[data-home-layout-entry="support"]');await support.getByRole('button',{name:en?'Move up: Support, file & appointments':'הזזה למעלה: ליווי, תיק ותורים'}).click();await support.getByRole('button',{name:en?'Move up: Support, file & appointments':'הזזה למעלה: ליווי, תיק ותורים'}).click();
   await personalize.screenshot({path:join(evidence,`home-arrange-${language}-${width}.png`),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});
   await personalize.getByRole('button',{name:en?'Save home order':'שמירת סדר דף הבית',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('.dc-home-primary-grid')?.getAttribute('data-home-primary-first')==='progress');
   const order=()=>page.locator('.dc-home-primary-grid [data-home-destination]').evaluateAll(nodes=>nodes.map(n=>n.dataset.homeDestination));
   assert.deepEqual(await order(),['history','plan','consult']);
   assert.deepEqual(await page.locator('.dc-home-chapter').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-labelledby'))),['dc-home-start','dc-home-support','dc-home-metrics','dc-home-learning']);
   await page.reload();await page.waitForFunction(()=>document.querySelector('.dc-home-primary-grid')?.getAttribute('data-home-primary-first')==='progress');assert.deepEqual(await order(),['history','plan','consult']);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Personal home ${language} ${width}`);
   await page.locator('.dc-home-primary-grid').screenshot({path:join(evidence,`home-personalized-${language}-${width}.png`),style:'.topbar,.mobile-bottom-nav,.dc-task-nav,.whatsapp-booking{visibility:hidden!important}'});
   responses['/api/training']=feed;await page.reload();await page.waitForFunction(()=>document.querySelector('#home-workout-progress'));
   assert.deepEqual(await order(),['plan','history','consult']);assert.equal(responses['/api/preferences/home'].arrangement.primary[0],'progress');
   responses['/api/preferences/home']=defaultHome;
   const originalNotifications=structuredClone(responses['/api/notifications']);
   responses['/api/notifications']={ownerId:'synthetic-ui3',enabled:true,quiet:false,items:[{id:'training:fixture',category:'training',section:'workout',text:'Synthetic'},{id:'record:synthetic-history-0',category:'progress',section:'history',text:'Synthetic',count:2,at:history[0].finishedAt},{id:'messages:8',category:'team',section:'messages',text:'Synthetic',count:3},{id:'appointments:fixture',category:'appointments',section:'appointments',text:'Synthetic',at:new Date(Date.now()+3600000).toISOString()},{id:'followup:fixture',category:'rehab',section:'history',text:'Synthetic'}]};
   await page.reload();const bell=page.locator('.dc-notification-trigger');await bell.locator('[data-notification-count]').waitFor();assert.equal(await bell.locator('[data-notification-count]').innerText(),'5');await bell.click();
   const center=page.locator('.dc-notification-center');await center.locator('[data-notification-kind="record"]').waitFor();assert.equal(await center.locator('.dc-notification-item').count(),5);
   await center.locator('[data-notification-filter="progress"]').click();assert.equal(await center.locator('.dc-notification-item').count(),1);assert.equal(await center.locator('[data-notification-kind="record"] strong').innerText(),en?'New workout bests':'שיאים חדשים באימון');
   await center.locator('[data-notification-filter="appointments"]').click();assert.equal(await center.locator('.dc-notification-item').count(),1);assert.equal(await center.locator('.dc-notification-dismiss').count(),0);
   await center.locator('[data-notification-filter="team"]').click();assert.equal(await center.locator('.dc-notification-item').count(),1);assert.equal(await center.locator('.dc-notification-dismiss').count(),0);
   await center.getByRole('button',{name:en?'All 5':'הכל 5',exact:true}).click();await center.screenshot({path:join(evidence,`notification-center-${language}-${width}.png`)});
   await center.locator('[data-notification-filter="rehab"]').click();await center.locator('.dc-notification-dismiss').click();await center.locator('.dc-notification-empty').waitFor();assert.equal(await bell.locator('[data-notification-count]').innerText(),'4');
   await center.locator('[data-notification-filter="progress"]').click();await center.locator('[data-notification-kind="record"] .dc-notification-row').click();await page.waitForFunction(id=>document.getElementById(id)?.open,workoutHistoryAnchor(history[0].id));assert.equal(await page.evaluate(()=>location.hash),'#history');
   responses['/api/notifications']={...originalNotifications,enabled:true,quiet:true,items:[]};await page.reload();await page.locator('.dc-notification-trigger').click();await center.getByText(en?'Quiet hours are active':'שעות שקטות פעילות',{exact:true}).waitFor();assert.equal(await center.locator('.dc-notification-item').count(),0);
   await center.getByRole('button',{name:en?'Notification preferences':'העדפות התראות',exact:true}).click();await page.waitForFunction(()=>location.hash==='#settings');await page.locator('.account-settings-hub h1').filter({hasText:en?'Notifications & quiet hours':'התראות ושעות שקטות'}).waitFor();
   responses['/api/notifications']=originalNotifications;
   cases.push({language,width,search:true,relatedNavigation:true,permissionFiltering:true,logoHome:true});
  }
  if(process.env.DC_HOME_JUMP_ONLY==='1'){assert.deepEqual(errors,[]);assert.deepEqual(duplicateKeyErrors,[]);console.log(JSON.stringify({theme,homeJump:cases,errors}));await writeFile(join(evidence,'home-jump-results.json'),JSON.stringify({theme,cases,errors},null,2));}
  else if(process.env.DC_HOME_HUB_ONLY==='1'){await verifyStablePortrait();assert.deepEqual(errors,[]);console.log(JSON.stringify({theme,homeHub:cases,stablePortrait:true,errors}));await writeFile(join(evidence,'home-hub-results.json'),JSON.stringify({theme,cases,errors},null,2));process.exitCode=0;}
  else{
  // Verify the full home shell rather than only the isolated first-week component.
  const baseOnboarding=structuredClone(responses['/api/onboarding']),baseTraining=responses['/api/training'],baseProgram=responses['/api/program'];
  const weekChecks=[];
  const guide=page.locator('.dc-first-week');
  const changeJourney=async(path,language,width,opts={})=>{
   responses['/api/onboarding']={...structuredClone(baseOnboarding),trainingBlocked:!!opts.blocked,intake:{...baseOnboarding.intake,answers:{...baseOnboarding.intake.answers,care_path:path},completed:opts.completed!==false,tourCompleted:!!opts.tour},firstWeek:{ownerId:opts.ownerId??'synthetic-ui3',startedAt:now,careConnected:!!opts.connected}};
   responses['/api/training']={...baseTraining,active:opts.active?active:null,history:opts.saved?history:[],stats:{total:opts.saved?1:0,week:opts.saved?1:0,sets:opts.saved?3:0}};
   responses['/api/program']={...baseProgram,items:opts.program?[item]:[],access:opts.program?access:{mode:'coached',canBuild:false,canStart:false,programId:null,programTitle:null,selfUntil:null}};
   await page.setViewportSize({width,height:900});
   await page.goto(`${origin}/?lang=${language}&firstweek=${path}-${width}-${Math.random()}#home`);
   await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);
  };
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   await changeJourney('patient',language,width);await guide.waitFor();
   assert.equal(await guide.getAttribute('data-first-week-path'),'patient');assert.equal(await guide.locator('[data-week-task=connection]').getAttribute('data-complete'),'false');
   await guide.locator('[data-week-action=care]').waitFor();
   assert.equal(await page.locator('.dc-home-journey-primary .dc-first-week').count(),1);
   assert.equal(await page.locator('.dc-premium-hero').count(),0,'The first-week primary action replaces the training hero, not a second action');
   assert.equal(await page.locator('.dc-home-action-center [data-nav-target=care]').count(),1,'One care action in the hub');
   await guide.locator('img').scrollIntoViewIfNeeded();await page.waitForFunction(()=>{const i=document.querySelector('.dc-first-week img');return i?.complete&&i.naturalWidth>0;});
   assert.equal(await guide.locator('progress').getAttribute('value'),'1');assert.equal(await page.locator('.trainee-start-steps').count(),0);
   const ink=await guide.evaluate(el=>({surface:getComputedStyle(el).backgroundColor,text:getComputedStyle(el.querySelector('h2')).color}));assert.ok(contrast(rgbHex(ink.surface),rgbHex(ink.text))>=4.5,'First-week heading must remain readable in '+theme);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await guide.screenshot({path:join(evidence,`first-week-patient-${language}-${width}.png`)});
   await guide.locator('[data-week-action=care]').click();await page.waitForFunction(()=>location.hash==='#care');
   responses['/api/onboarding'].firstWeek.careConnected=true;
   await page.locator('.dc-topbar-home').click();await page.waitForFunction(()=>document.querySelector('[data-week-task=connection]')?.getAttribute('data-complete')==='true');
   assert.equal(await guide.locator('.dc-first-week-complete').count(),1);
   await page.locator('.dc-premium-hero [data-nav-target=care]').waitFor();
   if(width===390){
    const originalWellness=responses['/api/wellness'];responses['/api/wellness']={...originalWellness,records:[...originalWellness.records,{id:'episode-test',kind:'episode',day,slot:'episode-test',data:{status:'active'},version:1,updatedAt:now,authorName:'Synthetic'}]};
    await page.reload();const recoveryAction=page.locator('[data-home-action=recovery]');await recoveryAction.waitFor();assert.equal(await page.locator('[data-home-action=readiness]').count(),0);
    await recoveryAction.click();await page.waitForFunction(()=>location.hash==='#recovery');await page.locator('.dc-topbar-home').click();await recoveryAction.waitFor();responses['/api/wellness']=originalWellness;
   }
   if(width===390){
    await changeJourney('patient',language,width,{program:true,active:true});
    await page.locator('.dc-home-action-center [data-today-workout=active]').waitFor();
    assert.equal(await page.locator('.dc-home-action-center .dc-first-week').count(),0,'Active workout remains the primary action while onboarding is pending');
    await guide.locator('[data-week-action=care]').waitFor();
   }
   await changeJourney('independent',language,width);await guide.locator('[data-week-action=membership]').waitFor();assert.equal(await guide.locator('progress').getAttribute('max'),'3');
   await guide.locator('[data-week-action=membership]').click();await page.waitForFunction(()=>location.hash==='#membership');
   await changeJourney('independent',language,width,{program:true,active:true});await guide.locator('[data-week-action=workout]').waitFor();assert.equal(await guide.locator('[data-week-task=workout]').getAttribute('data-complete'),'false');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await changeJourney('independent',language,width,{program:true,saved:true});await guide.locator('.dc-first-week-complete').waitFor();assert.equal(await guide.locator('progress').getAttribute('value'),'3');
   await guide.screenshot({path:join(evidence,`first-week-independent-${language}-${width}.png`)});
   await changeJourney('independent',language,width,{program:true,active:true,blocked:true});await guide.locator('[data-week-action=messages]').waitFor();assert.equal(await guide.locator('[data-week-action=workout],[data-week-action=plan]').count(),0);
   assert.equal(await page.locator('.dc-home-action-center [data-nav-target=messages]').count(),1);assert.equal(await page.locator('[data-home-action=readiness],[data-home-action=program]').count(),0);
   await changeJourney('unsure',language,width);await guide.locator('[data-week-action=tour]').waitFor();await guide.locator('[data-week-action=tour]').click();const tour=page.locator('.navigation-tour');await tour.waitFor();
   if(width===390){
    for(const route of ['home','library','learn','contact']){await page.waitForFunction(s=>location.hash==='#'+s,route);if(route==='contact'){await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/onboarding')&&r.request().method()==='POST'),tour.locator('.button.primary').click()]);}else await tour.locator('.button.primary').click();}
    await tour.waitFor({state:'detached'});await page.waitForFunction(()=>!document.querySelector('.navigation-tour'));
    assert.equal(responses['/api/onboarding'].intake.tourCompleted,true);
    await page.locator('.dc-topbar-home').click();await guide.locator('.dc-first-week-complete').waitFor();
   }else{await page.keyboard.press('Escape');await tour.waitFor({state:'detached'});}

   weekChecks.push({language,width,patient:true,connectionRefresh:true,independent:true,medicalHold:true,unsureTour:true});
  }
  await changeJourney('patient','he',390,{completed:false});await guide.locator('[data-week-action=onboarding]').waitFor();assert.equal(await guide.locator('progress').getAttribute('value'),'0');
  await changeJourney('patient','he',390,{ownerId:'other-account'});
  await page.locator('.trainee-start').waitFor();assert.equal(await guide.count(),0,'Do not display a different owner’s journey');
  assert.equal(await page.locator('[data-home-action=messages],[data-home-action=readiness],[data-home-weekly]').count(),0,'Do not surface another account’s actions');
  responses['/api/onboarding']=baseOnboarding;responses['/api/training']={...baseTraining,active:null};responses['/api/program']={...baseProgram,items:[],access:{mode:'coached',canBuild:false,canStart:false,programId:null,programTitle:null,selfUntil:null}};
  const priorNotifications=responses['/api/notifications'];
  responses['/api/notifications']={ownerId:'synthetic-ui3',enabled:true,quiet:false,items:[{id:'program:fixture',category:'team',section:'care',text:'Synthetic'},{id:'checkin:fixture',category:'rehab',section:'care',text:'Synthetic'},{id:'appointments:fixture',kind:'appointment',category:'appointments',section:'appointments',at:new Date(Date.now()+3600000).toISOString(),text:'Synthetic'}]};
  await page.goto(origin+'/?lang=en&program-pending=1#home');await page.reload();
  const pending=page.locator('.dc-home-action-center');
  await pending.getByRole('button',{name:'Review team program',exact:true}).waitFor();
  await pending.locator('[data-home-action=appointment]').waitFor();assert.equal(await pending.locator('[data-nav-target=care]').count(),1);
  await pending.getByRole('button',{name:'Review team program',exact:true}).click();await page.waitForFunction(()=>location.hash==='#care');
  responses['/api/notifications']={...responses['/api/notifications'],quiet:true};await page.locator('.dc-topbar-home').click();await pending.getByRole('button',{name:'Contact & coaching enquiries',exact:true}).waitFor();assert.equal(await pending.locator('[data-home-action=appointment]').count(),0);
  responses['/api/notifications']=priorNotifications;responses['/api/training']=baseTraining;responses['/api/program']=baseProgram;
  responses['/api/account']={signedIn:true,canManageServices:false,careRole:'coach'};
  await page.setViewportSize({width:390,height:900});await page.goto(origin+'/?lang=he#home');
  await page.locator('.dc-staff-home').waitFor();await page.locator('.dc-find-shortcut').click();await page.locator('[data-category=staff]').click();await page.locator('.dc-directory-row').filter({hasText:'ניהול מתאמנים'}).waitFor();
  assert.equal(await page.locator('.dc-directory-row').filter({hasText:'ניהול שירותים'}).count(),0);
  responses['/api/account']={signedIn:true,canManageServices:false,careRole:null};
  await verifyStablePortrait();
  responses['/api/onboarding'].trainingBlocked=true;
  await page.goto(origin+'/?lang=he#home');await page.reload();
  await page.locator('.dc-premium-hero').getByRole('button',{name:'לשליחת הודעה לצוות הרפואי',exact:true}).waitFor();
  assert.equal(await page.locator('.dc-premium-hero .button').count(),1);assert.equal(await page.locator('#home-workout-progress').count(),0);
  await page.goto(origin+'/?lang=he#workout');await page.reload();await page.locator('.workout-exercises .care-form').waitFor();assert.equal(await page.locator('.dc-workout-guide').count(),0,'No active training guidance during a medical review');
  assert.deepEqual(errors,[]);await writeFile(join(evidence,'navigation-results.json'),JSON.stringify({cases,weekChecks,staff:true,homeStory:true,portraitFallback:true,medicalHold:true,errors},null,2));console.log(JSON.stringify({navigationRefresh:cases,weekChecks,staff:true,errors}));
  }
 }else if(voiceSetMode){
  delete responses['/api/user-management'];responses['/api/account']={signedIn:true,canManageServices:false,careRole:null};
  const cases=[];
  for(const language of ['he','en'])for(const width of [320,390,1440]){
   for(const close of cleanups.splice(0))close();
   trainingFixture=platform({after:fn=>cleanups.push(fn)});await trainingFixture.connect();failSetWrites=false;
   await trainingFixture.training.savePlan(client.userId,{...defaultPrescription('bench'),sets:3,reps:10,weight:20,targetRpe:8});
   const started=await trainingFixture.training.start(client.userId,{requestId:randomUUID(),before:0});
   responses['/api/program']={...responses['/api/program'],items:await trainingFixture.training.getPlan(client.userId)};
   await page.setViewportSize({width,height:900});await page.goto(origin+'/?lang='+language+'&voice='+started.id+'#workout');
   // Avoid interrupting WebKit's bootstrap requests with an immediate reload.
   await page.locator('.session-exercise .exercise-disclosure-toggle').first().waitFor();
   await page.reload();
   if(await page.locator('.session-exercise .exercise-disclosure-toggle').first().getAttribute('aria-expanded')==='false')await page.locator('.session-exercise .exercise-disclosure-toggle').first().click();
   const t=(he,en)=>language==='he'?he:en,first=page.locator('.set-line').first(),second=page.locator('.set-line').nth(1);
   const launch=page.locator('[data-set-voice-open]'),start=page.locator('[data-set-voice-start]'),entry=page.locator('[data-set-voice-transcript]'),review=page.locator('[data-set-voice-review]'),apply=page.locator('[data-set-voice-apply]');
   const message=width===320
    ?t('עשיתי שישים קילו לעשר חזרות במאמץ של שבע מתוך עשר','I did sixty kg for ten reps at an effort of seven out of ten')
    :t('עשיתי שישים קילו, עשר חזרות, RPE שש','I did sixty kg, ten reps, RPE six');
   await page.evaluate(transcript=>{window.setVoiceCalls={start:0,stop:0};class LocalSpeech{processLocally=false;static async available(opts){return opts.processLocally?'available':'unavailable';}start(){if(!this.processLocally)throw Error('Remote recognition forbidden');window.setVoiceCalls.start++;this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript}},{isFinal:false,0:{transcript:'discarded interim'}}]});}stop(){window.setVoiceCalls.stop++;this.onend?.();}abort(){}}Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:LocalSpeech});},message);
   await launch.waitFor();assert.equal(await launch.count(),1);await launch.click();await start.click();await page.waitForFunction(text=>document.querySelector('[data-set-voice-transcript]')?.value===text,message);
   assert.equal(await review.isDisabled(),true);await start.click();await review.click();await page.locator('[data-set-voice-values]').waitFor();assert.deepEqual(await page.evaluate(()=>window.setVoiceCalls),{start:1,stop:1});
   if(width===320){
    const effort=page.locator('[data-set-voice-values] strong').last();
    assert.equal(await effort.textContent(),'7');
    await page.getByRole('button',{name:t('תיקון התמלול','Edit transcript'),exact:true}).click();
    await entry.fill(t('60 קילו 10 חזרות כאב 6 מתוך 10','60 kg 10 reps pain 6/10'));
    await review.click();
    await page.locator('[data-set-voice-input] [role=alert]').waitFor();
    assert.equal(await apply.count(),0);
    const interrupted=t('60 קילו 10 חזרות RPE 8, בפועל:', '60 kg 10 reps RPE 8, actual:');
    await entry.fill(interrupted);
    await review.click();
    await page.locator('[data-set-voice-input] [role=alert]').filter({hasText:t('סוף הדיווח','ends mid-phrase')}).waitFor();
    assert.equal(await entry.inputValue(),interrupted);
    assert.equal(await apply.count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await entry.fill(t('60 קילו 10 חזרות מאמץ 6 מתוך 10','60 kg 10 reps effort 6/10'));
    await review.click();
    assert.equal(await effort.textContent(),'6');
   }
   await page.waitForTimeout(1150);let persisted=(await trainingFixture.training.feed(client.userId)).active;assert.equal(persisted.completedSets,0);assert.equal(persisted.items[0].results[0].weight,20);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await apply.click();await first.locator('[data-completed-summary]').waitFor();await page.waitForFunction(()=>document.querySelector('[data-save-state]')?.getAttribute('data-save-state')==='saved');await page.locator('.dc-workout-sync').waitFor({state:'hidden'});persisted=(await trainingFixture.training.feed(client.userId)).active;assert.equal(persisted.completedSets,1);assert.equal(persisted.items[0].results[0].weight,60);assert.equal(persisted.items[0].results[0].amount,10);assert.equal(persisted.items[0].results[0].actualRpe,6);assert.equal(persisted.items[0].targetRpe,8);assert.ok(persisted.items[0].results[1].weight>60);
   // Safari-style prefixed recognizer has no local capability API. It must not
   // start from the local button and must be explicitly consented per report.
   const providerText=t('עשיתי 62.5 קילו ו-10 חזרות ו-R.P.E. 8','I did 62.5 kg, 10 reps, R.P.E. 8');
   await page.evaluate(transcript=>{window.providerStarts=0;class WebkitSpeech{start(){if(this.continuous!==false)throw Error('Use one utterance');window.providerStarts++;this.onstart?.();this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript}}]});this.onend?.();}stop(){this.onend?.();}abort(){}}Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:undefined});Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:WebkitSpeech});},providerText);
   await launch.click();await start.click();await page.locator('[data-set-voice-input] [role=status]').filter({hasText:t('לא זמין','unavailable')}).waitFor();assert.equal(await page.evaluate(()=>window.providerStarts),0);
   const provider=page.locator('[data-set-voice-provider-start]'),consent=page.locator('[data-set-voice-provider-consent]');
   assert.equal(await provider.isDisabled(),true);await page.locator('[data-set-voice-keyboard]').click();assert.equal(await entry.evaluate(el=>document.activeElement===el),true);
   await entry.fill(t('62.5 קילו 10 חזרות RPE 7 RPE 8','62.5 kg 10 reps RPE 7 RPE 8'));await review.click();await page.locator('[data-set-voice-input] [role=alert]').waitFor();assert.equal(await apply.count(),0);
   await entry.fill('');await consent.check();await provider.click();await page.waitForFunction(text=>document.querySelector('[data-set-voice-transcript]')?.value===text,providerText);
   assert.equal(await page.evaluate(()=>window.providerStarts),1);assert.equal(await consent.isChecked(),false);assert.equal(await provider.isDisabled(),true);
   await review.click();await apply.waitFor();
   // Explicit set saves now enter the durable device queue before the PATCH.
   // A server rejection must retain the reviewed values, show pending sync,
   // and never claim that the account has saved the set.
   failSetWrites=true;await apply.click();
   const sync=page.locator('.dc-workout-sync'),retry=sync.getByRole('button',{name:t('בדוק חיבור וסנכרן','Check connection and sync'),exact:true});
   await second.locator('[data-completed-summary] strong').filter({hasText:t('נשמר במכשיר — ממתין לסנכרון','Saved on device — pending sync')}).waitFor();
   await sync.getByRole('alert').waitFor();await page.waitForFunction(()=>document.querySelector('[data-save-state]')?.getAttribute('data-save-state')==='pending');
   assert.equal(await second.locator('.set-edit').isDisabled(),true);
   assert.equal(await page.locator('.finish-card .button.primary').isDisabled(),true);
   persisted=(await trainingFixture.training.feed(client.userId)).active;assert.equal(persisted.completedSets,1);assert.equal(persisted.items[0].results[1].done,false);
   failSetWrites=false;await retry.click();await sync.waitFor({state:'hidden'});
   await second.locator('[data-completed-summary] strong').filter({hasText:t('נשמר','Saved')}).waitFor();
   await page.waitForFunction(()=>document.querySelector('[data-save-state]')?.getAttribute('data-save-state')==='saved');
   persisted=(await trainingFixture.training.feed(client.userId)).active;assert.equal(persisted.completedSets,2);assert.equal(persisted.items[0].results[1].weight,62.5);assert.equal(persisted.items[0].results[1].actualRpe,8);assert.equal(persisted.items[0].results[0].weight,60);
   cases.push({language,width,local:true,fallback:true,webkitProviderOptIn:true,explicitApproval:true,nextLoad:true,retry:true});console.log('PASS active set voice',language,width,theme);
  }
  assert.deepEqual(errors,[]);await writeFile(join(evidence,'set-voice-results.json'),JSON.stringify({theme,cases,errors},null,2));
 }else{
 const screenshotResponses=structuredClone(responses);
 // Actual React save/edit/resume/finish flow backed by a disposable SQLite store.
 delete responses['/api/user-management'];responses['/api/account']={signedIn:true,canManageServices:false,careRole:null};
 for(const language of ['he','en'])for(const width of (configuredWidths??(workout4?(process.env.DC_UI3_QUICK?[390]:[390,430,768,1440]):[390,1440]))){
  for(const close of cleanups.splice(0))close();
  trainingFixture=platform({after:fn=>cleanups.push(fn)});await trainingFixture.connect();
  await trainingFixture.training.savePlan(client.userId,{...defaultPrescription('bench'),sets:3,reps:10,weight:20,targetRpe:8});
  await trainingFixture.training.savePlan(client.userId,{...defaultPrescription('wall-slide'),workoutSection:'main',sets:2,reps:10,weight:0});
  if(workout4){
   const previous=await trainingFixture.training.start(client.userId,{requestId:randomUUID(),before:0});
   responses['/api/program']={...responses['/api/program'],items:await trainingFixture.training.getPlan(client.userId)};
   await page.setViewportSize({width,height:900});
   await page.goto(`${origin}/?lang=${language}&guided=${previous.id}#workout`);await page.reload();
   const guide=page.locator('.dc-workout-guide');await guide.waitFor();
   assert.equal(await guide.getAttribute('data-workout-guide'),'open');assert.equal(await guide.getAttribute('data-guide-phase'),'record');
   assert.equal(await page.locator('.next-workout-set').count(),0,'The action card replaces the obsolete next-set card');
   const action=guide.locator('.dc-workout-action-snapshot');
   assert.equal(await action.getAttribute('data-workout-action-kind'),'set');assert.equal(await action.getAttribute('data-workout-action-anchor'),workoutSetAnchor(previous.id,previous.items[0],0));
   assert.match(await action.locator('[data-workout-current-value=weight]').innerText(),/20/);assert.match(await action.locator('[data-workout-current-value=amount]').innerText(),/10/);
   const actionInk=await action.evaluate(el=>({surface:getComputedStyle(el).backgroundColor,ink:getComputedStyle(el.querySelector('.dc-workout-action-heading strong')).color}));
   assert.ok(contrast(rgbHex(actionInk.surface),rgbHex(actionInk.ink))>=4.5,'Next action contrast in '+theme);

   assert.equal(await guide.locator('[data-guide-kind=set] article').count(),3);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   const contrastInfo=await guide.evaluate(el=>({surface:getComputedStyle(el).backgroundColor,text:getComputedStyle(el.querySelector('h2')).color}));assert.ok(contrast(rgbHex(contrastInfo.surface),rgbHex(contrastInfo.text))>=4.5,'Workout guidance contrast in '+theme);
   await guide.screenshot({path:join(evidence,`guided-first-workout-${language}-${width}.png`),style:'.dc-rest-timer,.mobile-bottom-nav{visibility:hidden!important}'});
   const targetBox=await guide.locator('[data-guide-action=target]').boundingBox(),headingBox=await guide.locator('h2').boundingBox(),fieldBox=await guide.locator('.dc-workout-guide-fields').boundingBox();assert.ok(targetBox.y>=headingBox.y&&targetBox.y+targetBox.height<=fieldBox.y,'Jump action remains before the detailed explanations');
   await guide.locator('.dc-workout-guide-toggle').click();assert.equal(await guide.getAttribute('data-workout-guide'),'closed');await page.reload();await guide.waitFor();assert.equal(await guide.getAttribute('data-workout-guide'),'closed');
   await guide.locator('.dc-workout-action-snapshot').waitFor();assert.equal(await guide.locator('[data-guide-action=target]').isVisible(),true,'Experienced view retains the next action when help is collapsed');
   const demoAnchor=workoutToolAnchor(previous.id,previous.items[0],'demo'),painAnchor=workoutToolAnchor(previous.id,previous.items[0],'pain');
   await guide.locator('[data-guide-action=demo]').click();await page.waitForFunction(id=>document.activeElement?.id===id,demoAnchor);assert.equal(await page.locator('details.workout-exercise-settings').first().getAttribute('open'),'');await page.locator('details.workout-exercise-settings').first().locator(':scope>summary').click();
   await guide.locator('[data-guide-action=pain]').click();await page.waitForFunction(id=>document.activeElement?.id===id,painAnchor);const pain=page.locator('[id="'+painAnchor+'"]');assert.equal(await pain.locator('button[aria-expanded]').first().getAttribute('aria-expanded'),'true');await pain.locator('button[aria-expanded]').first().click();
   assert.equal((await trainingFixture.training.feed(client.userId)).active.completedSets,0,'Demo/pain links do not record performance');

   await guide.locator('.dc-workout-guide-toggle').click();
   await guide.locator('.dc-workout-guide-more').click();await guide.locator('.dc-workout-guide-explainer').waitFor();await guide.locator('.dc-workout-guide-more').click();
   await guide.locator('[data-guide-action=target]').click();await page.waitForFunction(id=>document.activeElement?.id===id,workoutSetAnchor(previous.id,previous.items[0],0));
   assert.equal((await trainingFixture.training.feed(client.userId)).active.completedSets,0,'Guide navigation must not save or complete a set');
   const firstLine=page.locator('.set-line').first();const inputs=firstLine.locator('.smart-set-fields input:not([type=range])');
   await inputs.nth(0).fill('20');await inputs.nth(1).fill('10');await inputs.nth(3).fill('8');await inputs.nth(3).blur();await page.waitForTimeout(1100);assert.equal(await guide.getAttribute('data-guide-phase'),'record','Autosaving values must not count as completing a set');
   await firstLine.locator('.set-save').click();await firstLine.locator('[data-completed-summary]').waitFor();
   await page.waitForFunction(()=>document.querySelector('.dc-workout-guide')?.getAttribute('data-guide-phase')==='continue');
   await page.waitForFunction(anchor=>document.querySelector('.dc-workout-action-snapshot')?.getAttribute('data-workout-action-anchor')===anchor,workoutSetAnchor(previous.id,previous.items[0],1));
   assert.match(await guide.locator('.dc-workout-action-previous').innerText(),/20/);
   assert.equal(await page.locator('.session-exercise[data-workout-current=true]').count(),1);

   await page.locator('[data-save-state="saved"]').waitFor();
   assert.equal((await trainingFixture.training.feed(client.userId)).active.completedSets,1);
   const timer=page.locator('#workout-rest-timer');const initialClock=await timer.locator('output').textContent();
   await guide.locator('[data-guide-action=rest]').click();await page.waitForFunction(()=>document.activeElement?.id==='workout-rest-timer');
   assert.equal(await timer.locator('output').textContent(),initialClock,'Guide does not start a timer or alter its duration');
   await guide.locator('[data-guide-action=finish]').click();await page.waitForFunction(()=>document.activeElement?.id==='workout-finish-card');
   assert.equal((await trainingFixture.training.feed(client.userId)).active.completedSets,1,'Guide cannot finish a workout');
   await page.locator('.finish-card .button.primary').click();const summary=page.getByRole('dialog');
   await summary.locator('input').first().fill('0');await summary.locator('button[type=submit]').click();await page.locator('.dc-first-workout-milestone').waitFor();
   assert.equal((await trainingFixture.training.feed(client.userId)).history.length,1);
   await page.locator('.dc-first-workout-milestone').screenshot({path:join(evidence,`guided-first-saved-${language}-${width}.png`)});
   const post=page.locator('.dc-post-workout');await post.waitFor();assert.equal(await post.getAttribute('data-post-workout-next'),'ready');assert.equal(await post.locator('[data-post-workout-action=plan]').count(),1);assert.equal(await post.locator('[data-post-workout-action=readiness]').count(),1);
   assert.match(await post.locator('.dc-post-workout-grid article').first().innerText(),/1\/5/);
   assert.equal(await post.locator('[data-workout-followup]').count(),0,'Do not offer a next-day form before the due date');
   const postInk=await post.evaluate(el=>({surface:getComputedStyle(el).backgroundColor,text:getComputedStyle(el.querySelector('h2')).color}));assert.ok(contrast(rgbHex(postInk.surface),rgbHex(postInk.text))>=4.5,'Saved feedback contrast in '+theme);
   await post.screenshot({path:join(evidence,`post-first-workout-${language}-${width}.png`),style:'.mobile-bottom-nav,.topbar,.toast{visibility:hidden!important}'});
   await post.locator('[data-post-workout-action=readiness]').click();await page.waitForFunction(()=>location.hash==='#readiness');
   // Move only the disposable fixture's timestamps back to make its genuine next-day report due.
   const past=new Date(Date.now()-2*86400000);const pastStart=new Date(past.getTime()-1800000);
   trainingFixture.sql.prepare('UPDATE training_sessions SET finished_at=?,started_at=? WHERE id=? AND owner_id=?').run(past.toISOString(),pastStart.toISOString(),previous.id,client.userId);
   const priorSets=structuredClone((await trainingFixture.training.feed(client.userId)).history[0].items);
   await page.goto(`${origin}/?lang=${language}&followup=${previous.id}#home`);await page.reload();
   const follow=page.locator('.dc-home-followup');await follow.waitFor();assert.equal(await follow.getAttribute('data-home-followup'),previous.id);
   await follow.locator('.dc-home-followup-heading .button').click();const form=follow.locator('[data-workout-followup]');await form.waitFor();await follow.screenshot({path:join(evidence,`home-followup-${language}-${width}.png`),style:'.mobile-bottom-nav,.topbar,.toast{visibility:hidden!important}'});
   const select=form.locator('[data-slot=select-trigger]');await select.click();await page.getByRole('option',{name:'0',exact:true}).click();
   await verifyActionEdges(form.locator('[data-followup-save]'));
   await form.locator('[data-followup-save]').click();await follow.waitFor({state:'detached'});
   const checked=(await trainingFixture.training.feed(client.userId)).history[0];assert.equal(checked.followup.pain,0);assert.deepEqual(checked.items,priorSets);
   await page.reload();await page.locator('.dc-premium-hero').waitFor();assert.equal(await page.locator('.dc-home-followup').count(),0,'A confirmed report is no longer due');

  }
  const started=await trainingFixture.training.start(client.userId,{requestId:randomUUID(),before:0});
  const benchAnchor=workoutExerciseAnchor(started.id,started.items[0]);
  responses['/api/program']={...responses['/api/program'],items:await trainingFixture.training.getPlan(client.userId)};
  await page.setViewportSize({width,height:900});await page.goto(`${origin}/?lang=${language}#workout`);await page.reload();
  if(await page.locator('.session-exercise .exercise-disclosure-toggle').first().getAttribute('aria-expanded')==='false')await page.locator('.session-exercise .exercise-disclosure-toggle').first().click();
  const view=page.locator('.dc-workout-view');await view.waitFor();
  if(workout4){const guide=page.locator('.dc-workout-guide');await guide.waitFor();assert.equal(await guide.getAttribute('data-workout-guide'),'closed','Experienced accounts start with guidance collapsed');assert.equal(await guide.locator('.dc-workout-action-snapshot').isVisible(),true);await guide.locator('.dc-workout-guide-toggle').click();assert.equal(await guide.getAttribute('data-workout-guide'),'open');await guide.locator('.dc-workout-guide-toggle').click();}

  const pendingRows=page.locator('.session-exercise').first().locator('.set-line');
  assert.equal(await pendingRows.nth(0).locator('.set-entry-body').isVisible(),true);
  assert.equal(await pendingRows.nth(1).locator('.set-entry-body').isVisible(),false);
  await view.getByRole('button',{name:language==='en'?'All sets':'כל הסטים',exact:true}).click();
  assert.equal(await pendingRows.nth(1).locator('.set-entry-body').isVisible(),true);
  await view.getByRole('button',{name:language==='en'?'Focused':'ממוקד',exact:true}).click();
  assert.equal(await pendingRows.nth(1).locator('.set-entry-body').isVisible(),false);
  const flexible=page.locator('.session-flexibility').first();
  await flexible.getByRole('button',{name:language==='en'?'Add workout set':'הוספת סט לאימון',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.session-exercise')[0]?.querySelectorAll('.set-line').length===4);
  let structure=(await trainingFixture.training.feed(client.userId)).active;
  assert.equal(structure.items[0].prescription.sets,3);assert.equal(structure.items[0].targetRpes[3],null);
  await flexible.getByRole('button',{name:language==='en'?'Remove last untouched set':'הסרת הסט האחרון שטרם תועד',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.session-exercise')[0]?.querySelectorAll('.set-line').length===3);
  await flexible.getByRole('button',{name:language==='en'?'Move later':'דחיית התרגיל',exact:true}).click();
  await page.waitForFunction(expected=>document.querySelectorAll('.session-exercise')[1]?.id===expected,benchAnchor);
  structure=(await trainingFixture.training.feed(client.userId)).active;assert.equal(structure.items[1].exerciseId,'bench');assert.equal(structure.items[1].prescribedPosition,0);
  const moved=page.locator('.session-exercise').nth(1);
  if(await moved.locator('.exercise-disclosure-toggle').getAttribute('aria-expanded')==='false')await moved.locator('.exercise-disclosure-toggle').click();
  await moved.getByRole('button',{name:language==='en'?'Move earlier':'הקדמת התרגיל',exact:true}).click();
  await page.waitForFunction(expected=>document.querySelectorAll('.session-exercise')[0]?.id===expected,benchAnchor);
  const recovery=offline?await verifyWorkoutRecovery({page,fixture:trainingFixture,owner:client.userId,started,language,width,evidence,setFailure:value=>{failSetWrites=value!==false;failTrainingReads=value==='all';},readCount:()=>trainingReads,pausePatch:value=>{if(value)patchGate=new Promise(resolve=>{releasePatch=resolve;});else{releasePatch?.();patchGate=null;releasePatch=null;}}}):null;
  const first=page.locator('.set-line').first(),fields=()=>first.locator('.smart-set-fields input:not([type=range])');
  assert.ok(await page.evaluate(()=>document.querySelector('.set-line').getBoundingClientRect().top<document.querySelector('.session-exercise .atlas-exercise-links').getBoundingClientRect().top),'Set entry must precede optional anatomy information');
  if(offline)await first.getByRole('button',{name:language==='en'?'Edit set':'עריכת סט',exact:true}).click();
  await fields().nth(0).fill('');assert.equal(await fields().nth(0).inputValue(),'');
  await page.waitForTimeout(1100);assert.equal((await trainingFixture.training.feed(client.userId)).active.items[0].results[0].weight,offline?26:20,'Blank load is not silently saved as zero');
  await page.locator('[data-save-state="pending"]').waitFor();
  await fields().nth(0).fill('60');await fields().nth(0).press('Enter');assert.equal(await fields().nth(1).evaluate(e=>e===document.activeElement),true,'Enter moves to repetitions');
  await fields().nth(1).fill('10');await fields().nth(1).press('Enter');if(!await fields().nth(2).isDisabled()){assert.equal(await fields().nth(2).evaluate(e=>e===document.activeElement),true,'Enter moves to target effort');await fields().nth(2).press('Enter');}assert.equal(await fields().nth(3).evaluate(e=>e===document.activeElement),true,'Enter moves to actual effort');
  await fields().nth(3).fill('6');await fields().nth(3).press('Enter');assert.equal(await first.locator('.set-save').evaluate(e=>e===document.activeElement),true,'Enter focuses completion without completing automatically');
  const explanation=first.locator('.set-calculation-details');await explanation.waitFor();assert.equal(await explanation.getAttribute('open'),null,'Calculation detail stays out of the main entry path');
  await explanation.locator('summary').click();await explanation.locator('[data-load-detail="raw"]').waitFor();await explanation.locator('summary').click();

  assert.notEqual(await first.locator('.smart-set-metrics strong').textContent(),'—');
  await first.locator('.set-save').click();await first.locator('.set-save.saved').waitFor({state:'attached'});await first.locator('[data-completed-summary]').waitFor();
  if(!offline){await first.locator('.set-entry-body').waitFor({state:'hidden'});await page.waitForFunction(()=>{const edit=document.querySelector('.set-line .set-edit');return edit&&!edit.disabled&&edit===document.activeElement;});}
  else await first.locator('.set-edit').click();
  const readback=await first.locator('[data-completed-summary]>div').first().boundingBox(),savedRow=await first.boundingBox();assert.ok(readback.width>=savedRow.width*.7,'Saved readback must retain readable width: '+JSON.stringify({readback,savedRow}));
  await first.locator('.set-next').click();await page.waitForFunction(()=>document.querySelectorAll('.set-line')[1]===document.activeElement);

  let persisted=(await trainingFixture.training.feed(client.userId)).active;
  assert.equal(persisted.completedSets,1);assert.equal(persisted.items[0].results[0].weight,60);assert.equal(persisted.items[0].results[0].actualRpe,6);assert.ok(persisted.items[0].results[1].weight>60,'Lower actual RPE must suggest more load for the next set');
  if(workout4){const focus=page.locator('.dc-workout-action-snapshot');await page.waitForFunction(anchor=>document.querySelector('.dc-workout-action-snapshot')?.getAttribute('data-workout-action-anchor')===anchor,workoutSetAnchor(started.id,persisted.items[0],1));await focus.locator('[data-workout-reference=saved-automatic]').waitFor();}

  if(workout4){
   const suggested=persisted.items[0].results[1].weight;assert.ok(Math.abs(suggested-62.8571)<.0001,'Continuous next-set load should persist without equipment rounding');
   const timer=page.getByRole('region',{name:language==='en'?'Rest timer':'טיימר מנוחה'});
   const timerLabels=await timer.locator('.button span').evaluateAll(nodes=>nodes.map(node=>{const range=document.createRange();range.selectNodeContents(node);return {height:range.getBoundingClientRect().height,font:parseFloat(getComputedStyle(node).fontSize)}}));
   assert.ok(timerLabels.length>0&&timerLabels.every(label=>label.height<=label.font*1.8),'Timer action text must remain on one line: '+JSON.stringify(timerLabels));
   await timer.getByRole('button',{name:language==='en'?'Start':'התחלה',exact:true}).click();
   await page.goto(origin+'/?lang='+language+'#plan');await page.locator('.plan-workspace').waitFor();await page.goto(origin+'/?lang='+language+'#workout');await timer.waitFor();await page.waitForTimeout(1200);
   assert.notEqual(await timer.locator('output').textContent(),'01:30','Timer survives navigation');await timer.getByRole('button',{name:language==='en'?'Pause':'השהיה',exact:true}).click();
  }
  await page.reload();if(await page.locator('.session-exercise .exercise-disclosure-toggle').first().getAttribute('aria-expanded')==='false')await page.locator('.session-exercise .exercise-disclosure-toggle').first().click();
  assert.equal(await first.locator('.set-entry-body').isVisible(),false,'Saved sets resume as compact readback');
  await first.getByRole('button',{name:language==='en'?'Edit set':'עריכת סט',exact:true}).click();
  assert.equal(await first.locator('.set-entry-body').isVisible(),true,'Editing a completed set is explicit and preserves saved values');
  assert.equal(await fields().nth(0).inputValue(),'60');assert.equal(await fields().nth(3).inputValue(),'6');
  await fields().nth(3).fill('8');
  await fields().nth(3).press('Enter');
  await page.waitForFunction(()=>document.querySelectorAll('.set-line')[1]?.querySelector('.smart-set-fields input:not([type=range])')?.value==='60');const automaticNext=page.locator('.set-line').nth(1).locator('.smart-set-fields input:not([type=range])');assert.equal(await automaticNext.nth(1).inputValue(),'10');assert.equal(await automaticNext.nth(2).inputValue(),'8');assert.equal(await automaticNext.nth(3).inputValue(),'','Actual effort remains empty on the next set');
  await fields().nth(0).fill('61.5');await first.locator('.set-save').click();await first.locator('.set-save.saved').waitFor({state:'attached'});await first.locator('[data-completed-summary]').waitFor();
  // A queued set also has .saved and a completed summary. Require a clear
  // queue and an acknowledged workout before asserting the persisted values.
  await page.locator('[data-save-state="saved"]').waitFor();
  const edited=(await trainingFixture.training.feed(client.userId)).active;
  assert.equal(edited.id,started.id);
  const corrected=edited.items[0].results[0];
  assert.deepEqual([corrected.done,corrected.weight,corrected.actualRpe],[true,61.5,8]);
  if(workout4){const second=page.locator('.set-line').nth(1);await second.locator('.smart-set-fields input:not([type=range])').nth(0).fill('63.125');const fits=await second.locator('.smart-set-fields input:not([type=range])').nth(0).evaluate(input=>{const style=getComputedStyle(input),ctx=document.createElement('canvas').getContext('2d');ctx.font=style.font;const spinner=style.appearance==='textfield'?0:16;return ctx.measureText(input.value).width<=input.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-spinner;});assert.equal(fits,true,'Decimal load must fit visibly in the input');await second.locator('.smart-set-fields input:not([type=range])').nth(3).fill('8');await second.locator('.set-save').click();await second.locator('.set-save.saved').waitFor({state:'attached'});await second.locator('[data-completed-summary]').waitFor();
   await page.locator('[data-save-state="saved"]').waitFor();
   const manual=(await trainingFixture.training.feed(client.userId)).active.items[0].results[1];
   assert.deepEqual([manual.done,manual.weight,manual.weightSource,manual.actualRpe],[true,63.125,'manual',8]);
  }
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(evidence,`workout-saved-set-${width}-${language}.png`),fullPage:true});
  await page.locator('.finish-card .button.primary').click();const dialog=page.getByRole('dialog');
  await dialog.locator('input').first().fill('0');await dialog.locator('button[type=submit]').click();await page.locator('.workout-saved').waitFor();
  if(workout4){const post=page.locator('.dc-post-workout');await post.waitFor();assert.equal(await post.getAttribute('data-post-workout-next'),'ready');assert.match(await post.locator('.dc-post-workout-grid article').nth(1).innerText(),/2 /);assert.equal(await post.locator('[data-post-workout-effort]').count(),1);await post.screenshot({path:join(evidence,`post-comparison-${language}-${width}.png`),style:'.mobile-bottom-nav,.topbar,.toast{visibility:hidden!important}'});await page.getByRole('heading',{name:language==='en'?'Workout saved':'האימון נשמר',exact:true}).waitFor();await page.locator('.workout-saved [data-record-count="2"]').waitFor();assert.equal(await page.locator('.workout-saved [data-workout-record="weight"]').count(),1);assert.equal(await page.locator('.workout-saved [data-workout-record="estimate"]').count(),1);assert.equal(await page.locator('.workout-saved [data-workout-comparison] [data-metric="weight"] [data-delta="up"]').count(),1);assert.match(await page.locator('.workout-finish-stats').textContent(),/1,246[.,]3/);await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(evidence,`workout-complete-${width}-${language}.png`),fullPage:true});}
  await page.locator('.workout-saved .button.primary').click();await page.waitForFunction(id=>{const row=document.getElementById(id);return row?.open&&document.activeElement===row;},workoutHistoryAnchor(started.id));await page.locator('.history-session [data-recorded-set=done]').first().waitFor();
  persisted=await trainingFixture.training.feed(client.userId);assert.equal(persisted.active,null);assert.equal(persisted.history.length,workout4?2:1);assert.equal(persisted.history[0].completedSets,workout4?2:1);assert.equal(persisted.history[0].items[0].results[0].weight,61.5);
  await page.locator('[data-progress-topic=overview]').click();
  const weekly=page.locator('.dc-weekly-prominent');await weekly.locator('.dc-weekly-smart').waitFor();
  if(workout4){await weekly.locator('[data-weekly-next-edit]').click();await weekly.locator('[data-weekly-next-input]').fill('3');await weekly.locator('[data-weekly-next-save]').click();await weekly.locator('[data-weekly-next-edit]').waitFor();await page.waitForFunction(()=>document.querySelector('.dc-weekly-next-goal p')?.textContent.includes('3'));const persistedGoal=(await weeklyProgressStore(trainingFixture.db).report(client,client.userId)).nextGoal;assert.equal(persistedGoal.planned,3);assert.equal(persistedGoal.version,1);}
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(evidence,`workout-history-${width}-${language}.png`),fullPage:true});
  if(workout4&&language==='he'&&width===390){
   const held=await trainingFixture.training.start(client.userId,{requestId:randomUUID(),before:0});
   await trainingFixture.training.patch(client.userId,{action:'set',id:held.id,version:held.version,exerciseId:'bench',setIndex:0,done:true,weight:20,amount:10,actualRpe:8});
   responses['/api/onboarding'].trainingBlocked=true;
   await page.goto(origin+'/?lang=he&held=1#workout');await page.reload();await page.locator('.workout-exercises .care-form').waitFor();
   await page.locator('.finish-card .button.primary').click();const dialog=page.getByRole('dialog');await dialog.locator('input').first().fill('0');await dialog.locator('button[type=submit]').click();
   const post=page.locator('.dc-post-workout');await post.waitFor();assert.equal(await post.getAttribute('data-post-workout-next'),'review');
   assert.equal(await post.locator('[data-post-workout-action=messages]').count(),1);assert.equal(await post.locator('[data-post-workout-action=plan],[data-post-workout-action=readiness]').count(),0);
   await page.goto(origin+'/?lang=he&held=weekly#history');await page.reload();await page.locator('.dc-weekly-smart').waitFor();assert.equal(await page.locator('[data-weekly-next-edit]').count(),0);
   await page.goto(origin+'/?lang=he&held=empty#workout');await page.reload();await page.locator('.care-empty').getByRole('heading',{name:'פתיחת אימון מושהית עד לבירור רפואי'}).waitFor();assert.equal(await page.locator('.dc-workout-guide').count(),0);
   responses['/api/onboarding'].trainingBlocked=false;
  }
  workoutChecks.push({language,width,save:true,edit:true,reload:true,finish:true,history:true,nextLoad:true,recovery});console.log('PASS SQLite workout save/edit/reload/finish/history/next-load',theme,language,width);
 }
 trainingFixture=null;for(const close of cleanups.splice(0))close();Object.assign(responses,screenshotResponses);
 for(const width of matrixWidths){
  await page.setViewportSize({width,height:900});
  for(const section of (process.env.DC_UI3_SECTIONS?.split(',')??['home','plan','workout','history','learn','library','details','recovery','consult','care','more'])){
   await page.goto(`${origin}/?lang=he#${section==='details'?'library?exercise=bench':section}`);await page.locator('.dc-ui3').waitFor();await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);await page.waitForTimeout(900);if(section==='workout')if(await page.locator('.session-exercise .exercise-disclosure-toggle').first().getAttribute('aria-expanded')==='false')await page.locator('.session-exercise .exercise-disclosure-toggle').first().click();
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false,`${section} overflows at ${width}`);
   await page.evaluate(()=>scrollTo(0,0));
   if(section==='home'){if(width<=760){const nav=await page.locator('.mobile-bottom-nav').evaluate(el=>({text:getComputedStyle(el.querySelector('button.active')).color,background:getComputedStyle(el).backgroundColor}));assert.ok(contrast(rgbHex(nav.text),rgbHex(nav.background))>=4.5,'Active navigation text contrast in '+theme+': '+JSON.stringify(nav));}const hero=await page.locator('.dc-premium-hero').evaluate(el=>({heading:getComputedStyle(el.querySelector('h2')).color,background:getComputedStyle(el).getPropertyValue('--dc-background').trim(),body:getComputedStyle(el.querySelector('p')).color}));assert.equal(hero.heading,'rgb(255, 255, 255)','Image hero heading must stay readable in '+theme);assert.equal(hero.body,'rgb(197, 212, 223)','Image hero description must stay readable in '+theme);assert.equal(hero.background,'#030b14','Narrow image overlay must retain its dark background');const colors=await page.locator('.dc-premium-hero .button').evaluate(el=>({background:getComputedStyle(el).backgroundColor,button:getComputedStyle(el).getPropertyValue('--dc-button').trim()}));assert.equal(colors.background,buttonRgb,JSON.stringify(colors));assert.equal(colors.button.toLowerCase(),colorsFor(appearance).button.toLowerCase(),JSON.stringify(colors));}
   if(section==='details')assert.equal(await page.locator('.care-gate').count(),0,'Exercise detail must load, not show a sign-in gate');if(section==='history'){await page.locator('.dc-progress-consistency-details>summary').click();const labels=await page.locator('.dc-progress-consistency-details .training-metrics > div > span').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));assert.ok(labels.length>0);assert.ok(labels.every(w=>w>=96),'Consistency metric labels must remain readable: '+labels.join(','));}await page.screenshot({path:join(evidence,`${section}-${width}.png`),fullPage:true});if(section==='home')await page.screenshot({path:join(evidence,`home-${width}-viewport.png`)});if(section==='history'){await page.locator('[data-progress-topic=activity]').click();await page.locator('[data-progress-card=recovery] .activity-card').first().screenshot({path:join(evidence,`cardio-${width}.png`),style:'.topbar,.mobile-bottom-nav{visibility:hidden!important}'});await page.locator('[data-progress-topic=strength]').click();await page.locator('.dc-progress-advanced-analysis>summary').click();await page.locator('.performance-panel').screenshot({path:join(evidence,`strength-${width}.png`),style:'.topbar,.mobile-bottom-nav{visibility:hidden!important}'});}checks.push({section,width,overflow});
  }
 }
 await page.setViewportSize({width:390,height:900});await page.goto(origin+'/?lang=he#workout');await page.getByRole('region',{name:'טיימר מנוחה'}).waitFor();
 const timer=page.getByRole('region',{name:'טיימר מנוחה'});await timer.getByRole('button',{name:'התחלה',exact:true}).click();await page.waitForTimeout(1200);assert.notEqual(await timer.locator('output').textContent(),'01:30');await timer.getByRole('button',{name:'השהיה',exact:true}).click();const paused=await timer.locator('output').textContent();await page.waitForTimeout(1100);assert.equal(await timer.locator('output').textContent(),paused);await timer.getByRole('button',{name:'איפוס',exact:true}).click();assert.equal(await timer.locator('output').textContent(),'01:30');
 for(const width of matrixWidths){await page.setViewportSize({width,height:900});for(const section of (process.env.DC_UI3_SECTIONS?.split(',')??['home','plan','workout','history','learn','library','details','recovery','consult','care','more'])){await page.goto(`${origin}/?lang=en#${section==='details'?'library?exercise=bench':section}`);await page.locator('.dc-ui3').waitFor();await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);await page.waitForTimeout(800);assert.equal(await page.locator('html').getAttribute('dir'),'ltr');if(workout4&&section==='workout'){await page.getByRole('button',{name:'Complete set',exact:true}).first().waitFor();assert.equal(await page.locator('.next-set-badge').first().textContent(),'Next set');}assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(section==='details')assert.equal(await page.locator('.care-gate').count(),0,'Exercise detail must load, not show a sign-in gate');if(section==='history'){await page.locator('.dc-progress-consistency-details>summary').click();const labels=await page.locator('.dc-progress-consistency-details .training-metrics > div > span').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));assert.ok(labels.length>0);assert.ok(labels.every(w=>w>=96),'Consistency metric labels must remain readable: '+labels.join(','));}await page.screenshot({path:join(evidence,`${section}-${width}-en.png`),fullPage:true});checks.push({section,width,language:'en',overflow:false});}}
 await page.setViewportSize({width:390,height:900});
 responses['/api/onboarding'].trainingBlocked=true;
 await page.goto(origin+'/?lang=he#home');await page.reload();await page.locator('.dc-premium-hero').waitFor();await page.waitForTimeout(500);assert.equal(await page.locator('.dc-premium-hero').getByRole('button',{name:'לשליחת הודעה לצוות הרפואי',exact:true}).count(),1);assert.equal(await page.locator('.dc-premium-hero .button').count(),1);await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(evidence,'home-blocked-390.png')});
 responses['/api/onboarding'].trainingBlocked=false;responses['/api/activity'].summary.today=null;responses['/api/wellness'].records=[];
 await page.reload();await page.locator('.dc-premium-hero').waitFor();await page.waitForTimeout(500);assert.equal(await page.locator('.dc-ui3-rings strong').nth(1).textContent(),'—');assert.equal(await page.locator('.dc-ui3-rings strong').nth(2).textContent(),'—');await page.screenshot({path:join(evidence,'home-empty-390.png')});

 // Exercise the actual shared Premium shell for staff, not only isolated components.
 responses['/api/account']={signedIn:true,canManageServices:false,careRole:'coach'};
 responses['/api/dashboard']={role:'coach',canAdmin:false,newUsers:1,unread:0,clients:[{id:'synthetic-client',name:'Synthetic QA Trainee',phone:'',goal:'Strength training',createdAt:now,unread:0,appointments:[],activity:null}],reviews:[],requests:[],audit:[]};
 responses['/api/staff-review-queue']={items:[],limited:false};
 responses['/api/documents/reviews']={items:[],limited:false};
 responses['/api/team-tasks']={tasks:[],options:[],limited:false,selfEmail:'qa-coach@example.test',today:day};
 responses['/api/user-management']={users:[{user_id:'synthetic-client',display_name:'Synthetic QA Trainee',email:'qa-trainee@example.test',role:'trainee',approval:'approved',status:'active',coach_id:'synthetic-coach',coach_name:'Synthetic QA Coach',guidance_mode:'coached',version:1,joined_at:Date.now(),secretary:0,owner:0,can_edit:true}],coaches:[{user_id:'synthetic-coach',display_name:'Synthetic QA Coach'}],hasMore:false,coachesTruncated:false,permission:'owner',viewerId:'synthetic-owner'};
 for(const width of matrixWidths)for(const language of ['he','en'])for(const section of (workout4?[]:['dashboard','users'])){
  responses['/api/account']={signedIn:true,canManageServices:section==='users',careRole:section==='users'?'clinician':'coach'};
  await page.setViewportSize({width,height:900});
  await page.goto(`${origin}/?lang=${language}#${section}`);
  await page.locator('.dc-ui3').waitFor();await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);
  if(section==='users'){await page.waitForFunction(()=>location.hash==='#users');const row=page.locator('.um-table tbody tr[data-user-id="synthetic-client"]');await row.waitFor();assert.equal((await row.locator('td').first().textContent()).trim(),'Synthetic QA Trainee');await row.getByRole('button',{name:language==='he'?'עריכת Synthetic QA Trainee':'Edit Synthetic QA Trainee',exact:true}).waitFor();}
  else {const roster=page.locator('details').filter({has:page.locator('#doctor-patient-roster')});await roster.locator('summary').first().click();await roster.getByRole('heading',{name:'Synthetic QA Trainee',exact:true}).waitFor();const file=roster.locator('article').filter({has:page.getByRole('heading',{name:'Synthetic QA Trainee',exact:true})}).locator('a[href*="synthetic-client"]').first();await file.waitFor();}
  assert.equal(await page.locator('.care-gate').count(),0,`${section} must load synthetic staff data`);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${section} ${language} ${width}`);
  await page.screenshot({path:join(evidence,`${section}-${width}-${language}.png`),fullPage:true});checks.push({section,width,language,overflow:false});
 }

 assert.deepEqual(errors,[]);
 await writeFile(join(evidence,'results.json'),JSON.stringify({theme,checks,workoutChecks,timer:'start/pause/reset passed',errors},null,2));console.log(JSON.stringify({theme,screenshots:checks.length,workoutChecks,evidence,timer:'passed',errors}));
 }
}finally{for(const close of cleanups)close();await browser?.close();await server.close();await rm(fixture,{recursive:true,force:true});}
