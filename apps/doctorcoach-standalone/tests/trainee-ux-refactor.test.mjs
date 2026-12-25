import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import * as authLanguage from '../lib/auth-language.ts';
import * as navigation from '../lib/mobile-navigation.ts';
import * as directory from '../lib/navigation-directory.ts';
import * as homeSummary from '../lib/home-summary.ts';
function component(file,language='he',overrides={},globals={}){
 const exports={},icons=new Proxy({},{get:(_,key)=>String(key)});
 const modules={'react/jsx-runtime':jsx,'react':{lazy:load=>({load}),Suspense:'Suspense',useState:v=>[typeof v==='function'?v():v,()=>{}],useRef:v=>({current:v}),useEffect:()=>{}},'lucide-react':icons,'../hooks/use-care':{useCareResource:()=>({data:null})},...overrides,'../lib/auth-language':authLanguage,'../lib/mobile-navigation':navigation,'../lib/navigation-directory':directory,'../lib/home-summary':homeSummary,'./team-profiles':{TeamPortrait:'TeamPortrait'},'./language-provider':{Localize:'Localize',useLanguage:()=>({language})},'../components/language-provider':{Localize:'Localize',useLanguage:()=>({language})}};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../components/'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:k=>modules[k]??{},...globals});
 return exports;
}
function nodes(node,predicate){if(!node||typeof node!=='object')return [];return [...(predicate(node)?[node]:[]),...[node.props?.children].flat(Infinity).flatMap(c=>nodes(c,predicate))];}
test('Tools starts with six clear topic choices, includes staff only if authorized',()=>{
 for(const language of ['he','en']){
  const tree=component('site-areas.tsx',language).MoreArea({go:()=>{},signedIn:true});
  const cats=nodes(tree,n=>n.type==='button'&&n.props['data-category']).map(n=>n.props['data-category']);
  assert.deepEqual(cats,['training','progress','learning','personal','team','account']);
  const staff=component('site-areas.tsx',language).MoreArea({go:()=>{},staffLinks:[{id:'team',label:'Team'}]});
  assert.ok(nodes(staff,n=>n.type==='button'&&n.props['data-category']==='staff').length);
 }
});
test('premium home retains named medical consultation and uses the existing destination',()=>{
 for(const language of ['he','en']){
  const visited=[],premium=component('premium-home.tsx',language);
  const {HomeIntroduction}=component('site-areas.tsx',language,{'./premium-home':premium});
  for(const returning of [true,false]){
   const wrapper=HomeIntroduction({go:s=>visited.push(s),completed:true,returning});
   const tree=wrapper.type(wrapper.props);
   const label=language==='he'?'ייעוץ רפואי עם ד״ר תמיר עילם':'Medical consultation with Dr. Tamir Eilam';
   assert.ok(nodes(tree,n=>n.type==='strong'&&n.props.children===label).length);
   const button=nodes(tree,n=>n.type==='button'&&n.props['aria-label']===(language==='he'?'ייעוץ רפואי עם ד״ר תמיר עילם — מידע וקביעת ייעוץ':'Medical consultation with Dr. Tamir Eilam — details and booking'))[0];
   assert.ok(button);button.props.onClick();assert.equal(visited.at(-1),'consult');
  }
 }
});
test('public home medical consultation identifies the physician in both languages',()=>{
 for(const language of ['he','en']){
  const visited=[],tree=component('site-areas.tsx',language).SiteIntroduction({go:s=>visited.push(s),completed:false});
  const label=language==='he'?'ייעוץ רפואי עם ד״ר תמיר עילם':'Medical consultation with Dr. Tamir Eilam';
  const button=nodes(tree,n=>n.type==='button'&&n.props.children===label)[0];assert.ok(button);
  button.props.onClick();assert.deepEqual(visited,['consult']);
 }
});
test('settings separate technical/account controls from the personal file',()=>{
 for(const language of ['he','en']){
  const tree=component('account-settings-hub.tsx',language).AccountSettingsHub({go:()=>{},onTour:()=>{}});
  const text=JSON.stringify(tree);
  assert.ok(!text.includes('Profile & questionnaires'));assert.ok(!text.includes('פרופיל ושאלונים'));
  assert.ok(!text.includes('Manage my documents'));assert.ok(!text.includes('ניהול המסמכים שלי'));
  const signout=nodes(tree,n=>n.type==='a'&&n.props.href?.includes('signout'));assert.equal(signout.length,1);
  assert.equal(new URL(signout[0].props.href,'https://app.test').searchParams.get('lang'),language);
 }
});
test('progress has its own tab; account and staff pages select no unrelated main tab',()=>{
 for(const section of ['history','nutrition','recovery'])assert.equal(navigation.mobileTabFor(section),'history',section);
 for(const section of ['settings','privacy','membership','admin','team','dashboard'])assert.equal(navigation.mobileTabFor(section),undefined,section);
 for(const section of ['library','learn','videos'])assert.equal(navigation.mobileTabFor(section),'library',section);
 for(const section of ['contact','feedback'])assert.equal(navigation.mobileTabFor(section),'menu',section);
 assert.ok(!navigation.areaLinks.care.some(x=>x.id==='settings'));
 assert.deepEqual(navigation.traineePrimaryNav.map(x=>x.id),['home','plan','history','library','more']);
});

