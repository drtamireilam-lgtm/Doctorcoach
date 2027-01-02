// Real React workspace + real SQLite-backed appointment store. Synthetic records only.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {platform,doctor,client} from '../tests/platform-db.mjs';
import {googleCalendarStore,CALENDAR_SCOPE} from '../lib/google-calendar.ts';
import {appointmentDate,israelAppointmentTime} from '../lib/appointments.ts';
const require=createRequire(import.meta.url),wr=require.resolve('wrangler/package.json'),{build}=createRequire(wr)('esbuild');
const root=fileURLToPath(new URL('../',import.meta.url)),evidence=root+'/.sites-runtime/consultation-evidence';await mkdir(evidence,{recursive:true});
await build({entryPoints:[root+'/tests/fixtures/consultation-browser.tsx'],outfile:evidence+'/fixture.js',bundle:true,conditions:['style'],platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
let db,calendar,events,providerFail,publicEvent=false;const cleanups=[];
const calendarConfig={clientId:'synthetic',ownerEmail:doctor.email,adminEmails:doctor.email,encryptionKey:randomBytes(32).toString('base64url')};
async function google(url,init={}){if(url.endsWith('/token'))return Response.json({access_token:'synthetic',refresh_token:'synthetic',scope:CALENDAR_SCOPE});if(url.endsWith('/userinfo'))return Response.json({email:doctor.email,verified_email:true});if(providerFail)return Response.json({error:'SYNTHETIC FAILURE'},{status:503});const id=new URL(url).pathname.split('/').at(-1);if(init.method==='POST'){const body=JSON.parse(init.body);events.set(body.id,{...body,visibility:publicEvent?'public':body.visibility,etag:'"synthetic"'});return Response.json({id:body.id});}
 if(init.method==='PATCH'){
  const current=events.get(id);
  if(!current)return Response.json({},{status:404});
  if(init.headers['If-Match']!==current.etag)return Response.json({},{status:412});
  const body=JSON.parse(init.body);
  events.set(id,{...current,...body,visibility:publicEvent?'public':body.visibility,etag:'"synthetic"'});
  return Response.json({id});
 }
 if(init.method==='DELETE'){events.delete(id);return new Response(null,{status:204});}return events.has(id)?Response.json(events.get(id)):Response.json({}, {status:404});}

async function reset(){for(const close of cleanups.splice(0))close();db=platform({after:fn=>cleanups.push(fn)});events=new Map();providerFail=true;calendar=googleCalendarStore(db.db,calendarConfig,google);await calendar.credentials(doctor,'SYNTHETIC-SECRET',0);const begin=await calendar.begin(doctor);await calendar.finish(doctor,begin.state,begin.state,'synthetic');for(const [name,state] of [['Pending Synthetic','requested'],['Upcoming Synthetic','scheduled'],['Overdue Synthetic','scheduled'],['Absent Synthetic','scheduled'],['Completed Synthetic','completed'],['Cancelled Synthetic','cancelled'],['NoShow Synthetic','no_show']]){const a=await db.appointments.create(client,{id:randomUUID(),clientName:name,serviceId:'medical-video',expectedPrice:30000,preference:'Synthetic preference'});db.sql.prepare('UPDATE care_appointments SET state=?,starts_at=?,ends_at=? WHERE id=?').run(state,name.startsWith('Upcoming')?'2090-01-01T10:00:00Z':'2000-01-01T10:00:00Z',name.startsWith('Upcoming')?'2090-01-01T10:30:00Z':'2000-01-01T10:30:00Z',a.id);}}
await reset();
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://local');
 if(u.pathname==='/api/google-calendar'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({canConfigure:false}));}
 if(u.pathname==='/api/appointments'){
  res.setHeader('Content-Type','application/json');
  if(req.method==='POST'){let body='';for await(const chunk of req)body+=chunk;const payload=JSON.parse(body);assert.equal(payload.expectedViewerId,doctor.userId);const a=payload.action==='retryCalendar'?await db.appointments.calendarTarget(doctor,payload.id,payload.version):await db.appointments.update(doctor,payload);const calendarSync=['schedule','cancel','retryCalendar'].includes(payload.action)?await calendar.sync(a.id,undefined,payload.action==='retryCalendar'):{status:'disabled'};return res.end(JSON.stringify({appointment:a,calendarSync}));}
  const {appointments,nextOffset}=await db.appointments.listPage(doctor,true,{offset:Number(u.searchParams.get('offset')),provider:u.searchParams.get('provider')??undefined,view:u.searchParams.get('view')??undefined,query:new URLSearchParams(req.headers['x-dc-search']).get('q')??u.searchParams.get('query')??undefined,status:u.searchParams.get('status')??undefined,dateFrom:u.searchParams.get('from')??undefined,dateTo:u.searchParams.get('to')??undefined});
  const statuses=await calendar.statuses(appointments.map(a=>a.id)),details=await calendar.details(appointments.map(a=>a.id));return res.end(JSON.stringify({viewerId:doctor.userId,appointments:appointments.map(a=>({...a,calendarStatus:statuses[a.id]??'none',calendarSync:details[a.id]})),canConfigureCalendar:false,canComplete:true,pendingCount:await db.appointments.pendingCount(doctor),nextOffset}));
 }
 if(u.pathname==='/fixture.js'||u.pathname==='/fixture.css'){res.setHeader('Content-Type',u.pathname.endsWith('.js')?'text/javascript':'text/css');return res.end(await readFile(evidence+u.pathname));}
 res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><html lang="he" dir="rtl" class="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
 }catch(error){res.statusCode=error.status??500;res.end(JSON.stringify({error:error.message}));}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CONSULTATION_CHROMIUM_PATH});
