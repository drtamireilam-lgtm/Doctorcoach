// Real management UI and SQLite store, synthetic local identities only. Not LAB.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {platform} from '../tests/platform-db.mjs';
import {userManagement} from '../standalone/user-management.ts';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const root=fileURLToPath(new URL('../',import.meta.url)),evidence=root+'/.sites-runtime/user-management-evidence';await mkdir(evidence,{recursive:true});
await build({entryPoints:[root+'/tests/fixtures/user-management-browser.tsx'],outfile:evidence+'/fixture.js',bundle:true,conditions:['style'],platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const identity=await readFile(root+'/standalone/migrations/0001_identity.sql','utf8'),migration=await readFile(root+'/standalone/migrations/0002_user_management.sql','utf8');
const guidanceMigration=await readFile(root+'/standalone/migrations/0003_trainee_guidance.sql','utf8');
let f,store,owner,writes=0;const cleanups=[];
function reset(){for(const close of cleanups.splice(0))close();f=platform({after:fn=>cleanups.push(fn)});f.sql.exec(identity);f.sql.exec(migration);f.sql.exec(guidanceMigration);for(const [id,name,role] of [['owner','Synthetic Owner','physician'],['coach-one','Synthetic Coach One','coach'],['coach-two','Synthetic Coach Two','coach'],['trainee','Synthetic New Trainee',null]]){f.sql.prepare("INSERT INTO dc_identity_principals VALUES(?,'active','synthetic',?,?)").run(id,id,Date.now());f.sql.prepare("INSERT INTO dc_identity_aliases VALUES('synthetic',?,?,0)").run(id,id);f.sql.prepare('INSERT INTO dc_identity_details VALUES(?,?,?,0)').run(id,id+'@example.test',name);if(role)f.sql.prepare("UPDATE dc_managed_users SET role=?,approval='approved' WHERE user_id=?").run(role,id);if(role==='coach')f.sql.prepare("INSERT INTO care_staff(email,name,role,active,updated_at) VALUES(?,?,'coach',1,'2026-01-01')").run(id+'@example.test',name);}f.sql.prepare("INSERT INTO dc_management_grants VALUES('owner','owner','owner',0)").run();owner={userId:'owner',email:'owner@example.test'};store=userManagement(f.db);writes=0;}
reset();
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://local');res.setHeader('Cache-Control','no-store');if(url.pathname==='/api/user-management'){res.setHeader('Content-Type','application/json');if(req.method==='POST'){let raw='';for await(const chunk of req)raw+=chunk;const {action,...p}=JSON.parse(raw);
 if(action==='search'||action==='history')return res.end(JSON.stringify(await store.read(owner,action,p)));
 writes++;return res.end(JSON.stringify(action==='secretary'?await store.grant(owner,p):await store.update(owner,p)));}if(url.searchParams.has('history'))return res.end(JSON.stringify(await store.history(owner,url.searchParams.get('history'),Number(url.searchParams.get('page')??0))));return res.end(JSON.stringify(await store.list(owner,Object.fromEntries(url.searchParams))));}if(['/fixture.js','/fixture.css'].includes(url.pathname)){res.setHeader('Content-Type',url.pathname.endsWith('.js')?'text/javascript':'text/css');return res.end(await readFile(evidence+url.pathname));}res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');}catch(e){res.statusCode=e.status??500;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:e.message}));}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true,executablePath:process.env.DC_MANAGEMENT_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});const checks=[];