test('phone navigation keeps five controls without marking More on account pages',()=>{
 const visited=[],tree=component('site-areas.tsx').AreaMobileNav({section:'settings',go:s=>visited.push(s),openMenu:()=>{}});
 const buttons=nodes(tree,n=>n.type==='button');assert.equal(buttons.length,5);
 for(const b of buttons)b.props.onClick();
 assert.deepEqual(visited,['home','plan','history','library','more']);
 assert.equal(buttons[4].props['aria-current'],undefined);
});

test('persistent account shortcut opens settings and owns account-page selection in both languages',()=>{
 for(const language of ['he','en'])for(const section of ['home','settings','membership','privacy']){
  const visited=[],tree=component('site-areas.tsx',language).AccountShortcut({section,go:s=>visited.push(s)});
  const button=nodes(tree,n=>n.type==='button')[0];
  assert.ok(button.props['aria-label']);
  assert.equal(button.props['aria-current'],section==='home'?undefined:'page');
  button.props.onClick();assert.deepEqual(visited,['settings']);
 }
});

test('nested account pages return to settings instead of More',()=>{
 for(const section of ['membership','privacy']){
  const visited=[],tree=component('site-areas.tsx').AreaNavigation({section,go:s=>visited.push(s)});
  nodes(tree,n=>n.type==='button')[0].props.onClick();
  assert.deepEqual(visited,['settings']);
 }
});


test('rendered personal file exposes progress, rehabilitation and nutrition',()=>{
 const hooks={useCareResource:()=>({data:{profile:{name:'Synthetic trainee'}},loading:false}),useCareAction:()=>({})};
 const tree=component('care-workspace.tsx','he',{'../hooks/use-care':hooks}).CareWorkspace({onPlanChanged:()=>{},onEditProfile:()=>{}});
 const hub=nodes(tree,n=>n.type==='nav'&&n.props['aria-label']==='נושאים בתיק האישי')[0];
 assert.ok(hub);
 const labels=nodes(hub,n=>n.type==='strong').map(n=>n.props.children);
 for(const label of ['התקדמות','שיקום וכאב','תזונה ומדידות','פרטים ושאלונים','מסמכים ותיק רפואי'])assert.ok(labels.includes(label),label);
 assert.ok(!labels.includes('הגדרות'));
});

test('premium dashboard forwards real set progress, keeps existing routes and hides progress during a medical block',()=>{
 for(const language of ['he','en']){
  const visited=[],premium=component('premium-home.tsx',language);
  const {HomeIntroduction}=component('site-areas.tsx',language,{'./premium-home':premium});
  const wrapper=HomeIntroduction({go:s=>visited.push(s),completed:true,returning:true,activeWorkout:true,programTitle:'Assigned strength session',workoutProgress:{completed:2,planned:6}});
  const tree=wrapper.type(wrapper.props),progress=nodes(tree,n=>n.type==='progress')[0];
  assert.equal(progress.props.value,2);assert.equal(progress.props.max,6);
  const tiles=nodes(tree,n=>n.props?.['data-home-destination']);
  assert.deepEqual(tiles.map(n=>n.props['data-home-destination']),['plan','history','consult','learn','library']);
  for(const tile of tiles.filter(n=>n.type==='button'))tile.props.onClick();
  assert.deepEqual(visited,['history','consult','learn','library']);
  const blocked=premium.PremiumHome({...wrapper.props,trainingBlocked:true});
  assert.equal(nodes(blocked,n=>n.type==='progress').length,0);
 }
});

test('dashboard activity errors offer retry without displaying a cached connected device',()=>{
 let retries=0;
 const hooks={useCareResource:url=>url==='/api/activity'?{data:{connection:{platform:'healthkit',status:'connected'}},error:'offline',reload:()=>{retries++;}}:{data:null}};
 const tree=component('premium-home.tsx','en',{'../hooks/use-care':hooks}).PremiumHome({go:()=>{},completed:true,returning:true,weeklyWorkouts:0,activeWorkout:false,trainingBlocked:false});
 const alert=nodes(tree,n=>n.props?.role==='alert')[0];assert.ok(alert);
 nodes(alert,n=>n.type==='button')[0].props.onClick();assert.equal(retries,1);
 assert.ok(nodes(tree,n=>n.type==='p'&&n.props.children==='Connection status unavailable').length);
});

