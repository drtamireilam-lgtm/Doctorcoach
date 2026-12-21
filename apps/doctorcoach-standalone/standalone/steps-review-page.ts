// Optional isolated LAB review screens, not part of the application/PWA.
// A page is not proof of identity, live attendance, native consent or health
// permission. The separately administered role service verifies each POST.
type Role='participant'|'operator';
type Language='en'|'he';
const copy={
 en:{title:'Automatic steps — supervised LAB review',participant:'Participant',operator:'Independent operator',
  warning:'Use a clean browser profile signed in to your own LAB account. Do not share session cookies or screenshots. This review does not enable synchronization or grant health access.',
  platform:'Native platform',confirmParticipant:'I am the participant and want to start a supervised review of my own connected device.',
  confirmOperator:'I am the independent operator. I personally compared the full fingerprint against the live native display and verified the participant is present.',
  open:'Create one-time invitation',cancel:'Cancel invitation',approve:'Approve observed device',code:'Invitation code',
  handoff:'Handoff from live native display',fingerprint:'Full fingerprint independently read from the live display',
  ready:'No review requested.',checking:'Checking browser isolation…',blocked:'Use a clean browser profile without a service worker, then reload. Further requests are blocked; any earlier operation may be unconfirmed.',
  submitting:'Waiting for the LAB review service…',invited:'Invitation created. Share the code only with the independent operator; it expires shortly.',
  expired:'Invitation expired locally. This does not confirm remote cancellation or device status.',
  cancelled:'Invitation cancellation confirmed. This does not revoke a completed device approval or active grant.',
  approved:'Device review approved. This is not activation or permission to read or upload steps. Continue with explicit native consent.',
  uncertain:'Request not confirmed. Do not assume approval or cancellation. Check the native/account state before starting a new review.',
  invalid:'Check the platform, invitation, native handoff, full fingerprint and explicit confirmation.',
  leave:'Leaving or reloading clears this screen; it does not cancel an invitation or revoke a grant. A pending invitation expires automatically.',
  seconds:'Seconds remaining'},
 he:{title:'צעדים אוטומטיים — אימות מפוקח ב-LAB',participant:'מתאמן',operator:'גורם מאמת עצמאי',
  warning:'יש להשתמש בפרופיל דפדפן נקי המחובר לחשבון ה-LAB האישי שלך. אין לשתף עוגיות התחברות או צילומי מסך. האימות אינו מפעיל סנכרון ואינו מעניק גישה לנתוני בריאות.',
  platform:'פלטפורמת המכשיר',confirmParticipant:'אני המתאמן ומבקש להתחיל אימות מפוקח של המכשיר המחובר לחשבון שלי.',
  confirmOperator:'אני הגורם המאמת העצמאי. השוויתי בעצמי את טביעת המפתח המלאה מול תצוגת המכשיר בזמן אמת ואימתתי את נוכחות המתאמן.',
  open:'יצירת הזמנה חד-פעמית',cancel:'ביטול הזמנה',approve:'אישור המכשיר שנבדק',code:'קוד הזמנה',
  handoff:'פרטי העברה מתצוגת המכשיר בזמן אמת',fingerprint:'טביעת מפתח מלאה שנקראה באופן עצמאי מתצוגת המכשיר',
  ready:'טרם התבקש אימות.',checking:'בודק את סביבת הדפדפן…',blocked:'יש להשתמש בפרופיל דפדפן נקי ללא Service Worker ולטעון מחדש. בקשות נוספות נחסמו; ייתכן שפעולה קודמת לא אושרה.',
  submitting:'ממתין לשירות האימות של LAB…',invited:'ההזמנה נוצרה. יש לשתף את הקוד רק עם הגורם המאמת העצמאי; תוקפו קצר.',
  expired:'תוקף ההזמנה הסתיים במסך זה. אין בכך אישור לביטול מרחוק או למצב המכשיר.',
  cancelled:'ביטול ההזמנה אושר. פעולה זו אינה מבטלת אישור מכשיר שהושלם או הרשאה פעילה.',
  approved:'אימות המכשיר אושר. אין זו הפעלה או הרשאה לקריאה או העלאת צעדים. יש להמשיך להסכמה מפורשת במכשיר.',
  uncertain:'הבקשה לא אושרה בוודאות. אין להניח שאישור או ביטול בוצעו. יש לבדוק את מצב החשבון והמכשיר לפני אימות חדש.',
  invalid:'יש לבדוק את הפלטפורמה, קוד ההזמנה, פרטי ההעברה, טביעת המפתח המלאה והאישור המפורש.',
  leave:'יציאה או רענון מנקים את המסך בלבד, ואינם מבטלים הזמנה או הרשאה. הזמנה ממתינה פגה אוטומטית.',
  seconds:'שניות שנותרו'}
} as const;
const script=String.raw`
(()=>{
 const config=JSON.parse(document.getElementById('configuration').textContent);
 const t=config.copy,participant=config.role==='participant',root='/api/steps-review/'+config.role;
 const el=id=>document.getElementById(id),form=el('review'),platform=el('platform'),confirm=el('confirm'),submit=el('submit'),status=el('status');
 const invite=el('invitation'),cancel=el('cancel'),code=el('code'),handoff=el('handoff'),fingerprint=el('fingerprint'),remaining=el('remaining');
 let safe=false,pending=false,active=true,confirmedByUser=false,current=null,controller=null,epoch=0,timer=null,monotonicExpiry=0;
 const codeOK=v=>typeof v==='string'&&/^dcstepreview_[a-f0-9]{64}$/.test(v);
 const hex=v=>/^[a-f0-9]{64}$/.test(v);
 const packet=v=>/^DCSTEPS-PIN-1\n[A-Za-z0-9_-]{43}\n[A-Za-z0-9_-]{43}\n[a-f0-9]{64}$/.test(v);
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 const expiry=(v,max)=>Number.isSafeInteger(v)&&v>Date.now()&&v<=Date.now()+max;
 function message(s){status.textContent=s;}
 function controls(){
  const lock=!active||!safe||pending;
  platform.disabled=lock||!!current;confirm.disabled=lock||!!current;submit.disabled=lock||!!current||!confirmedByUser||!confirm.checked;
  for(const field of [code,handoff,fingerprint])if(field)field.disabled=lock;
  if(cancel)cancel.disabled=lock||!current;
 }
 function clearInvite(){
  current=null;monotonicExpiry=0;if(timer!==null)clearInterval(timer);timer=null;
  if(invite){invite.hidden=true;el('issued-code').value='';remaining.textContent='';}
 }
 function scrub(){confirmedByUser=false;confirm.checked=false;for(const f of [code,handoff,fingerprint])if(f)f.value='';clearInvite();}
 function invalidate(){
  epoch++;controller?.abort();controller=null;pending=false;safe=false;scrub();controls();
 }
 async function cleanBrowser(){
  try{
   // An existing honest PWA SW can intercept same-origin requests. Do not
   // use the review from a controlled/registered profile. This does not
   // defend against a compromised origin or a malicious controlling SW.
   const sw=navigator.serviceWorker;
   return !!sw&&!sw.controller&&(await sw.getRegistrations()).length===0&&!sw.controller;
  }catch{return false;}
 }
 async function check(){
  message(t.checking);const stamp=epoch,clean=await cleanBrowser();
  if(!active||stamp!==epoch)return;
  safe=clean;
  message(safe?t.ready:t.blocked);controls();
 }
 function tick(){
  if(!current)return;
  const ms=Math.min(current.expiresAt-Date.now(),monotonicExpiry-performance.now());
  if(ms<=0){clearInvite();confirmedByUser=false;confirm.checked=false;message(t.expired);controls();return;}
  remaining.textContent=t.seconds+': '+Math.ceil(ms/1000);
 }
 async function request(op,body){
  if(!active||!safe||pending)return;
  pending=true;confirmedByUser=false;confirm.checked=false;controls();message(t.checking);
  const turn=++epoch;
  if(!(await cleanBrowser())){
   if(turn===epoch){invalidate();message(t.blocked);}return;
  }
  if(turn!==epoch||!active)return;
  const requestController=new AbortController();controller=requestController;const signal=requestController.signal;
  const timeout=setTimeout(()=>requestController.abort(),65000);
  message(t.submitting);
  try{
   const response=await fetch(root+'/'+op,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json','X-DC-Steps-Review':'1'},body:JSON.stringify(body),signal});
   if(!response.ok||!/^application\/json\b/i.test(response.headers.get('content-type')||''))throw Error();
   const value=await response.json();
   if(turn!==epoch||!active||signal.aborted)return;
   if(op==='open'&&exact(value,['code','expiresAt'])&&codeOK(value.code)&&expiry(value.expiresAt,90000)){
    current=value;monotonicExpiry=performance.now()+Math.max(0,value.expiresAt-Date.now());
    el('issued-code').value=value.code;invite.hidden=false;message(t.invited);tick();timer=setInterval(tick,250);
   }else if(op==='cancel'&&exact(value,['cancelled'])&&value.cancelled===true){
    clearInvite();message(t.cancelled);
   }else if(op==='approve'&&exact(value,['approved','expiresAt','version'])&&value.approved===true&&expiry(value.expiresAt,900000)&&Number.isSafeInteger(value.version)&&value.version>0){
    message(t.approved);
   }else throw Error();
  }catch{
   if(turn===epoch&&active)message(t.uncertain);
  }finally{
   clearTimeout(timeout);if(turn===epoch){controller=null;pending=false;controls();}
  }
 }
 form.addEventListener('submit',event=>{
  event.preventDefault();
  if(!safe||pending||current||!confirmedByUser||!confirm.checked||!active)return;
  const p=platform.value;
  if(p!=='healthkit'&&p!=='health_connect'){message(t.invalid);return;}
  if(participant){void request('open',{platform:p,confirmed:true});return;}
  const c=code.value.trim(),h=handoff.value.trim(),f=fingerprint.value.trim();
  if(!codeOK(c)||!packet(h)||!hex(f)){message(t.invalid);return;}
  // Clear before dispatch; no automatic retry or persistent copy.
  code.value=handoff.value=fingerprint.value='';
  void request('approve',{code:c,observation:{platform:p,handoff:h,observedFingerprint:f,confirmedLive:true}});
 });
 confirm.addEventListener('change',event=>{confirmedByUser=event.isTrusted&&confirm.checked;controls();});
 cancel?.addEventListener('click',()=>{
  if(current&&safe&&!pending&&active){tick();if(current)void request('cancel',{code:current.code});}
 });
 window.addEventListener('pagehide',()=>{active=false;invalidate();message(t.ready);});
 window.addEventListener('pageshow',event=>{if(event.persisted){active=true;invalidate();void check();}});
 navigator.serviceWorker?.addEventListener('controllerchange',()=>{invalidate();message(t.blocked);});
 scrub();controls();void check();
})();
`;
// Fixed translations and role/path only; no request-derived HTML, cookies,
// identity, observation, URL values or invitation embedded in the document.
export function reviewPage(role:Role,lang:Language):Response{
 const t=copy[lang],p=role==='participant',base='/steps-review/'+role,nonce=Array.from(crypto.getRandomValues(new Uint8Array(18)),b=>b.toString(16).padStart(2,'0')).join('');
 // These are fixed pre-reviewed strings; escape < defensively in JSON data.
 const json=JSON.stringify({role,copy:t}).replaceAll('<','\\u003c');
 const html=`<!doctype html><html lang="${lang}" dir="${lang==='he'?'rtl':'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${t.title}</title>
 <style nonce="${nonce}">:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif}body{margin:0;padding:24px;background:Canvas;color:CanvasText}main{max-width:620px;margin:auto}nav{display:flex;justify-content:flex-end;gap:16px}h1{font-size:1.55rem;line-height:1.3;margin-block:1rem .4rem}h2{font-size:1.15rem;margin:0 0 1rem}p{margin-block:.75rem}form,section{border:1px solid GrayText;border-radius:14px;padding:16px;margin-block:16px;display:grid;gap:12px}label{font-weight:600}textarea,input:not([type=checkbox]),select,button{font:inherit;box-sizing:border-box;max-width:100%;width:100%;padding:10px;border:1px solid GrayText;border-radius:8px}textarea{min-height:112px;resize:vertical}input[dir=ltr],textarea[dir=ltr]{font-family:monospace;direction:ltr}input[type=checkbox]{width:20px;height:20px;flex:none}label.intent{display:flex;align-items:flex-start;gap:10px;font-weight:400}button{cursor:pointer;background:#174f8a;color:white;border-color:#174f8a;font-weight:650}button:disabled{opacity:.5;cursor:default}#status{border-inline-start:4px solid #568bd1;padding-inline-start:12px;overflow-wrap:anywhere}a{color:LinkText}section[hidden]{display:none}small{color:GrayText}</style></head><body><main>
 <nav aria-label="Language"><a href="${base}/en" lang="en" hreflang="en">English</a><a href="${base}/he" lang="he" hreflang="he">עברית</a></nav>
 <h1>${t.title}</h1><h2>${p?t.participant:t.operator}</h2><p>${t.warning}</p>
 <form id="review" autocomplete="off">
 <label for="platform">${t.platform}</label><select id="platform" disabled><option value="healthkit">iOS / Apple Watch — HealthKit</option><option value="health_connect">Android — Health Connect</option></select>
 ${p?'':`<label for="code">${t.code}</label><input id="code" dir="ltr" maxlength="77" autocapitalize="none" spellcheck="false" autocomplete="off" disabled>
 <label for="handoff">${t.handoff}</label><textarea id="handoff" dir="ltr" maxlength="256" autocapitalize="none" spellcheck="false" autocomplete="off" disabled></textarea>
 <label for="fingerprint">${t.fingerprint}</label><input id="fingerprint" dir="ltr" maxlength="64" autocapitalize="none" spellcheck="false" autocomplete="off" disabled>`}
 <label class="intent"><input id="confirm" type="checkbox" disabled>${p?t.confirmParticipant:t.confirmOperator}</label><button id="submit" type="submit" disabled>${p?t.open:t.approve}</button>
 </form>
 ${p?`<section id="invitation" hidden><label for="issued-code">${t.code}</label><input id="issued-code" dir="ltr" readonly autocomplete="off" spellcheck="false"><p id="remaining"></p><button id="cancel" type="button" disabled>${t.cancel}</button></section>`:''}
 <p id="status" role="status" aria-live="polite">${t.checking}</p><small>${t.leave}</small></main>
 <script type="application/json" id="configuration" nonce="${nonce}">${json}</script><script nonce="${nonce}">${script}</script></body></html>`;
 return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Pragma':'no-cache',
  'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`,
  'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()'}});
}