try{for(const theme of ['light','dark'])for(const lang of ['he','en'])for(const width of [390,1440]){reset();const en=lang==='en',page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());await page.goto(origin+'/?lang='+lang+'&theme='+theme);const title=en?'Users & Trainees Management':'ניהול משתמשים ומתאמנים';await page.getByRole('heading',{name:title}).waitFor();const row=()=>page.locator('tbody tr').filter({hasText:'Synthetic New Trainee'});
 const queries=[],reads=[];
 page.on('request',req=>{
  const url=new URL(req.url());
  if(url.pathname!=='/api/user-management')return;
  queries.push(...url.searchParams.keys());
  if(req.method()==='POST'){
   const body=req.postDataJSON();
   if(['search','history'].includes(body.action))reads.push({query:url.search,body});
  }
 });
 const input=page.locator('.um-controls input[type=search]');
 const coach=page.locator('tbody tr').filter({hasText:'Synthetic Coach Two'});
 await coach.waitFor();
 await input.fill('trainee@example.test');
 await coach.waitFor({state:'detached'});
 await row().waitFor();
 assert.equal(await page.locator('tbody tr').count(),1);
 assert.ok(reads.some(r=>!r.query&&r.body.action==='search'&&r.body.search==='trainee@example.test'&&r.body.expectedViewerId==='owner'));
 await input.fill('');
 await coach.waitFor();
 assert.equal(writes,0);
 await row().getByRole('button',{name:en?'Edit Synthetic New Trainee':'עריכת Synthetic New Trainee',exact:true}).click();await page.getByRole('radio',{name:en?'Trainee':'מתאמן',exact:true}).check();await page.getByLabel(en?'User approval':'אישור משתמש',{exact:true}).selectOption('approved');await page.getByLabel(en?'Guidance mode':'אופן הליווי',{exact:true}).selectOption('coached');await page.getByLabel(en?'Responsible Coach':'מאמן אחראי',{exact:true}).selectOption('coach-one');await page.getByRole('button',{name:en?'Review changes':'סקירה ואישור',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:en?'Cancel':'ביטול',exact:true}).click();assert.equal(writes,0);assert.equal(f.sql.prepare("SELECT approval FROM dc_managed_users WHERE user_id='trainee'").get().approval,'pending');
 await page.getByRole('button',{name:en?'Review changes':'סקירה ואישור',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:en?'Confirm and save':'אישור ושמירה',exact:true}).click();await page.getByText(en?'Changes saved':'השינוי נשמר',{exact:true}).waitFor();assert.equal(writes,1);assert.equal(f.sql.prepare("SELECT coach_id FROM dc_managed_users WHERE user_id='trainee'").get().coach_id,'coach-one');await page.reload();await row().getByText('Synthetic Coach One',{exact:true}).waitFor();
 await row().getByRole('button',{name:en?'Edit Synthetic New Trainee':'עריכת Synthetic New Trainee',exact:true}).click();await page.getByLabel(en?'Responsible Coach':'מאמן אחראי',{exact:true}).selectOption('coach-two');await page.getByRole('button',{name:en?'Review changes':'סקירה ואישור',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:en?'Confirm and save':'אישור ושמירה',exact:true}).click();await page.getByText(en?'Changes saved':'השינוי נשמר',{exact:true}).waitFor();assert.equal(f.sql.prepare("SELECT active FROM care_connections WHERE client_id='trainee' AND staff_email='coach-one@example.test'").get().active,0);
 // Exercise all guidance modes through the real component/store without issuing entitlement.
 const edit=()=>row().getByRole('button',{name:en?'Edit Synthetic New Trainee':'עריכת Synthetic New Trainee',exact:true}).click();
 const review=()=>page.getByRole('button',{name:en?'Review changes':'סקירה ואישור',exact:true}).click();
 const save=async()=>{await review();await page.getByRole('dialog').getByRole('button',{name:en?'Confirm and save':'אישור ושמירה',exact:true}).click();await page.getByText(en?'Changes saved':'השינוי נשמר',{exact:true}).waitFor();};
 await edit();await page.getByLabel(en?'Guidance mode':'אופן הליווי',{exact:true}).selectOption('independent');assert.equal(await page.getByLabel(en?'Responsible Coach':'מאמן אחראי',{exact:true}).count(),0);await review();const beforeCancel=writes;await page.getByRole('dialog').getByRole('button',{name:en?'Cancel':'ביטול',exact:true}).click();assert.equal(writes,beforeCancel);await save();await page.reload();await row().getByText(en?'Independent':'עצמאי',{exact:true}).waitFor();assert.equal(f.sql.prepare("SELECT self_until FROM training_access WHERE user_id='trainee'").get().self_until,null);
 await edit();await page.screenshot({path:evidence+'/'+theme+'-'+lang+'-'+width+'-independent.png',fullPage:true});await page.getByLabel(en?'Guidance mode':'אופן הליווי',{exact:true}).selectOption('awaiting_assignment');await save();assert.equal(f.sql.prepare("SELECT mode FROM training_access WHERE user_id='trainee'").get().mode,'self');await page.reload();await row().getByText(en?'Awaiting Assignment':'ממתין לשיוך',{exact:true}).waitFor();
 f.sql.prepare("UPDATE training_access SET self_until='2099-01-01T00:00:00.000Z' WHERE user_id='trainee'").run();await page.reload();await edit();await page.getByLabel(en?'Guidance mode':'אופן הליווי',{exact:true}).selectOption('independent');await save();assert.equal(f.sql.prepare("SELECT self_until FROM training_access WHERE user_id='trainee'").get().self_until,'2099-01-01T00:00:00.000Z');
 await row().getByRole('button',{name:en?'History':'היסטוריה',exact:true}).click();await page.getByRole('heading',{name:/Administrative history|היסטוריה אדמיניסטרטיבית/}).waitFor();assert.equal(await page.locator('.user-management').getAttribute('dir'),en?'ltr':'rtl');await page.screenshot({path:evidence+'/'+theme+'-'+lang+'-'+width+'.png',fullPage:true});if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))console.log(await page.evaluate(()=>Array.from(document.querySelectorAll('body *')).filter(x=>x.getBoundingClientRect().right>innerWidth||x.getBoundingClientRect().left<0).slice(0,20).map(x=>({tag:x.tagName,cls:x.className,width:x.getBoundingClientRect().width,text:x.textContent.slice(0,60)}))));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await row().getByRole('button',{name:en?'Edit Synthetic New Trainee':'עריכת Synthetic New Trainee',exact:true}).click();f.sql.prepare("UPDATE dc_managed_users SET version=version+1 WHERE user_id='trainee'").run();await page.getByRole('button',{name:en?'Review changes':'סקירה ואישור',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:en?'Confirm and save':'אישור ושמירה',exact:true}).click();await page.getByRole('alert').filter({hasText:/Record changed/}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);f.sql.prepare("UPDATE dc_managed_users SET status='inactive' WHERE user_id='owner'").run();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 const cleared=async()=>{
  await page.getByRole('alert').filter({hasText:en?'Management permission required':'נדרשת הרשאת ניהול'}).waitFor();
  assert.equal(await page.locator('.um-table,.um-editor,.um-dialog,.um-audit-values,.user-management input').count(),0);
  assert.ok(!(await page.locator('.user-management').textContent()).includes('Synthetic'));
 };
 await cleared();
 // Restore only the disposable fixture, then change the session while a
 // different manager's details are still on screen. No focus refresh.
 f.sql.prepare("UPDATE dc_managed_users SET status='active' WHERE user_id='owner'").run();
 f.sql.prepare("INSERT INTO dc_management_grants VALUES('coach-one','secretary','owner',0)").run();
 const originalOwner=owner;
 const anotherManager={userId:'coach-one',email:'coach-one@example.test'};
 const openHistory=()=>row().getByRole('button',{name:en?'History':'היסטוריה',exact:true}).click();
 await page.reload();
 await openHistory();
 await page.getByRole('heading',{name:/Administrative history|היסטוריה אדמיניסטרטיבית/}).waitFor();
 await edit();
 const priorVersion=f.sql.prepare("SELECT version FROM dc_managed_users WHERE user_id='trainee'").get().version;
 if(width===390){
  await review();
  owner=anotherManager;
  await page.getByRole('dialog').getByRole('button',{name:en?'Confirm and save':'אישור ושמירה',exact:true}).click();
 }else{
  owner=anotherManager;
  await openHistory();
 }
 await cleared();
 assert.equal(f.sql.prepare("SELECT version FROM dc_managed_users WHERE user_id='trainee'").get().version,priorVersion);
 owner=originalOwner;
 await page.reload();
 await edit();
 f.sql.prepare("UPDATE dc_managed_users SET status='inactive' WHERE user_id='owner'").run();
 await openHistory();
 await cleared();
 console.log('PASS management clears denied history and changed viewer on',width===390?'save':'history',theme,lang,width);
 assert.ok(reads.some(r=>!r.query&&r.body.action==='history'&&r.body.userId==='trainee'&&r.body.expectedViewerId==='owner'));
 assert.ok(queries.every(key=>key==='filter'||key==='page'));
 console.log('PASS management private search and history',theme,lang,width);
 assert.deepEqual(errors,[]);checks.push({theme,lang,width,passed:true});console.log('PASS '+theme+' '+lang+' '+width+': pending, cancel without mutation, role approval, coach assignment/transfer, all guidance modes, no entitlement grant, preserved entitlement, refresh, audit, stale conflict, direction, no overflow');await page.close();}
await writeFile(evidence+'/result.json',JSON.stringify({scope:'Synthetic local UI with real SQLite management store; auth gateway separately tested; not LAB',checks},null,2));}finally{await browser.close();server.close();for(const close of cleanups)close();}