test('home story gives the medical visual only the actual Tamir team photo; default has no fabricated portrait',()=>{
 for(const language of ['he','en']){
  const photo={memberId:'tamir',url:'/api/team-photos/tamir?v=3',version:3};
  const premium=component('premium-home.tsx',language,{'../hooks/use-care':{useCareResource:url=>({data:url==='/api/team-photos'?{photos:[{memberId:'nadav',url:'/api/team-photos/nadav?v=5'},photo]}:null})}});
  const tree=premium.PremiumHome({go:()=>{},completed:true,returning:true,weeklyWorkouts:1,activeWorkout:false,trainingBlocked:false});
  const portrait=nodes(tree,n=>n.type==='TeamPortrait')[0];assert.equal(portrait.props.photo,photo);assert.ok(portrait.props.fallback);
 }
});
test('home story retains three primary choices when an embedded onboarding step replaces the workout action',()=>{
 const premium=component('premium-home.tsx');
 const tree=premium.PremiumHome({go:()=>{},completed:false,returning:true,weeklyWorkouts:null,activeWorkout:false,trainingBlocked:false,nextStepContent:{type:'embedded-step',props:{}}});
 const tiles=nodes(tree,n=>n.props?.['data-home-destination']);
 assert.deepEqual(tiles.slice(0,3).map(n=>n.props['data-home-destination']),['plan','history','consult']);
 assert.ok(nodes(tree,n=>n.type==='embedded-step').length);
 assert.equal(nodes(tiles[0],n=>n.type==='button').length,0);
});

test('home section index respects personalization and jumps without changing the route in both languages',()=>{
 for(const language of ['he','en'])for(const reduced of [true,false]){
  const focused=[],scrolled=[],visited=[];
  const document={getElementById:id=>({focus:opts=>focused.push([id,opts.preventScroll]),scrollIntoView:opts=>scrolled.push([id,opts.block,opts.behavior])})};
  const {PremiumHome}=component('premium-home.tsx',language,{},{
   document,window:{matchMedia:()=>({matches:reduced})}
  });
  const tree=PremiumHome({go:id=>visited.push(id),completed:true,returning:true,weeklyWorkouts:0,activeWorkout:true,trainingBlocked:false,arrangement:{primary:['training','progress','consult'],secondary:['support','learning','metrics']}});
  const buttons=nodes(tree,n=>n.type==='button'&&n.props['data-home-jump']);
  assert.deepEqual(buttons.map(n=>n.props['data-home-jump']),['support','learning','metrics']);
  for(const b of buttons){
   const id=b.props['data-home-jump'];
   assert.equal(b.props['data-nav-target'],undefined);
   assert.ok(b.props['aria-label']);
   const section=nodes(tree,n=>n.props?.id===b.props['aria-controls'])[0];assert.ok(section);
   assert.equal(nodes(section,n=>n.props?.id==='dc-home-'+id)[0].props.tabIndex,-1);
   b.props.onClick();
  }
  assert.deepEqual(focused,[['dc-home-support',true],['dc-home-learning',true],['dc-home-metrics',true]]);
  assert.deepEqual(scrolled,['support','learning','metrics'].map(id=>['dc-home-'+id,'start',reduced?'instant':'smooth']));
  assert.deepEqual(visited,[]);
  assert.equal(nodes(tree,n=>n.props?.['data-home-primary-first'])[0].props['data-home-primary-first'],'training');
 }
});

test('signed-in home shows a step total and goal in either language, hidden for signed-out visitors',()=>{
 for(const language of ['he','en']){
  const hooks={useCareResource:url=>url==='/api/activity'?{data:{accountScope:'self',summary:{today:3456},goal:{dailyTarget:9000}}}:{data:null}};
  const {PremiumHome}=component('premium-home.tsx',language,{'../hooks/use-care':hooks});
  const render=returning=>PremiumHome({go:()=>{},returning,completed:true,weeklyWorkouts:0});
  const find=tree=>nodes(tree,n=>n.props?.['aria-controls']==='dc-today-steps');
  assert.equal(find(render(false)).length,0);
  const [button]=find(render(true));assert.equal(button.props['aria-expanded'],false);
  assert.equal(nodes(button,n=>n.type==='bdi')[0].props.children.join(''),'3,456 / 9,000');
 }
});