async function checkSearch(lang){
 await reset();
 const insert=db.sql.prepare(`INSERT INTO care_appointments
  (id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,created_at,updated_at)
  VALUES(?,'client',?,'medical-video',?,?,30,30000,'','requested',?,'2025-01-01')`);
 for(let i=0;i<99;i++)insert.run(randomUUID(),'Synthetic '+i,'Consult','tamir','2025-01-01');
 insert.run(randomUUID(),'בדיקה Synthetic','Nutrition Service','lior','2024-01-01');
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(20000);
 const urls=[];
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.pathname==='/api/appointments')urls.push(u);
  return u.origin===origin?r.continue():r.abort();
 });
 await page.goto(origin+'/?lang='+lang);
 const search=page.locator('.appointment-list-tools input');
 const next=page.getByRole('button',{name:lang==='en'?'Next page':'העמוד הבא',exact:true});
 await next.waitFor();
 const match=page.locator('.appointment-card').filter({hasText:'בדיקה Synthetic'});
 assert.equal(await match.count(),0);
 await search.fill('בדיקה');
 await match.waitFor();
 assert.equal(await search.evaluate(el=>el===document.activeElement),true);
 assert.equal(await next.count(),0);
 await search.fill('');
 await next.click();
 await match.waitFor();
 await search.fill('nutrition');
 await page.getByRole('button',{name:lang==='en'?'Previous page':'העמוד הקודם',exact:true}).waitFor({state:'detached'});
 await match.waitFor();
 assert.equal(urls.at(-1).searchParams.get('offset'),'0');
 assert.equal(await page.locator('.appointment-card').count(),1);
 await search.fill('');
 await next.waitFor();
 await page.locator('.appointment-list-tools [role=combobox]').click();
 await page.getByRole('option').filter({hasText:/ליאור|Lior/}).click();
 await match.waitFor();
 assert.equal(await page.locator('.appointment-card').count(),1);
 db.sql.prepare("UPDATE care_appointments SET client_name='בדיקה Closed' WHERE state='completed'").run();
 await page.getByRole('button',{name:lang==='en'?'Consultation history':'היסטוריית ייעוצים',exact:true}).click();
 await page.getByLabel(lang==='en'?'Search by patient name':'חיפוש לפי שם מטופל',{exact:true}).fill('בדיקה');
 await page.locator('summary').filter({hasText:'בדיקה Closed'}).waitFor();
 assert.equal(urls.at(-1).searchParams.get('search'),'1');
 assert.ok(urls.every(u=>!u.searchParams.has('query')&&!/בדיקה|nutrition/i.test(decodeURIComponent(u.href))));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.close();
 console.log('PASS active staff search across pages',lang);
}
try{
 for(const lang of ['he','en'])await checkSearch(lang);
 for(const lang of ['he','en'])for(const width of [390,1440]){
 await reset();const page=await browser.newPage({viewport:{width,height:1000},isMobile:width===390,hasTouch:width===390,timezoneId:width===390?'Asia/Jerusalem':'America/New_York'});page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());await page.goto(origin+'/?lang='+lang);
 const en=lang==='en';await page.getByRole('heading',{name:en?'Pending consultations (1)':'ממתינים לאישור (1)',exact:true}).waitFor();
 await page.getByRole('heading',{name:en?'Upcoming consultations (1)':'ייעוצים קרובים (1)',exact:true}).waitFor();
 await page.getByRole('heading',{name:en?'Action required (2)':'דורשים טיפול (2)',exact:true}).waitFor();
 assert.equal(await page.getByText('Completed Synthetic',{exact:true}).count(),0);
 // A future appointment must keep its slot until cancellation or rescheduling.
 const followup=en?'Mark as requiring follow-up':'סימון נדרש מעקב';
 const cardFor=name=>page.locator('.appointment-card').filter({hasText:name});
 assert.equal(await cardFor('Upcoming Synthetic').getByRole('button',{name:followup,includeHidden:true}).count(),0);
 assert.equal(await cardFor('Overdue Synthetic').getByRole('button',{name:followup,includeHidden:true}).count(),1);
 const pending=page.locator('.appointment-card').filter({hasText:'Pending Synthetic'});
 await pending.getByRole('button',{name:en?'Schedule consultation':'תיאום מועד',exact:true}).click();
 await pending.locator('input[type="datetime-local"]').fill('2090-01-02T12:00');
 await pending.getByRole('button',{name:en?'Confirm and update time':'אישור ועדכון המועד',exact:true}).click();
 await page.getByRole('heading',{name:en?'Pending consultations (0)':'ממתינים לאישור (0)',exact:true}).waitFor();
 const approved=page.locator('.appointment-card').filter({hasText:'Pending Synthetic'});
 await approved.getByText(en?'The consultation was approved, but Google Calendar synchronization failed.':'הייעוץ אושר, אך הסנכרון ל-Google Calendar נכשל.',{exact:true}).waitFor();assert.equal(events.size,0);await page.screenshot({path:evidence+'/'+lang+'-'+width+'-calendar-failed.png',fullPage:true});providerFail=false;await approved.getByRole('button',{name:en?'Retry Calendar sync':'סנכרן שוב ליומן',exact:true}).click();await approved.getByText(en?'Synchronized':'סונכרן',{exact:false}).waitFor();assert.equal(events.size,1);const persisted=db.sql.prepare("SELECT event_id,last_synced_at FROM google_calendar_sync WHERE appointment_id=(SELECT id FROM care_appointments WHERE client_name='Pending Synthetic')").get();assert.ok(persisted.event_id);assert.ok(persisted.last_synced_at);providerFail=true;await approved.getByRole('button',{name:en?'Retry Calendar sync':'סנכרן שוב ליומן',exact:true}).click();await approved.getByText(en?'The consultation was approved, but Google Calendar synchronization failed.':'הייעוץ אושר, אך הסנכרון ל-Google Calendar נכשל.',{exact:true}).waitFor();providerFail=false;await approved.getByRole('button',{name:en?'Retry Calendar sync':'סנכרן שוב ליומן',exact:true}).click();await approved.getByText(en?'Synchronized':'סונכרן',{exact:false}).waitFor();assert.equal(events.size,1);await page.screenshot({path:evidence+'/'+lang+'-'+width+'-calendar-synced.png',fullPage:true});

 // Even after a prior good receipt, a matching time and ID alone cannot
 // confirm the privacy of a new write. The appointment remains scheduled.
 const retrySync=approved.getByRole('button',{name:en?'Retry Calendar sync':'סנכרן שוב ליומן',exact:true});
 const privacyWarning=approved.getByText(en?'Could not verify that this event is private. Check its privacy settings in Google Calendar and try again.':'לא ניתן לאמת שהאירוע פרטי. בדקו את הגדרות הפרטיות שלו ב־Google Calendar ונסו שוב.',{exact:true});
 publicEvent=true;
 await retrySync.click();
 await privacyWarning.waitFor();
 assert.equal(events.get(persisted.event_id).visibility,'public');
 assert.equal(await approved.getByText(en?'Synchronized':'סונכרן',{exact:false}).count(),0);
 publicEvent=false;
 await retrySync.click();
 await privacyWarning.waitFor({state:'detached'});
 await approved.getByText(en?'Synchronized':'סונכרן',{exact:false}).waitFor();
 assert.equal(events.size,1);
 assert.equal(events.get(persisted.event_id).visibility,'private');
 console.log('PASS Calendar privacy warning and same-event repair',lang,width);

 // An incomplete version lookup must leave the original event intact
 // while the appointment moves locally. Restore the tag and retry once.
 const original=events.get(persisted.event_id);
 original.location='Synthetic room';
 delete original.etag;
 await approved.getByRole('button',{name:en?'Reschedule consultation':'שינוי מועד',exact:true}).click();
 await approved.locator('input[type="datetime-local"]').fill('2090-01-03T12:00');
 await approved.getByRole('button',{name:en?'Confirm and update time':'אישור ועדכון המועד',exact:true}).click();
 // A version refresh remounts the card. Wait for the persisted appointment time
 // before opening a dialog, otherwise the old card's dialog can disappear.
 await approved.locator('.appointment-time').filter({hasText:appointmentDate(israelAppointmentTime('2090-01-03T12:00'),lang)}).waitFor();
 const versionWarning=approved.getByText(en?'Could not verify the Google Calendar event version. Try syncing again.':'לא ניתן לאמת את גרסת האירוע ב־Google Calendar. נסו לסנכרן שוב.',{exact:true});
 await versionWarning.waitFor();
 assert.equal(events.get(persisted.event_id),original);
 assert.equal(await approved.getByText(en?'Synchronized':'סונכרן',{exact:false}).count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 original.etag='"current"';
 await retrySync.click();
 await versionWarning.waitFor({state:'detached'});
 await approved.getByText(en?'Synchronized':'סונכרן',{exact:false}).waitFor();
 assert.equal(events.get(persisted.event_id).start.dateTime,israelAppointmentTime('2090-01-03T12:00'));
 assert.equal(events.get(persisted.event_id).location,'Synthetic room');
 console.log('PASS Calendar version warning and single-event reschedule',lang,width);
 assert.equal(events.size,1);await page.getByRole('heading',{name:en?'Pending consultations (0)':'ממתינים לאישור (0)',exact:true}).waitFor();
 await page.locator('.appointment-card').filter({hasText:'Pending Synthetic'}).getByRole('button',{name:en?'Cancel request / appointment':'ביטול הבקשה / המפגש',exact:true}).click();
 // Lose the provider only after verifying the rescheduled event.
 providerFail=true;
 await page.getByRole('button',{name:en?'Confirm cancellation':'אישור ביטול',exact:true}).click();
 await page.getByRole('heading',{name:en?'Upcoming consultations (1)':'ייעוצים קרובים (1)',exact:true}).waitFor();
 await approved.waitFor({state:'detached'});
 await page.locator('[role="alert"][data-calendar-cancellation="review"]').filter({hasText:en?'consultation history':'היסטוריית הייעוצים'}).waitFor();
 assert.equal(events.has(persisted.event_id),true);
 await page.getByRole('button',{name:en?'Consultation history':'היסטוריית ייעוצים',exact:true}).click();
 const cancelledRow=page.locator('details').filter({has:page.locator('summary').filter({hasText:'Pending Synthetic'})});
 const warning=cancelledRow.locator('summary [data-calendar-cancellation="unverified"]');
 await warning.filter({hasText:en?'Cancellation unverified':'טרם אומת'}).waitFor();
 assert.equal(events.has(persisted.event_id),true);
 await page.reload();
 await page.getByRole('button',{name:en?'Consultation history':'היסטוריית ייעוצים',exact:true}).click();
 await warning.waitFor();
 assert.equal(events.has(persisted.event_id),true);
 providerFail=false;
 await cancelledRow.locator('summary').first().click();
 await cancelledRow.getByRole('button',{name:en?'Retry Calendar sync':'סנכרן שוב ליומן',exact:true}).click();
 await warning.waitFor({state:'detached'});
 await cancelledRow.locator('.care-muted').filter({hasText:en?'Synchronized':'סונכרן'}).first().waitFor();
 assert.equal(events.size,0);
 console.log('PASS cancellation remains visibly unverified across reload until explicit retry',lang,width);
 const search=page.getByLabel(en?'Search by patient name':'חיפוש לפי שם מטופל',{exact:true});await search.fill('Completed');await page.getByText(/Completed Synthetic ·/).waitFor();assert.equal(await page.getByText(/Cancelled Synthetic ·/).count(),0);
 await search.fill('');await page.getByText(/Cancelled Synthetic ·/).waitFor();await page.getByText(/NoShow Synthetic ·/).waitFor();
 await page.getByLabel(en?'Consultation status':'סטטוס הייעוץ',{exact:true}).click();await page.getByRole('option',{name:en?'Cancelled':'בוטל',exact:true}).click();await page.getByText(/Cancelled Synthetic ·/).waitFor();assert.equal(await page.getByText(/Completed Synthetic ·/).count(),0);
 await page.screenshot({path:evidence+'/'+lang+'-'+width+'-history.png',fullPage:true});
 await page.getByRole('button',{name:en?'Active consultations':'ייעוצים פעילים',exact:true}).click();
 await page.locator('.appointment-card').filter({hasText:'Overdue Synthetic'}).getByRole('button',{name:en?'Mark appointment completed':'סימון המפגש כהסתיים',exact:true}).click();
 await page.locator('.appointment-card').filter({hasText:'Absent Synthetic'}).getByRole('button',{name:en?'Mark as no-show':'סימון אי הגעה',exact:true}).click();
 await page.getByRole('heading',{name:en?'Action required (0)':'דורשים טיפול (0)',exact:true}).waitFor();
 await page.reload();await page.getByRole('heading',{name:en?'Action required (0)':'דורשים טיפול (0)',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:evidence+'/'+lang+'-'+width+'.png',fullPage:true});
 // Losing permission during a retry must clear the already displayed card,
 // even when the subsequent read cannot reach the server.
 // A denied history read also invalidates the previously loaded active page.
 const deniedHistory=async r=>r.fulfill({status:403,json:{error:'Access revoked'}});
 await page.route('**/api/appointments?*view=history*',deniedHistory);
 const activeReload=page.waitForResponse(r=>r.url().includes('manage=1&view=active'));
 await page.getByRole('button',{name:en?'Consultation history':'היסטוריית ייעוצים',exact:true}).click();
 await activeReload;
 await page.unroute('**/api/appointments?*view=history*',deniedHistory);
 const upcoming=page.locator('.appointment-card').filter({hasText:'Upcoming Synthetic'});
 const retry=upcoming.getByRole('button',{name:en?'Retry Calendar sync':'סנכרן שוב ליומן',exact:true});
 await retry.waitFor();
 let writes=0,reads=0;
 await page.route('**/api/appointments*',r=>{
  const write=r.request().method()==='POST';
  if(write)writes++;else reads++;
  return r.fulfill({status:write?403:503,json:{error:write?'Access revoked':'Refresh unavailable'}});
 });
 await retry.click();
 await upcoming.waitFor({state:'detached',timeout:4000});
 await page.locator('.care-gate [role="alert"]').waitFor();
 assert.equal(await page.locator('.appointment-card').count(),0);
 assert.equal(writes,1);
 assert.equal(reads,1);
 console.log('PASS denied retry clears stale cards even if refresh fails',lang,width);
 assert.deepEqual(errors,[]);await page.close();console.log('PASS '+lang+' '+width+': approval failure, retry, verified Google receipt, single-event reschedule, cancellation, history, search, status, completion, no-show, reload, no overflow');
 }}finally{await browser.close();server.close();for(const close of cleanups)close();}
