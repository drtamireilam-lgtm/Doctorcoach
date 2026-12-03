// Actual built Worker; exclusively synthetic identity, disposable D1/R2 and intercepted local responses.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,devices} from '@playwright/test';
import {pilotRuntime} from '../standalone/scripts/fixtures/pilot-runtime.mjs';
import {todayIsrael} from '../lib/wellness.ts';
import {currentWeek} from '../lib/care.ts';
let r,browser;
try{
 r=await pilotRuntime({syntheticDietitian:true});const actor=r.actor('a');await actor.login();
 await actor.json('/api/wellness',{id:randomUUID(),kind:'assessment',day:todayIsrael(),version:0,data:{goal:'SYNTHETIC nutrition context',medications:'SYNTHETIC medications',labContext:'SYNTHETIC lab context',shareTeam:false}});
 await actor.json('/api/wellness',{id:randomUUID(),kind:'weekly',day:currentWeek(),version:0,data:{success:'SYNTHETIC weekly report',appetite:'reduced',tolerance:'some-issues',access:'difficult'}});
 await actor.json('/api/wellness',{id:randomUUID(),kind:'daily',day:todayIsrael(),version:0,data:{mealDescription:'SYNTHETIC journal-only entry',toleranceNotes:'SYNTHETIC tolerance note'}});
 // This is a disposable synthetic fixture, not a real credential or staff grant.
 const diet=r.actor('coachB'),at=new Date().toISOString();
 await r.db.prepare("UPDATE care_staff SET role='dietitian' WHERE email=?").bind(diet.email).run();
 await r.db.prepare("UPDATE dc_managed_users SET role='dietitian' WHERE user_id=?").bind(diet.id).run();
 await diet.login();
 assert.deepEqual(await diet.json('/api/nutrition-worklist'),{state:'verification-required',clients:[],limited:false});
 await r.db.prepare("INSERT INTO nutrition_credentials(email,qualification,reference,issuer,active,verified_by,verified_at,version) VALUES(?,'clinical_dietitian','SYNTHETIC-LICENSE','Synthetic issuer',1,?,?,1)").bind(diet.email,r.identities.owner.email,at).run();
 await r.db.prepare("INSERT INTO care_connections(id,client_id,staff_email,medical_access,nutrition_access,active,created_at,scope) VALUES(?,?,?,0,1,1,?,'care')").bind(randomUUID(),actor.id,diet.email,at).run();
 const worklist=await diet.json('/api/nutrition-worklist');assert.equal(worklist.clients.length,1);assert.equal(worklist.clients[0].pendingReviews,1);assert.ok(!JSON.stringify(worklist).includes('journal-only entry'));
 const owner=r.actor('owner');await owner.login();const referralUrl='/api/coordinated-referrals?client='+actor.id;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});
 for(const lang of ['he','en']){
  const referralId=randomUUID(),referralSummary='SYNTHETIC referral '+lang;
  const planUrl='/api/joint-care-plan?client='+actor.id,goalId=randomUUID(),goalTitle='SYNTHETIC joint goal '+lang,taskId=randomUUID(),taskTitle='SYNTHETIC joint task '+lang;
  await owner.json(planUrl,{action:'create',id:goalId,kind:'goal',assignee:'patient',title:goalTitle,detail:'SYNTHETIC discussion item',confirmed:true});
  await owner.json(planUrl,{action:'create',id:taskId,kind:'task',assignee:'dietitian',title:taskTitle,detail:'SYNTHETIC follow-up item',confirmed:true});
  assert.ok(!(await diet.json(planUrl)).items.some(x=>x.id===goalId||x.id===taskId));
  await owner.json(referralUrl,{action:'create',id:referralId,category:'follow-up',summary:referralSummary,question:'SYNTHETIC coordination question',confirmed:true});
  assert.ok(!(await diet.json(referralUrl)).referrals.some(x=>x.id===referralId));
  const {defaultBrowserType,...device}=devices['Pixel 7'],context=await browser.newContext({...device,serviceWorkers:'block'}),page=await context.newPage(),errors=[],external=[];
  await context.route('**/*',async route=>{const q=route.request(),u=new URL(q.url());if(u.origin!==r.origin){external.push(u.origin);return route.abort()}
   const response=await r.fetch(new Request(q.url(),{method:q.method(),headers:await q.allHeaders(),...(['GET','HEAD'].includes(q.method())?{}:{body:q.postDataBuffer()})})),body=Buffer.from(await response.arrayBuffer()),headers=Object.fromEntries([...response.headers].filter(([k])=>!['set-cookie','content-length','content-encoding','transfer-encoding'].includes(k)));
   if(response.headers.getSetCookie().length)headers['set-cookie']=response.headers.getSetCookie().join('\n');
   await route.fulfill({status:response.status,headers,body});
  });
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(r.origin+'/?lang='+lang+'#home');await page.locator('.dc-home-support-list [data-nav-target="nutrition"]').waitFor();
  await page.locator('.dc-home-support-list [data-nav-target="nutrition"]').click();await page.waitForURL(u=>u.hash==='#nutrition');await page.locator('.nutrition-scope').getByText(lang==='he'?'ליאור זליקסון · דיאטן קליני מוסמך':'Lior Zelikson · Clinical dietitian',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-nutrition-pathway]').count(),0,'anonymous visitor must not see personal pathway');
  const cookie=actor.cookies.split('; ').find(v=>v.startsWith('__Host-dc_session='));assert.ok(cookie);
  await context.addCookies([{name:'__Host-dc_session',value:cookie.slice('__Host-dc_session='.length),url:r.origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
  await page.reload();await page.locator('[data-nutrition-pathway]').waitFor();
  const referrals=page.locator('[data-coordinated-referrals]'),patientCard=referrals.locator('article').filter({hasText:referralSummary});
  await patientCard.getByRole('button',{name:lang==='he'?'אישור שיתוף':'Approve sharing',exact:true}).click();
  const confirm=referrals.getByRole('group',{name:lang==='he'?'אישור הפעולה':'Confirm action'});await confirm.locator('input[type=checkbox]').check();await confirm.getByRole('button',{name:lang==='he'?'אישור':'Confirm',exact:true}).click();
  await patientCard.getByRole('button',{name:lang==='he'?'ביטול השיתוף':'Withdraw sharing',exact:true}).waitFor();
  assert.ok((await diet.json(referralUrl)).referrals.some(x=>x.id===referralId&&x.state==='shared'));
  const joint=page.locator('[data-joint-care-plan]'),goal=joint.locator('article').filter({hasText:goalTitle}),task=joint.locator('article').filter({hasText:taskTitle});
  const planConfirm=joint.getByRole('group',{name:lang==='he'?'אישור פעולה בתוכנית':'Confirm plan action'});
  for(const card of [goal,task]){
   await card.getByRole('button',{name:lang==='he'?'אישור שיתוף':'Approve sharing',exact:true}).click();
   await planConfirm.locator('input[type=checkbox]').check();await planConfirm.getByRole('button',{name:lang==='he'?'אישור':'Confirm',exact:true}).click();
   await card.getByRole('button',{name:lang==='he'?'ביטול שיתוף':'Withdraw sharing',exact:true}).waitFor();
  }
  await goal.getByRole('button',{name:lang==='he'?'מבקש/ת בדיקה':'Review requested',exact:true}).click();
  await planConfirm.locator('input[type=checkbox]').check();await planConfirm.getByRole('button',{name:lang==='he'?'אישור':'Confirm',exact:true}).click();
  await goal.getByRole('button',{name:lang==='he'?'מבקש/ת בדיקה':'Review requested',exact:true}).waitFor({state:'hidden'});
  assert.ok((await diet.json(planUrl)).items.some(x=>x.id===goalId&&x.progress==='needs-review'));
  const pathway=page.locator('[data-nutrition-pathway]');await pathway.getByRole('button',{name:new RegExp(lang==='he'?'הערכה ראשונית':'Initial assessment')}).click();console.log('assessment tab',lang,await page.locator('[role=tab][aria-selected=true]').allTextContents());
  await page.waitForFunction(()=>['SYNTHETIC medications','SYNTHETIC lab context'].every(value=>Array.from(document.querySelectorAll('textarea')).some(t=>t.value===value&&t.getBoundingClientRect().height>0)));
  await pathway.getByRole('button',{name:new RegExp(lang==='he'?'מעקב שבועי':'Weekly check-in')}).click();
  await page.locator('fieldset').getByText(lang==='he'?'תיאבון השבוע (רשות)':'Appetite this week (optional)',{exact:true}).waitFor();
  await page.getByRole('tab',{name:lang==='he'?'יומן ומדידות':'Journal & measurements',exact:true}).click();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(t=>t.value==='SYNTHETIC journal-only entry'&&t.getBoundingClientRect().height>0));
  await page.goto('about:blank');await context.clearCookies();
  const dietCookie=diet.cookies.split('; ').find(v=>v.startsWith('__Host-dc_session='));assert.ok(dietCookie);
  await context.addCookies([{name:'__Host-dc_session',value:dietCookie.slice('__Host-dc_session='.length),url:r.origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
  await page.goto(r.origin+'/?lang='+lang+'#dashboard');await page.locator('[data-dietitian-worklist]').waitFor();
  const work=page.locator('[data-dietitian-worklist]'),link=work.getByRole('link',{name:lang==='he'?'פתיחת תיק התזונה':'Open nutrition file',exact:true});await link.waitFor();
  assert.ok((await link.getAttribute('href')).startsWith('#team?client='));
  await link.click();await page.waitForURL(u=>u.hash.includes('tab=nutrition'));await page.locator('[data-nutrition-pathway]').waitFor();
  const staffReferrals=page.locator('[data-coordinated-referrals]'),staffCard=staffReferrals.locator('article').filter({hasText:referralSummary});
  await staffCard.getByRole('button',{name:lang==='he'?'סימון ההפניה כטופלה':'Mark referral completed',exact:true}).click();
  const staffConfirm=staffReferrals.getByRole('group',{name:lang==='he'?'אישור הפעולה':'Confirm action'});await staffConfirm.locator('input[type=checkbox]').check();await staffConfirm.getByRole('button',{name:lang==='he'?'אישור':'Confirm',exact:true}).click();
  await staffCard.getByText(lang==='he'?'טופלה':'Completed',{exact:false}).waitFor();
  const completed=(await actor.json('/api/coordinated-referrals')).referrals.find(x=>x.id===referralId);assert.equal(completed.state,'completed');
  await actor.json('/api/coordinated-referrals',{action:'revoke',id:referralId,version:completed.version,confirmed:true});assert.ok(!(await diet.json(referralUrl)).referrals.some(x=>x.id===referralId));
  const staffPlan=page.locator('[data-joint-care-plan]'),staffTask=staffPlan.locator('article').filter({hasText:taskTitle});
  await staffTask.getByRole('button',{name:lang==='he'?'הושלם':'Completed',exact:true}).click();
  const staffPlanConfirm=staffPlan.getByRole('group',{name:lang==='he'?'אישור פעולה בתוכנית':'Confirm plan action'});await staffPlanConfirm.locator('input[type=checkbox]').check();await staffPlanConfirm.getByRole('button',{name:lang==='he'?'אישור':'Confirm',exact:true}).click();
  await staffTask.getByRole('button',{name:lang==='he'?'הושלם':'Completed',exact:true}).waitFor({state:'hidden'});
  const planItems=(await actor.json('/api/joint-care-plan')).items;
  assert.equal(planItems.find(x=>x.id===taskId).progress,'done');
  for(const x of planItems.filter(x=>x.id===goalId||x.id===taskId))await actor.json('/api/joint-care-plan',{action:'revoke',id:x.id,version:x.version,confirmed:true});
  assert.ok(!(await diet.json(planUrl)).items.some(x=>x.id===goalId||x.id===taskId));
  await page.locator('fieldset').getByText(lang==='he'?'נושאים שהדיאטן מבקש לבדוק במעקב הבא (רשות)':'Topics for the dietitian to revisit at follow-up (optional)',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();console.log('PASS',lang,'public nutrition navigation, assigned synthetic user pathway, assessment, weekly and diary tabs; dietitian worklist and scoped patient file; joint goal and task consent, progress and withdrawal');
 }
}finally{await browser?.close();await r?.close();}
