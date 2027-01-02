import {sessionChannel,sessionChangedSignal,signoutSignal} from '../lib/session-signal.ts';
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const oauthLanguageKey='dc-oauth-language-v1';
const sessionNotifier=`function notifySessionChange(signal){
  const key='${sessionChannel}';
  try{
   const channel=new BroadcastChannel(key);
   try{channel.postMessage(signal);}finally{channel.close();}
  }catch{
   try{localStorage.setItem(key,signal);localStorage.removeItem(key);}catch{/* Resume checks remain available. */}
  }
 }`;

const abortableRead=`async function untilAbort(signal,read){
  if(!signal)return read();
  if(signal.aborted)throw Error();
  let cancel;
  const cancelled=new Promise((_,reject)=>{
   cancel=()=>reject(Error());
   signal.addEventListener('abort',cancel,{once:true});
  });
  try{return await Promise.race([read(),cancelled]);}
  finally{signal.removeEventListener('abort',cancel);}
 }`;

// Web Locks access can differ across tabs. Use the same short-lived
// IndexedDB lease in both paths. No account data or credentials are stored.
const cookieLock=`function changeLease(db,owner){
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('writes','readwrite');
   const store=tx.objectStore('writes');
   if(store.keyPath!=null||store.autoIncrement)throw Error('Incompatible lease store');
   const read=store.get('active');
   let claimed;
   read.onsuccess=()=>{
    const lease=read.result;
    if(lease!==undefined&&(typeof lease?.owner!=='string'||!Number.isFinite(lease.until))){
     reject(Error('Unknown lease format'));
     return;
    }
    if(owner){
     if(lease?.owner===owner)store.delete('active');
    }else{
     const now=Date.now();
     if(lease?.until>now&&(db.version>1||lease.until<=now+90000))return;
     // Older mobile engines can lack both randomUUID and Web Locks.
     claimed=crypto.getRandomValues(new Uint32Array(4)).join('-');
     store.put({owner:claimed,until:now+90000},'active');
    }
   };
   // A stalled transaction must never start a delayed login.
   const timer=setTimeout(()=>{
    reject(Error());
    try{tx.abort();}catch{/* Already committed. */}
   },2500);
   tx.oncomplete=()=>{clearTimeout(timer);resolve(claimed);};
   tx.onabort=()=>{
    clearTimeout(timer);
    // Only the attempted claim can fall back to an already held Web Lock.
    // A failed read, an occupied lease or a timeout cannot grant access.
    if(claimed&&tx.error?.name==='QuotaExceededError')resolve(null);
    else reject(tx.error);
   };
  });
 }
 function openLeaseDB(){
  return new Promise((resolve,reject)=>{
   if(!globalThis.indexedDB){resolve(null);return;}
   // The database name identifies the lease protocol. A compatible
   // schema upgrade must not lock older tabs out after a rollback.
   const req=indexedDB.open('dc-auth-cookies-v1');
   let expired=false;
   const timer=setTimeout(()=>{expired=true;reject(Error());},2500);
   req.onupgradeneeded=()=>req.result.createObjectStore('writes');
   req.onerror=()=>{clearTimeout(timer);reject(req.error);};
   req.onsuccess=()=>{
    clearTimeout(timer);
    if(expired)req.result.close();else resolve(req.result);
   };
  });
 }
 async function withLease(run,busy,webLocked=false){
  let db,owner;
  try{
   db=await openLeaseDB();
   if(db)owner=await changeLease(db);
  }catch(error){
   db?.close();
   // Private browsing may disable storage altogether.
   return !db&&error?.name==='SecurityError'?run():busy('storage');
  }
  if(!db)return run();
  if(owner===null){db.close();return webLocked?run():busy('quota');}
  if(!owner){db.close();return busy();}
  // Release before navigating away, and on every error or early return.
  let released=false;
  const release=async()=>{
   if(released)return;
   released=true;
   try{await changeLease(db,owner);}catch{/* An abandoned lease expires. */}
   finally{db.close();}
  };
  try{return await run(release);}finally{await release();}
 }
 async function withCookieLock(run,busy){
  let entered=false,expired=false,timer;
  try{
   const locks=globalThis.navigator?.locks;
   if(!locks?.request)return withLease(run,busy);
   // ifAvailable avoids queueing behind another tab, but delivery of the
   // callback can still stall. Bound only entry, never a started cookie write.
   const deadline=new Promise((_,reject)=>{
    timer=setTimeout(()=>{expired=true;reject(Error());},2500);
   });
   const request=locks.request('dc-auth-cookies-v1',{ifAvailable:true},lock=>{
    if(expired)return;
    entered=true;
    clearTimeout(timer);
    return lock?withLease(run,busy,true):busy();
   });
   return await Promise.race([request,deadline]);
  }catch(error){
   if(expired)return busy('timeout');
   // Some privacy settings expose the API but deny access. Never replay a write.
   if(!entered&&error.name==='SecurityError')return withLease(run,busy);
   throw error;
  }finally{clearTimeout(timer);}
 }`;

// The navigation never sets a session. Drop the grant from history before
// issuing the same-origin request, with no external assets or referrers.
export function oauthCompletion(context:string,target:string,english:boolean){
 const nonce=crypto.randomUUID(),lang=english?'en':'he';
 const signIn='/auth/signin?lang='+lang+'&return_to='+encodeURIComponent(target);
 const failure=signIn+'&oauth_error=failed';
 const html=`<!doctype html><html lang="${lang}" dir="${english?'ltr':'rtl'}"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <title>DoctorCoach</title></head><body>
 <p role="status">${english?'Completing sign-in…':'משלימים את הכניסה…'}</p>
 <a href="${escape(failure)}">${english?'Back to sign-in':'חזרה לכניסה'}</a>
 <script nonce="${nonce}">
 ${sessionNotifier}
 ${cookieLock}
 ${abortableRead}
 // A restored callback must never exchange an old grant or open a
 // different session. Leave newer email and provider markers alone.
 let retired=false;
 const controller=new AbortController();
 globalThis.addEventListener?.('pagehide',()=>{
  retired=true;
  controller.abort();
 });
 globalThis.addEventListener?.('pageshow',event=>{
  if(event.persisted&&retired)location.replace(location.origin+${JSON.stringify(signIn+'&fresh=1&entry=1')});
 });
 (async()=>{
  const context=${JSON.stringify(context)};
  const code=new URLSearchParams(location.search).get('code');
  history.replaceState(null,'',location.pathname);
  await withCookieLock(async release=>{
   if(retired)return;
   const timer=setTimeout(()=>controller.abort(),30000);
   try{
    const response=await fetch('/auth/oauth/complete',{
     method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
     headers:{'Content-Type':'application/json'},body:JSON.stringify({context,code}),signal:controller.signal
    });
    if(!response.ok)throw Error();
    // Hold the cookie lock through headers, then stop waiting even if
    // the body reader ignores abort. Never navigate on a late result.
    const {destination}=await untilAbort(controller.signal,()=>response.json());
    if(controller.signal.aborted)throw Error();
    if(typeof destination!=='string'||!destination.startsWith('/')||
       new URL(destination,location.origin).origin!==location.origin)throw Error();
    try{sessionStorage.removeItem('${oauthLanguageKey}');}catch{/* Optional preference. */}
    notifySessionChange('${sessionChangedSignal}');
    await release?.();
    if(!retired)location.replace(location.origin+destination);
   }finally{clearTimeout(timer);}
  },()=>{throw Error();});
 })().catch(()=>{if(!retired)location.replace(location.origin+${JSON.stringify(failure)});});
 </script></body></html>`;
 return new Response(html,{headers:{
  'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`,
  'X-Content-Type-Options':'nosniff'
 }});
}

export function authPage({signout,returnTo,english,isolatedStaging=false,logoutContext=''}:{signout:boolean;logoutContext?:string;returnTo:string;english:boolean;isolatedStaging?:boolean}){
 const nonce=crypto.randomUUID(),lang=english?'en':'he';
 const oauthLabels=english?{google:'Continue with Google',apple:'Continue with Apple',or:'Or sign in by email',checking:'Checking sign-in options…',pending:'Awaiting provider setup',unknown:'Availability unknown',discoveryFailed:'Could not check Google and Apple availability. Try again or use an email code.',ready:'Choose an available sign-in option, or use an email code.',failed:'Social sign-in could not be completed. Try again or use an email code.',cancelled:'Sign-in was canceled. You can try again or use an email code.'}:{google:'המשך עם Google',apple:'המשך עם Apple',or:'או כניסה בקוד לדוא״ל',checking:'בודקים אפשרויות כניסה…',pending:'ממתין להגדרת הספק',unknown:'הזמינות אינה ידועה',discoveryFailed:'לא ניתן לבדוק את הזמינות של Google ו־Apple. נסו שוב או היכנסו עם קוד במייל.',ready:'בחרו אפשרות כניסה זמינה, או היכנסו עם קוד לדוא״ל.',failed:'הכניסה דרך הספק לא הושלמה. נסו שוב או היכנסו עם קוד לדוא״ל.',cancelled:'הכניסה בוטלה. אפשר לנסות שוב או להיכנס עם קוד לדוא״ל.'};
 const labels=english?{
 title:signout?'Sign out':'Welcome to DoctorCoach',intro:'Choose an available sign-in option or a code sent to your email. Connect an existing account after sign-in.',
 email:'Email address',send:'Continue with Email',code:'Code from your email',verify:'Continue',logout:'Sign out',cancel:'Back to DoctorCoach',
 linkUnknown:'Account connection was not confirmed. Check its status without submitting again.',
 checkLink:'Check account connection',
 registrationUnknown:'Registration was not confirmed. Check its status without submitting again.',
 checkRegistration:'Check registration status',
 denied:'Access denied. Return to sign-in to use a different account.',
 registrationMismatch:'Your sign-in session changed. Sign in with the original account to check registration.',
 codeChanged:'The code request changed or expired. Check your sign-in status before entering a code again. This will not send another email.',
 registrationChanged:'Your sign-in session changed. No account was created by this request. Sign in again with your original email.',
 lockTimeout:'The browser did not respond. No request was sent. Please try again.',
 authStorage:'Could not check browser storage. Sign-in or sign-out did not start. Check available space and try again.',
 logoutStorage:'Could not check browser storage. You may still be signed in. Try again or sign out on the server.',
 otherSession:'This browser is signed in with another email address. Check your address here and request a code.',
 otherPending:'The previous code is for another email address. Check the address here and request a code.',
 emailEdited:'The email address changed. Check it and submit again to send a code.',
 codeEdited:'The code changed. Check it and submit again to sign in.',
 authBusy:'Sign-in or sign-out is in progress in another tab. Wait for it to finish, then try again.',
 logoutPending:'Sign-out was not completed. A sign-in request is pending. Free up browser storage and try signing out again.',
 logoutChanged:'Sign-in changed. No one was signed out by this request. Return to DoctorCoach and check the account before signing out again.',
 logoutInterrupted:'Sign-out was not confirmed. Your account may still be open. Check your connection and try signing out again.',
 mismatch:'The signed-in account changed. Go back to sign-in to use your email.',
 check:'Check sign-in status',interrupted:'No confirmation received. Check sign-in status before trying again. This will not send another code.',
 noActiveCode:'No active code found for this email. Wait before requesting another code.',
 pending:'A code is pending. Enter the latest code from your email.',noCode:'No active code found for this email. You can request a new one.',
 sent:'A code was sent. Check your inbox and spam folder.',failed:'The action could not be completed. Please try again.',
 invalid:'The code is incorrect, expired or already used. Try again or request a new code.',limited:'Too many attempts. Wait before requesting another code.',unavailable:'The sign-in service is temporarily unavailable. Please try again shortly.',session:'Your session expired. Sign in again to continue.',
 new:'I am using DoctorCoach for the first time',create:'Create my new account',newConfirm:'I have never had a DoctorCoach account and want a separate new account.',newWarning:'A new account will not include an existing program or history. If you have used DoctorCoach before, connect your existing account.',newClosed:'New registration is not available yet.',
 old:'Connect my existing DoctorCoach account',accountTitle:'Keep your program and history',accountNote:'Used DoctorCoach before? Connect your existing account. An email match alone does not prove ownership.',
 steps:['Sign in to your existing account in the old app.','Review which accounts you are connecting.','Confirm and continue with your program and history.'],
 start:'Open my existing account',notReady:'Account transfer is not available yet. Your existing account has not been changed. You can continue using the old app.',oldApp:'Open the existing DoctorCoach app',
 review:'Review before connecting',existing:'Existing account',destination:'New email sign-in',confirm:'I recognize both accounts and want this email sign-in to access my existing DoctorCoach account.',link:'Confirm account connection',proofError:'This request is invalid, expired or belongs to another sign-in. Restart from your existing account.',restart:'Start again',switchEmail:'Use another email',resend:'Send a new code',resendWait:'You can request a new code in',second:'1 second',seconds:'seconds',
 }:{
 title:signout?'יציאה מהחשבון':'ברוכים הבאים ל־DoctorCoach',intro:'בחרו אפשרות כניסה זמינה או קוד שנשלח למייל. אחרי הכניסה אפשר לחבר את החשבון הקיים שלכם.',
 email:'כתובת אימייל',send:'המשך עם דוא"ל',code:'הקוד שקיבלתם במייל',verify:'המשך',logout:'יציאה מהחשבון',cancel:'חזרה ל־DoctorCoach',
 linkUnknown:'לא התקבל אישור לחיבור החשבונות. אפשר לבדוק את המצב בלי לשלוח את הבקשה שוב.',
 checkLink:'בדיקת מצב החיבור',
 registrationUnknown:'לא התקבל אישור הרשמה. אפשר לבדוק את המצב בלי לשלוח את הבקשה שוב.',
 checkRegistration:'בדיקת מצב ההרשמה',
 denied:'הגישה נדחתה. חזרו למסך הכניסה כדי להשתמש בחשבון אחר.',
 registrationMismatch:'ההתחברות השתנתה. כדי לבדוק את מצב ההרשמה יש להיכנס עם החשבון המקורי.',
 codeChanged:'בקשת הקוד השתנתה או פגה. בדקו את מצב הכניסה לפני הזנת קוד נוסף. הבדיקה לא תשלח מייל חדש.',
 registrationChanged:'ההתחברות השתנתה. הבקשה לא יצרה חשבון. היכנסו שוב עם כתובת המייל המקורית.',
 lockTimeout:'הדפדפן לא הגיב. הבקשה לא נשלחה. נסו שוב.',
 authStorage:'לא ניתן לבדוק את האחסון בדפדפן. הכניסה או היציאה לא התחילה. בדקו שיש מקום פנוי ונסו שוב.',
 logoutStorage:'לא ניתן לבדוק את האחסון בדפדפן. ייתכן שהחשבון עדיין מחובר. אפשר לנסות שוב או לצאת דרך השרת.',
 otherSession:'החשבון המחובר משויך לכתובת אחרת. בדקו את הכתובת כאן ובקשו קוד.',
 otherPending:'הקוד הקודם נשלח לכתובת אחרת. בדקו את הכתובת כאן ובקשו קוד.',
 emailEdited:'כתובת המייל השתנתה. בדקו אותה ולחצו שוב לשליחת קוד.',
 codeEdited:'הקוד השתנה. בדקו אותו ולחצו שוב לכניסה.',
 authBusy:'מתבצעת כניסה או יציאה בלשונית אחרת. המתינו לסיום הפעולה ונסו שוב.',
 logoutPending:'היציאה לא הושלמה כי יש בקשת כניסה ממתינה. פנו מקום באחסון הדפדפן ונסו לצאת שוב.',
 logoutChanged:'מצב הכניסה השתנה. לא בוצעה יציאה בבקשה זו. חזרו ל־DoctorCoach ובדקו את החשבון לפני יציאה נוספת.',
 logoutInterrupted:'לא התקבל אישור יציאה. ייתכן שהחשבון עדיין מחובר. בדקו את החיבור ונסו לצאת שוב.',
 mismatch:'החשבון המחובר השתנה. חזרו למסך הכניסה כדי להזין את כתובת המייל שלכם.',
 check:'בדיקת מצב הכניסה',interrupted:'לא התקבל אישור. בדקו את מצב הכניסה לפני ניסיון נוסף. הבדיקה לא תשלח קוד חדש.',
 noActiveCode:'לא נמצא קוד פעיל לכתובת הזאת. המתינו לפני בקשת קוד נוסף.',
 pending:'יש קוד פעיל. הזינו את הקוד האחרון שקיבלתם במייל.',noCode:'לא נמצא קוד פעיל לכתובת הזאת. אפשר לבקש קוד חדש.',
 sent:'הקוד נשלח. בדקו את תיבת הדואר וגם את תיקיית הספאם.',failed:'הפעולה לא הושלמה. נסו שוב.',
 invalid:'הקוד שגוי, פג תוקף או כבר נוצל. נסו שוב או בקשו קוד חדש.',limited:'בוצעו יותר מדי ניסיונות. המתינו לפני בקשת קוד נוסף.',unavailable:'שירות הכניסה אינו זמין כרגע. נסו שוב בעוד זמן קצר.',session:'תוקף הכניסה הסתיים. היכנסו שוב כדי להמשיך.',
 new:'זו הפעם הראשונה שלי ב־DoctorCoach',create:'יצירת החשבון החדש שלי',newConfirm:'אין לי חשבון DoctorCoach קודם ואני רוצה ליצור חשבון חדש ונפרד.',newWarning:'חשבון חדש לא יכלול תוכנית או היסטוריה מהחשבון הקיים. אם השתמשתם בעבר ב־DoctorCoach, בחרו בחיבור החשבון הקיים.',newClosed:'הרשמה חדשה עדיין אינה זמינה.',
 old:'חיבור חשבון DoctorCoach הקיים שלי',accountTitle:'שומרים על התוכנית וההיסטוריה שלכם',accountNote:'כבר השתמשתם ב־DoctorCoach? בחרו בחשבון הקיים. התאמת כתובת מייל בלבד אינה מספיקה להוכחת בעלות.',
 steps:['נכנסים לחשבון הקיים באפליקציה הישנה.','בודקים אילו חשבונות עומדים לחבר.','מאשרים וממשיכים עם התוכנית וההיסטוריה.'],
 start:'פתיחת החשבון הקיים שלי',notReady:'העברת החשבון עדיין אינה זמינה. החשבון הקיים לא שונה ואפשר להמשיך להשתמש באפליקציה הישנה.',oldApp:'פתיחת אפליקציית DoctorCoach הקיימת',
 review:'בדיקה לפני חיבור החשבונות',existing:'החשבון הקיים',destination:'כתובת המייל לכניסה החדשה',confirm:'אני מזהה את שני החשבונות ומאשר/ת כניסה במייל הזה לחשבון DoctorCoach הקיים שלי.',link:'אישור חיבור החשבון',proofError:'בקשת החיבור אינה תקינה, פג תוקפה או שהיא שייכת לכניסה אחרת. התחילו מחדש דרך החשבון הקיים.',restart:'התחלה מחדש',switchEmail:'כניסה עם מייל אחר',resend:'שליחת קוד חדש',resendWait:'אפשר לבקש קוד נוסף בעוד',second:'שנייה אחת',seconds:'שניות',
 };
 if(isolatedStaging)Object.assign(labels,english?{
 intro:'Isolated test environment. Choose an available sign-in option and use fictional training and health details only.',
 accountTitle:'Create your test account',accountNote:'This account is separate from the existing app. Programs and history are not transferred.',
 new:'Separate test account',create:'Create my test account',newConfirm:'I want a separate test account and will use fictional training and health details.',newWarning:'You can use the same email as before. This creates a separate test profile without connecting existing data.',
 }:{intro:'סביבת בדיקות נפרדת. בוחרים אפשרות כניסה זמינה ומשתמשים בפרטי אימון ובריאות פיקטיביים בלבד.',
 accountTitle:'פתיחת חשבון בדיקה',accountNote:'זהו חשבון נפרד מהאפליקציה הקיימת. תוכניות והיסטוריה אינן מועברות.',
 new:'חשבון בדיקה נפרד',create:'יצירת חשבון הבדיקה שלי',newConfirm:'אני רוצה ליצור חשבון בדיקה נפרד ואשתמש בפרטי אימון ובריאות פיקטיביים.',newWarning:'אפשר להשתמש באותה כתובת מייל. ייווצר פרופיל בדיקה נפרד, בלי לחבר נתונים קיימים.'});
 const html=`<!doctype html><html lang="${lang}" dir="${english?'ltr':'rtl'}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta charset="utf-8"><title>${labels.title}</title><style nonce="${nonce}">
 :root{color-scheme:light dark;--bg:#0c0c10;--panel:#19191f;--text:#f5f5f7;--muted:#c6c6cf;--line:#555560;--field:#101014;--link:#ff9aa5}*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:var(--bg);color:var(--text);font:17px system-ui;line-height:1.65}main{max-width:540px;margin:5vh auto;padding:28px;background:var(--panel);border:1px solid var(--line);border-radius:18px}h1{font-size:28px;line-height:1.3}h2{font-size:22px}label{display:block;margin:18px 0}input,button{font:inherit;width:100%;padding:14px;border-radius:10px;border:1px solid var(--line);background:var(--field);color:var(--text)}button{cursor:pointer;background:#c91e32;color:#fff;margin:10px 0;min-height:48px}button.secondary{background:var(--field);color:var(--text)}button:disabled{opacity:.55;cursor:default}button:focus-visible,input:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #e5485b;outline-offset:3px}a{color:var(--link)}.checkbox{width:22px;height:22px;vertical-align:middle;margin-inline-end:8px}#message{min-height:1.6em}p,li{color:var(--muted)}li{margin-block:12px}details{margin-block:24px;border-top:1px solid var(--line);padding-top:18px}summary{cursor:pointer;min-height:44px}dt{font-weight:bold}dd{margin:0 0 14px}dd,#registration-email{overflow-wrap:anywhere}footer{margin-top:24px;display:flex;flex-wrap:wrap;gap:18px}.notice{padding:14px;border:1px solid var(--line);border-radius:10px}#resend-state{font-size:15px}@media(prefers-color-scheme:light){:root{--bg:#f4f4f7;--panel:#fff;--text:#17171d;--muted:#4d4d59;--line:#a8a8b2;--field:#fff;--link:#a91528}}@media(max-width:580px){main{margin:16px;padding:22px}}
 </style></head><body><main><img src="/branding/doctorcoach-drc-v1.webp" alt="DoctorCoach" width="80" height="80"><h1>${labels.title}</h1><p id="message" role="status" aria-live="polite" aria-atomic="true"></p>${signout?`<button id="logout">${labels.logout}</button>
 <button id="server-logout" hidden type="button" class="secondary" aria-describedby="message">${english?'Sign out on the server':'יציאה דרך השרת'}</button>`:`
 <button id="retry-signin" hidden type="button" class="secondary" aria-describedby="message">${english?'Could not check sign-in. Try again':'בדיקת הכניסה נכשלה. נסו שוב'}</button>
 <button id="return-signin" hidden type="button" class="secondary" aria-describedby="message">${english?'Back to sign-in':'חזרה לכניסה'}</button>
 <p id="intro">${labels.intro}</p><section id="social-signin" aria-label="${english?'Google and Apple sign-in':'כניסה באמצעות Google ו־Apple'}"><button type="button" id="oauth-google" class="secondary" disabled aria-describedby="oauth-google-state">${oauthLabels.google}</button><small id="oauth-google-state">${oauthLabels.checking}</small><button type="button" id="oauth-apple" class="secondary" disabled aria-describedby="oauth-apple-state">${oauthLabels.apple}</button><small id="oauth-apple-state">${oauthLabels.checking}</small><p id="oauth-status" role="status" aria-live="polite"></p><button id="retry-providers" hidden type="button" class="secondary" aria-describedby="oauth-status">${english?'Check sign-in options again':'בדיקה חוזרת של אפשרויות הכניסה'}</button><p>${oauthLabels.or}</p></section>
 <form id="email-form"><label>${labels.email}<input name="email" type="email" autocomplete="email" dir="ltr" required maxlength="254"></label><button id="send-code">${labels.send}</button></form>
 <button id="existing-code" hidden type="button" class="secondary" aria-describedby="message">${english?'Use a code I already received':'כניסה עם קוד שכבר קיבלתי'}</button>
 <form id="code-form" hidden><p id="code-message" role="status" aria-live="polite" aria-atomic="true"></p><label>${labels.code}<input name="code" aria-describedby="code-message" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" dir="ltr" required></label><button id="verify-code">${labels.verify}</button><button type="button" id="resend" class="secondary">${labels.resend}</button><p id="resend-state" role="timer" aria-live="off"></p><button type="button" id="switch-email" class="secondary">${labels.switchEmail}</button></form>
 <section id="account" hidden aria-labelledby="account-title"><h2 id="account-title" tabindex="-1">${labels.accountTitle}</h2><p>${labels.accountNote}</p>${isolatedStaging?'':`<h3>${labels.old}</h3><ol>${labels.steps.map(s=>`<li>${s}</li>`).join('')}</ol><button id="start">${labels.start}</button><p id="not-ready" class="notice" hidden>${labels.notReady} <a href="https://doctorcoach.dr-tamireilam.chatgpt.site/">${labels.oldApp}</a></p>`}<details${isolatedStaging?' open':''}><summary>${labels.new}</summary><p>${labels.newWarning}</p><p id="new-closed" hidden>${labels.newClosed}</p><form id="new-form" hidden><p id="registration-email" dir="ltr"></p><label><input type="checkbox" name="confirmed" required class="checkbox">${labels.newConfirm}</label><button>${labels.create}</button></form></details><button id="account-signout" class="secondary">${labels.switchEmail}</button></section>
 <section id="review" hidden aria-labelledby="review-title"><h2 id="review-title" tabindex="-1">${labels.review}</h2><dl><dt>${labels.existing}</dt><dd id="existing-email" dir="ltr"></dd><dt>${labels.destination}</dt><dd id="destination-email" dir="ltr"></dd></dl><form id="link-form"><label><input type="checkbox" name="confirmed" required class="checkbox">${labels.confirm}</label><button>${labels.link}</button></form></section><button id="restart" class="secondary" hidden>${labels.restart}</button>`}
 <footer><a href="${escape(returnTo)}">${labels.cancel}</a><a href="/auth/${signout?'signout':'signin'}?lang=${english?'he':'en'}&amp;return_to=${escape(encodeURIComponent(returnTo))}" id="signin-language" lang="${english?'he':'en'}">${english?'עברית':'English'}</a></footer></main><script nonce="${nonce}">
 const target=${JSON.stringify(returnTo).replaceAll('<','\\u003c')},labels=${JSON.stringify(labels).replaceAll('<','\\u003c')},oauthLabels=${JSON.stringify(oauthLabels).replaceAll('<','\\u003c')};
 const logoutContext=${JSON.stringify(logoutContext).replaceAll('<','\\u003c')};
 const el=id=>document.getElementById(id),message=el('message');let activeWork=null,canRegister=false,linkingReady=false,resendAt=0,email='',incoming='';
 const oauthProviders={google:false,apple:false};
 const fragment=new URLSearchParams(location.hash.slice(1));incoming=${isolatedStaging?"''":"fragment.get('legacy_proof')||''"};
 if(location.hash){
  // Removing an anchor must not erase the entry marker used to tell
  // this sign-in form apart from a later one in the same tab.
  try{history.replaceState(history.state,'',location.pathname+location.search);}
  catch(error){
   // An ordinary anchor can stay. A linking proof must be removed
   // before any request can run, including on an isolated build.
   if(fragment.has('legacy_proof'))throw error;
  }
 }
 // A cached document with an outstanding action is replaced on return.
 // Release its locks normally, but never start another request or render
 // a late response in that document.
 let retired=false;
 ${abortableRead}
 async function call(path,body,signal){
  if(retired)throw Error();
  const request=()=>fetch(path,{signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'same-origin',cache:'no-store'});
  // Only these routes return no cookies. Registration has a scoped
  // status check for uncertain outcomes and is never replayed here.
  const noCookie=['/auth/status','/auth/pending','/auth/providers','/auth/register','/auth/link','/auth/link/start','/auth/link/inspect'].includes(path);
  const r=noCookie?await untilAbort(signal,request):await request();
  if(!r.ok){const e=new Error('request failed');e.status=r.status;e.path=path;throw e;}
  // Keep the cookie lock through response headers. A stalled body
  // reader can ignore abort, but cannot apply a later Set-Cookie.
  const result=await untilAbort(signal,()=>r.json());
  if(retired||signal?.aborted)throw Error();
  return result;
 }
 // Measure the server's remaining delay on this page's monotonic clock.
 // Older gateways only return the absolute deadline.
 // A webview can block high-resolution timing even after the code form
 // opens. Count elapsed intervals so a change of clock never compares
 // a performance timestamp directly with milliseconds since the epoch.
 let lastWall=Date.now(),lastPerformance,elapsed=0;
 function resendClock(){
  const wall=Date.now();
  let now;
  try{now=globalThis.performance?.now?.();}catch{/* Use wall time for this interval. */}
  const delta=Number.isFinite(now)&&Number.isFinite(lastPerformance)&&now>=lastPerformance
   ?now-lastPerformance:Math.max(0,wall-lastWall);
  lastPerformance=now;
  lastWall=wall;
  elapsed+=delta;
  return elapsed;
 }
 function restoreResend(pending){
  const delay=Number.isFinite(pending.resendAfterMs)?pending.resendAfterMs:pending.resendAt-Date.now();
  resendAt=resendClock()+Math.max(0,Math.min(60000,delay));
 }
 function controls(){
  const locked=!!activeWork,signInLocked=locked&&!activeWork.cancelRead;
  document.querySelectorAll('button').forEach(b=>b.disabled=locked);
  if(el('send-code'))el('send-code').disabled=signInLocked;
  if(el('retry-providers'))el('retry-providers').disabled=signInLocked;
  if(el('resend'))el('resend').disabled=locked||resendClock()<resendAt;
  if(el('start'))el('start').disabled=locked||!linkingReady;
  for(const provider of ['google','apple'])if(el('oauth-'+provider))el('oauth-'+provider).disabled=signInLocked||!oauthProviders[provider];
 }
 function tick(){
  const seconds=Math.ceil((resendAt-resendClock())/1000);
  if(el('resend-state'))el('resend-state').textContent=seconds>0?labels.resendWait+' '+(seconds===1?labels.second:seconds+' '+labels.seconds):'';
  controls();
 }
 function feedback(text){
  const form=el('code-form');
  if(!form||form.hidden){message.textContent=text;return;}
  const notice=el('code-message');
  notice.textContent=text;
  notice.scrollIntoView({block:'nearest'});
 }
 async function work(fn){
  if(activeWork)return;
  const task={};
  activeWork=task;controls();message.textContent='';
  if(el('code-message'))el('code-message').textContent='';
  try{await fn();}catch(e){
   if(activeWork!==task)return;
   // Account access can be denied after the code was consumed or while
   // checking a lost receipt. Neither retrying the code nor polling the
   // same account can resolve a 403. Leave ordinary startup entry intact.
   if(e.status===403&&(['/auth/verify','/auth/register','/auth/link/start'].includes(e.path)||
      (e.path==='/auth/status'&&(interruptedPath||pendingRegistration||panelOwner)))){
    if(!retired)offerFreshSignIn(labels.denied);
    return;
   }
   // A link denial can arrive after this session expired or another tab
   // signed in. Retire the review without reading or revoking that session.
   if((e.path==='/auth/link/inspect'||e.path==='/auth/link')&&[401,403,412].includes(e.status)){
    if(retired)return;
    offerFreshSignIn(e.status===401?labels.session:e.status===412?labels.mismatch:labels.proofError);
    return;
   }
   feedback(e.status===429?labels.limited:e.status===503?labels.unavailable:e.path?.includes('/auth/link')?labels.proofError:e.path==='/auth/verify'?labels.invalid:e.status===401?labels.session:labels.failed);
   if(e.path?.includes('/auth/link')||(e.status===401&&e.path!=='/auth/verify')){if(el('restart'))el('restart').hidden=false;}
  }finally{
   // A cancelled read must never unlock the sign-in that replaced it.
   if(activeWork===task){activeWork=null;controls();}
  }
 }
 // A delayed Set-Cookie can undo a newer login even after the Worker
 // accepted the original logout. Never queue a user action for a later session.
 ${cookieLock}
 const serverLogout=el('server-logout');
 function cookieWork(fn,onQuota){
  return work(()=>{
   if(serverLogout)serverLogout.hidden=true;
   return withCookieLock(fn,reason=>{
    if(reason==='quota'&&onQuota)return onQuota();
    if(reason==='timeout')feedback(labels.lockTimeout);
    else if(reason==='storage'&&serverLogout){
     serverLogout.hidden=false;
     feedback(labels.logoutStorage);
    }else feedback(reason?labels.authStorage:labels.authBusy);
    if(message.textContent)message.scrollIntoView({block:'nearest'});
   });
  });
 }
 let registrationContext='';
 async function account(r){
  if(retired)return;
  if(r.linked){incoming='';location.assign(target);return;}
 setRecovery(false,true);
 panelOwner=r.accountViewId;
 rememberView(panelKey,panelViewKey,'dcPanelView',panelOwner);
 registrationContext=r.registrationContext||'';
 canRegister=r.canRegister===true&&!!registrationContext&&!!r.email;
 el('registration-email').textContent=canRegister?r.email:'';
 el('new-form').elements.namedItem('confirmed').checked=false;
 linkingReady=r.linkingReady===true;el('email-form').hidden=true;el('code-form').hidden=true;el('intro').hidden=true;if(el('social-signin'))el('social-signin').hidden=true;el('account').hidden=false;if(el('not-ready'))el('not-ready').hidden=linkingReady;el('new-form').hidden=!canRegister;el('new-closed').hidden=canRegister;el('account-title').focus();
  if(!incoming)return;
  const invalid=()=>Object.assign(new Error(),{path:'/auth/link/inspect'});
  if(incoming.length>8000)throw invalid();
  const info=await timedCall('/auth/link/inspect',{proof:incoming},20000);
  // Consent requires two visible identities and the same sign-in as
  // the account panel when the gateway supplied its address.
  if(typeof info?.existingEmail!=='string'||!info.existingEmail.trim()||
     typeof info.signInEmail!=='string'||!info.signInEmail.trim()||
     (hasEmail(r)&&r.email.trim().toLowerCase()!==info.signInEmail.trim().toLowerCase()))throw invalid();
  el('existing-email').textContent=info.existingEmail;
  el('destination-email').textContent=info.signInEmail;
  el('account').hidden=true;
  el('review').hidden=false;
  el('review-title').focus();
 }
 let challengeContext='',challengeMarker='';
 // Only remember an opaque view marker in this tab, never an address,
 // code, cookie or the context used by verify and resend.
 const resumeKey='dc-email-resume-v1',panelKey='dc-account-view-v1';
 const validMarker=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
 // History writes can fail while this document is still interactive.
 let pendingRecovery;
 const recoveryFlag=name=>pendingRecovery?.[name]??(new URLSearchParams(location.search).get(name)==='1');
 const recovering=()=>recoveryFlag('fresh');
 function readResumeId(){
  try{
   const marker=sessionStorage.getItem(resumeKey);
   if(validMarker(marker))return marker;
  }catch{/* Private browsing may disable storage. */}
  return '';
 }
 // Language variants share a local tag for the same request or account
 // panel. History never contains the corresponding server identifier.
 const viewKey='dc-email-view-v1',panelViewKey='dc-panel-view-v1';
 let panelOwner='';
 function matchesView(key,field){
  try{
   const view=sessionStorage.getItem(key);
   return !!view&&history.state?.[field]===view;
  }catch{return false;}
 }
 function rememberRequest(marker){
  rememberView(resumeKey,viewKey,'dcEmailView',marker);
 }
 function rememberView(markerKey,tagKey,field,marker){
  try{
   if(!validMarker(marker)){
    sessionStorage.removeItem(markerKey);
    sessionStorage.removeItem(tagKey);
    return;
   }
   let view=marker===sessionStorage.getItem(markerKey)?sessionStorage.getItem(tagKey):null;
   if(!view||!/^([0-9]{1,10}-){3}[0-9]{1,10}$/.test(view)){
    sessionStorage.removeItem(tagKey);
    sessionStorage.setItem(markerKey,marker);
    if(!globalThis.crypto?.getRandomValues)return;
    view=crypto.getRandomValues(new Uint32Array(4)).join('-');
    sessionStorage.setItem(tagKey,view);
   }
   if(history.state?.[field]!==view)history.replaceState({[field]:view},'');
  }catch{/* The current form remains usable without history recovery. */}
 }
 function showCode(context,notice=labels.sent,marker){
  // A second tab can replace the shared cookies while this tab is in
  // the mail app. Bind ordinary code forms to their own request too.
  if(!incoming&&validMarker(marker))setRecovery(true);
  if(recovering())rememberRequest(marker);
  challengeContext=context;
  challengeMarker=validMarker(marker)?marker:'';
  el('retry-signin').hidden=true;
  el('email-form').hidden=true;el('code-form').hidden=false;
  message.textContent='';
  const field=el('code-form').querySelector('[name=code]');
  field.value='';field.focus();
  feedback(notice);tick();
 }
 let interruptedPath='';
 async function timedCall(path,body,timeout,controller=new AbortController()){
  const timer=setTimeout(()=>controller.abort(),timeout);
  try{return await call(path,body,controller.signal);}
  finally{clearTimeout(timer);}
 }
 function confirmedChallenge(r){
  return typeof r?.challengeContext==='string'&&r.challengeContext.trim().length>0;
 }
 function hasEmail(r){
  return typeof r?.email==='string'&&r.email.trim().length>0;
 }
 function confirmedPending(r){
  return r?.pending===true&&confirmedChallenge(r)&&hasEmail(r)&&Number.isFinite(r.resendAt);
 }
 function confirmedSession(r){
  return r?.authenticated===true&&typeof r.linked==='boolean';
 }
 async function emailAction(path,body){
  let replaced=false;
  try{
   const receipt=await timedCall(path,body,30000);
   if(path==='/auth/send'?receipt?.sent===true&&confirmedChallenge(receipt):confirmedSession(receipt))return receipt;
  }catch(error){
   if(retired)return null;
   replaced=error.status===412;
   // A gateway error can arrive after the code was sent or consumed.
   // Preserve definitive client errors such as a wrong code or rate limit.
   if(error.status&&error.status<500&&!replaced)throw error;
  }
  // The server may already have set a challenge or session cookie. Never replay the action.
  // A stale form did not change the session, so rechecking must not signal a login.
  if(replaced||(!incoming&&path==='/auth/send')){rememberRequest();setRecovery(true);}
  interruptedPath=replaced?'/auth/pending':path;
  challengeContext='';
  el('code-form').querySelector('[name=code]').value='';
  el('code-form').hidden=true;
  el('email-form').hidden=true;
  message.textContent=replaced?labels.codeChanged:labels.interrupted;
  const retry=el('retry-signin');
  retry.textContent=labels.check;
  retry.hidden=false;
  retry.scrollIntoView({block:'center'});
  return null;
 }
 async function send(){
  const receipt=await emailAction('/auth/send',challengeContext?{email,challengeContext}:{email});
  if(!receipt)return;
  resendAt=resendClock()+60000;showCode(receipt.challengeContext,labels.sent,receipt.resumeId);
 }
 // A language switch or reload can happen before a slow status check
 // or send returns. Mark this tab as starting its own sign-in immediately.
 // Keep the address out of both URLs and browser storage.
 const existingCode=el('existing-code');
 const sameAddress=()=>el('email-form').querySelector('[name=email]').value.trim().toLowerCase()===email.trim().toLowerCase();
 function beginEmailEntry(){
  if(activeWork?.cancelLookup&&sameAddress())return;
  activeWork?.cancelLookup?.();
  existingCode.hidden=true;
  if(incoming||recovering()||el('email-form').hidden)return;
  rememberRequest();
  setRecovery(true);
  el('retry-signin').hidden=true;
 }
 // Mobile keyboards may commit through only one of these events. A
 // case-only autofill must keep the existing code option available.
 function emailEntryChanged(){
  if(existingCode.hidden||!sameAddress())beginEmailEntry();
 }
 const emailForm=el('email-form');
 for(const event of ['input','change','compositionend'])emailForm?.addEventListener(event,emailEntryChanged);
 // Autofill can populate the visible field without an event before
 // navigation. Scope the language link before its default action runs.
 if(emailForm)el('signin-language')?.addEventListener('click',()=>{
  if(!emailForm.hidden&&emailForm.querySelector('[name=email]').value.trim())emailEntryChanged();
 });
 // The browser validates the field at submit. Mobile autofill or a quick
 // edit can replace it while the cross-tab cookie lock is being acquired.
 function submitField(event,name,action){
  event.preventDefault();
  if(name==='email'){
   beginEmailEntry();
   activeWork?.cancelRead?.();
  }
  const field=event.target.elements.namedItem(name),submitted=field.value;
  void cookieWork(async release=>{
   if(field.value!==submitted){
    field.focus();
    feedback(name==='email'?labels.emailEdited:labels.codeEdited);
    if(name==='email')message.scrollIntoView({block:'nearest'});
    return;
   }
   field.readOnly=true;
   try{await action(submitted,release);}
   finally{field.readOnly=false;}
  });
 }
 el('email-form')?.addEventListener('submit',e=>submitField(e,'email',async value=>{
  email=value;
  try{await send();}catch(error){
   // A previous code may still be active after switching email or
   // cancelling a slow startup check. Wait for an explicit lookup.
   if(error.status===429&&!incoming){
    existingCode.hidden=false;
    existingCode.scrollIntoView({block:'nearest'});
   }
   throw error;
  }
 }));
 existingCode?.addEventListener('click',()=>void work(async()=>{
  const field=el('email-form').querySelector('[name=email]');
  const requested=email.trim().toLowerCase();
  const current=()=>!existingCode.hidden&&field.value.trim().toLowerCase()===requested;
  if(!current()){existingCode.hidden=true;return;}
  // Only check the selected address. Another tab may own the session.
  // Only this read can be abandoned on an address edit. A late response
  // must not change the controls, marker or challenge for the new request.
  const task=activeWork,controller=new AbortController();
  task.cancelLookup=()=>{
   activeWork=null;
   controller.abort();
   controls();
  };
  const pending=await timedCall('/auth/pending',{email:requested},20000,controller);
  if(activeWork!==task)return;
  if(!current()){existingCode.hidden=true;return;}
  if(pending?.pending===false){
   existingCode.hidden=true;
   feedback(labels.noActiveCode);
   field.focus();
   return;
  }
  if(!confirmedPending(pending)||pending.email!==requested||!validMarker(pending.resumeId))throw new Error();
  existingCode.hidden=true;
  email=requested;
  restoreResend(pending);
  showCode(pending.challengeContext,labels.pending,pending.resumeId);
 }));
 // Validate the full insertion. A native maxlength can silently turn a longer
 // paste into a valid prefix before this handler sees it.
 function normalizeCode(field){
  // A copied code can have a single outer bidi isolate. Keep embedded
  // controls and overrides invalid. Map only decimal glyphs, never a numeric
  // value that could lose leading zeroes or accept unrelated symbols.
  const compact=field.value.replace(/[\\s\\u200e\\u200f\\u061c]/g,'')
   .replace(/^[\\u2066-\\u2068](.*)\\u2069$/,'$1')
   .replace(/[\\u2010\\u2011]/g,'-')
   // Each of these digit blocks starts at a multiple of 16.
   .replace(/[\\u0660-\\u0669\\u06f0-\\u06f9\\uff10-\\uff19]/g,d=>String(d.charCodeAt(0)%16));
  if(!/^[0-9]+(?:-[0-9]+)*$/.test(compact))return;
  const digits=compact.replaceAll('-','');
  if(/^[0-9]{6,8}$/.test(digits)&&digits!==field.value)field.value=digits;
 }
 // Autofill and IMEs can commit without a final non-composing input event.
 for(const event of ['input','change','compositionend'])el('code-form')?.addEventListener(event,e=>{
  if(e.target.name==='code'&&!e.isComposing)normalizeCode(e.target);
 });
 // Silent autofill may skip all three events. Default button activation
 // (including Enter) precedes native pattern validation and submit.
 el('verify-code')?.addEventListener('click',()=>normalizeCode(el('code-form').elements.namedItem('code')));
 el('code-form')?.addEventListener('submit',e=>submitField(e,'code',async(code,release)=>{
  if(!challengeContext)return;
  const receipt=await emailAction('/auth/verify',{code,challengeContext});
  if(!receipt)return;
  challengeContext='';
  el('code-form').querySelector('[name=code]').value='';
  await changedAccount(receipt,'authenticated',release);
 }));
 el('resend')?.addEventListener('click',()=>{if(resendClock()>=resendAt)void cookieWork(send);});
 async function loadProviders(){
  const retry=el('retry-providers'),status=el('oauth-status');
  retry.hidden=true;
  status.textContent=oauthLabels.checking;
  let available;
  try{
   available=await timedCall('/auth/providers',{},15000);
  }
  catch{/* Email remains usable even if provider discovery stalls. */}
  for(const provider of ['google','apple']){
   oauthProviders[provider]=available?.[provider]===true;
   el('oauth-'+provider+'-state').textContent=oauthProviders[provider]?'':available?.[provider]===false?oauthLabels.pending:oauthLabels.unknown;
  }
  // A confirmed provider can start sign-in while the other is being rechecked.
  // Never replace that action's feedback with a late discovery result.
  retry.hidden=typeof available?.google==='boolean'&&typeof available?.apple==='boolean';
  if(status.textContent===oauthLabels.checking){
   status.textContent=retry.hidden||oauthProviders.google||oauthProviders.apple?oauthLabels.ready:oauthLabels.discoveryFailed;
  }
  controls();
 }
 for(const provider of ['google','apple'])el('oauth-'+provider)?.addEventListener('click',()=>{
  if(!oauthProviders[provider])return;
  activeWork?.cancelRead?.();
  void cookieWork(async release=>{
   const status=el('oauth-status');
   status.textContent='';
   try{
    const r=await timedCall('/auth/oauth/start',{provider,returnTo:target,english:${english}},15000);
    const destination=new URL(r.url);
    if(destination.protocol!=='https:')throw new Error('Invalid sign-in destination');
    try{sessionStorage.setItem('${oauthLanguageKey}','${lang}');}catch{/* Optional preference. */}
    await release?.();
    if(!retired)location.assign(destination.href);
   }catch(error){
    status.textContent=error.status===429?labels.limited:error.status===503?labels.unavailable:oauthLabels.failed;
    status.scrollIntoView({block:'nearest'});
   }
  });
 });
 el('switch-email')?.addEventListener('click',()=>{
  rememberRequest();
  if(!incoming)setRecovery(true);
  challengeContext='';
  el('code-form').hidden=true;
  el('code-form').querySelector('[name=code]').value='';
  el('code-message').textContent='';
  el('email-form').hidden=false;
  el('email-form').querySelector('[name=email]').focus();
 });
 // A different tab can own both cookies. Keep only a non-sensitive flag
 // on this sign-in page and its language link, never on the app destination.
 function setRecovery(active,panel=false,entryOnly=false){
  const search=new URLSearchParams(location.search);
  const link=el('signin-language');
  function flags(params){
   if(active)params.set('fresh','1');
   else params.delete('fresh');
   if(entryOnly)params.set('entry','1');
   else params.delete('entry');
   if(panel)params.set('panel','1');
   else params.delete('panel');
  }
  if(link?.href){
   const next=new URL(link.href);
   flags(next.searchParams);
   link.href=next.href;
  }
  // A restored document must not clear a later panel needed by Forward.
  if(!panel&&search.has('panel')&&panelOwner){
   try{
    if(sessionStorage.getItem(panelKey)===panelOwner){
     sessionStorage.removeItem(panelKey);
     sessionStorage.removeItem(panelViewKey);
    }
   }catch{/* Storage is optional. */}
  }
  pendingRecovery=undefined;
  if(active===(search.get('fresh')==='1')&&entryOnly===(search.get('entry')==='1')&&panel===(search.get('panel')==='1')&&!search.has('oauth_error'))return;
  search.delete('oauth_error');
  flags(search);
  const query=search.toString();
  const suffix=query?'?'+query:'';
  try{
   history.replaceState({dcSignInEntry:true},'',location.pathname+suffix);
   if(location.search===suffix)return;
  }catch{/* Keep the flags locally if history rejected the update. */}
  pendingRecovery={fresh:active,entry:entryOnly,panel};
 }
 let pendingRegistration=null;
 function clearAccountPanel(){
  // Back can restore a panel after a later visit requested a code.
  // Leave that request for Forward and keep this form separate through
  // both the expired-session notice and the return to email entry.
  const preserveCode=(recoveryFlag('panel')||recoveryFlag('entry'))&&!!readResumeId();
  setRecovery(true,false,preserveCode);
  if(!preserveCode)rememberRequest();
  resetAccountFields();
 }
 function resetAccountFields(){
  panelOwner=incoming=registrationContext='';
  pendingRegistration=null;
  canRegister=linkingReady=false;
  el('new-form').elements.namedItem('confirmed').checked=false;
  el('link-form').elements.namedItem('confirmed').checked=false;
  el('registration-email').textContent='';
  el('existing-email').textContent='';
  el('destination-email').textContent='';
  el('account').hidden=el('review').hidden=el('restart').hidden=true;
 }
 // Only a failed check of a specific email request can keep its retry
 // screen across Back. No address, code or verification context is needed.
 let failedResumeId='';
 function showFreshSignIn(entryOnly=false){
  failedResumeId='';
  // A later history entry may still need its own recovery marker. Keep
  // this form separate on reload and language change until it gets a code.
  if(entryOnly){
   setRecovery(true,false,true);
   resetAccountFields();
  }else clearAccountPanel();
  email=challengeContext=challengeMarker=interruptedPath='';
  el('return-signin').hidden=true;
  el('retry-signin').hidden=true;
  el('code-form').querySelector('[name=code]').value='';
  el('code-form').hidden=true;
  el('social-signin').hidden=false;
  el('intro').hidden=false;
  el('email-form').hidden=false;
  const field=el('email-form').querySelector('[name=email]');
  field.value='';
  field.focus();
 }
 el('return-signin')?.addEventListener('click',()=>{
  message.textContent='';
  const stored=failedResumeId&&readResumeId();
  showFreshSignIn(!!stored&&stored!==failedResumeId);
 });
 function offerFreshSignIn(text){
  // The replacement session may still be in use. Do not sign it out or read it.
  clearAccountPanel();
  email=challengeContext=challengeMarker=interruptedPath='';
  emailForm.querySelector('[name=email]').value='';
  el('code-form').querySelector('[name=code]').value='';
  el('code-form').hidden=el('retry-signin').hidden=true;
  el('social-signin').hidden=true;
  message.textContent=text;
  const back=el('return-signin');
  back.hidden=false;
  back.scrollIntoView({block:'center'});
 }
 function offerRegistrationCheck(){
  const retry=el('retry-signin');
  message.textContent=pendingRegistration.link?labels.linkUnknown:labels.registrationUnknown;
  retry.textContent=pendingRegistration.link?labels.checkLink:labels.checkRegistration;
  retry.hidden=false;
  retry.scrollIntoView({block:'center'});
 }
 async function checkRegistration(){
  const {context,link}=pendingRegistration;
  el('retry-signin').hidden=true;
  let session;
  try{
   session=await timedCall('/auth/status',{registrationContext:context},20000);
   if(session?.registrationMatched!==true||!confirmedSession(session)||
      (!session.linked&&session.canRegister&&!hasEmail(session))||
      (!session.linked&&(link||session.canRegister)&&session.registrationContext!==context)){
    offerRegistrationCheck();return;
   }
  }catch(error){
   if(retired)return;
   if(error.status===403)throw error;
   if(error.status!==401&&error.status!==412){offerRegistrationCheck();return;}
   pendingRegistration=null;
   if(error.status===412)offerFreshSignIn(link?labels.mismatch:labels.registrationMismatch);
   else{
    showFreshSignIn();
    message.textContent=labels.session;
    message.scrollIntoView({block:'nearest'});
   }
   return;
  }
  pendingRegistration=null;
  if(session.linked)await changedAccount(session,'linked');
  else await account(session);
 }
 el('new-form')?.addEventListener('submit',e=>{
  e.preventDefault();
  const consent=e.target.elements.namedItem('confirmed');
  if(!canRegister||!consent.checked)return;
  void work(async()=>{
   try{
    const receipt=await timedCall('/auth/register',{confirmed:true,registrationContext},20000);
    await changedAccount(receipt,'linked');
   }catch(error){
    consent.checked=false;
    if(error.status===401||error.status===412||!error.status||error.status>=500){
     const offer=registrationContext;
     canRegister=false;
     registrationContext='';
     el('registration-email').textContent='';
     el('account').hidden=true;
     if(error.status===412)offerFreshSignIn(labels.registrationChanged);
     else if(error.status===401)offerFreshSignIn(labels.session);
     else{
      pendingRegistration={context:offer,link:false};
      offerRegistrationCheck();
     }
    }else if(error.status===409){
     message.textContent=labels.accountNote;
     el('account-title').focus();
    }else throw error;
   }
  });
 });
 el('start')?.addEventListener('click',()=>void work(async()=>{
  if(!registrationContext){offerFreshSignIn(labels.mismatch);return;}
  let r;
  try{r=await timedCall('/auth/link/start',{registrationContext},20000);}
  catch(error){
   if(error.status===401||error.status===412){
    offerFreshSignIn(error.status===401?labels.session:labels.mismatch);
    return;
   }
   throw error;
  }
  if(!r.handoffUrl)throw Object.assign(new Error(),{status:503});
  const handoff=new URL(r.handoffUrl);
  handoff.searchParams.set('lang','${lang}');location.assign(handoff.href);
 }));
 el('link-form')?.addEventListener('submit',e=>{
  e.preventDefault();
  const consent=e.target.elements.namedItem('confirmed');
  if(el('review').hidden||!consent.checked||!incoming)return;
  void work(async()=>{
   const context=registrationContext;
   try{
    const receipt=await timedCall('/auth/link',{proof:incoming,confirmed:true},20000);
    await changedAccount(receipt,'linked');
    incoming='';
   }catch(error){
    if(retired)return;
    consent.checked=false;
    if(error.status&&error.status<500)throw error;
    // The one-use proof may already be consumed. Clear the review
    // and check only the original session on an explicit request.
    resetAccountFields();
    if(!context){offerFreshSignIn(labels.linkUnknown);return;}
    pendingRegistration={context,link:true};
    offerRegistrationCheck();
   }
  });
 });
 // An accepted code replaces the session even when linking is still pending.
 // Ordinary startup reads never signal a change.
 async function changedAccount(receipt,field,release){
  if(receipt?.[field]!==true)throw new Error('Account change not confirmed');
  if(field==='authenticated'){rememberRequest();setRecovery(false);}
  notifySessionChange('${sessionChangedSignal}');
  // Finish this tab's marker cleanup and signal the confirmed change
  // before yielding. A later page may own a different code by the
  // time IndexedDB finishes releasing the lease. account checks retired.
  if(release)await release();
  await account(receipt);
 }
 ${sessionNotifier}
 async function logout({release,revokeOnly=false,destination='/auth/signin?lang=${lang}&return_to='+encodeURIComponent(target),switchEmail=false}={}){
  // A dropped reply cannot confirm sign-out. Only the user may retry.
  let receipt;
  if(switchEmail&&!registrationContext){offerFreshSignIn(labels.mismatch);return;}
  try{receipt=await timedCall(revokeOnly?'/auth/revoke-session':'/auth/logout',switchEmail?{registrationContext}:{logoutContext},20000);}
  catch(error){
   if(revokeOnly&&error.status===409){
    serverLogout.hidden=true;
    message.textContent=labels.logoutPending;
    message.scrollIntoView({block:'nearest'});
    return;
   }
   if(error.status===412){
    if(switchEmail){offerFreshSignIn(labels.mismatch);return;}
    serverLogout.hidden=true;
    el('logout').hidden=true;
    message.textContent=labels.logoutChanged;
    message.scrollIntoView({block:'nearest'});
    return;
   }
   // A network or HTTP error leaves the session state unknown.
  }
  if(receipt?.signedOut!==true){
   message.textContent=labels.logoutInterrupted;
   message.scrollIntoView({block:'nearest'});
   return;
  }
  rememberRequest();
  notifySessionChange('${signoutSignal}');
  incoming='';
  await release?.();
  if(!retired)location.assign(switchEmail||revokeOnly?destination+'&fresh=1':destination);
 }
 el('account-signout')?.addEventListener('click',()=>void cookieWork(release=>logout({release,switchEmail:true})));
 // A failed lease lookup never authorizes cookie writes or an automatic retry.
 serverLogout?.addEventListener('click',()=>{
  if(!serverLogout.hidden)void work(()=>logout({revokeOnly:true}));
 });
 el('logout')?.addEventListener('click',()=>void cookieWork(
  release=>logout({release,destination:target}),
  ()=>logout({revokeOnly:true})
 ));
 // A rejected request may predate another tab's login. Restart locally
 // unless this panel has its own session to revoke.
 el('restart')?.addEventListener('click',()=>void (registrationContext?cookieWork(release=>logout({release,switchEmail:true})):work(showFreshSignIn)));
 async function resumeCode(notice=''){
  const fresh=()=>{
   showFreshSignIn();
   if(notice){message.textContent=notice;message.scrollIntoView({block:'nearest'});}
  };
  const resumeId=readResumeId();
  if(!resumeId){fresh();return;}
  if(failedResumeId&&failedResumeId!==resumeId){showFreshSignIn(true);return;}
  failedResumeId='';
  const retry=el('retry-signin'),back=el('return-signin');
  retry.hidden=back.hidden=el('email-form').hidden=true;
  // A second history traversal can freeze this document before the
  // first recheck finishes. Only the scoped read may be abandoned.
  const task=activeWork,controller=new AbortController();
  task.cancelResume=()=>{
   activeWork=null;
   controller.abort();
   return resumeId;
  };
  // A newer form may have taken ownership while the response was in
  // flight. Neither an expired reply nor a success may replace its marker.
  const current=()=>{
   if(activeWork!==task)return false;
   const stored=readResumeId();
   if(stored===resumeId)return true;
   showFreshSignIn(!!stored);
   return false;
  };
  let pending;
  try{
   pending=await timedCall('/auth/pending',{resumeId},20000,controller);
   if(!current())return;
   if(pending?.pending===false){fresh();return;}
   // An incomplete read is retryable. Keep the tab marker until the
   // gateway confirms expiry or another request.
   if(pending?.pending!==true||!validMarker(pending.resumeId))throw new Error();
   if(pending.resumeId!==resumeId){fresh();return;}
   if(!confirmedPending(pending))throw new Error();
  }catch{
   if(!current())return;
   failedResumeId=resumeId;
   message.textContent=notice?notice+' '+labels.failed:labels.failed;
   retry.hidden=back.hidden=false;
   retry.scrollIntoView({block:'center'});
   return;
  }finally{delete task.cancelResume;}
  email=pending.email;
  restoreResend(pending);
  showCode(pending.challengeContext,notice?notice+' '+labels.pending:labels.pending,resumeId);
 }
 async function resumeAccount(){
  // Never fall back to an unscoped session read for a restored account panel.
  incoming='';
  setRecovery(false,true);
  el('email-form').hidden=el('social-signin').hidden=el('retry-signin').hidden=true;
  let accountViewId;
  try{accountViewId=sessionStorage.getItem(panelKey);}catch{/* Require fresh sign-in below. */}
  if(!validMarker(accountViewId)){offerFreshSignIn(labels.mismatch);return;}
  panelOwner=accountViewId;
  let session;
  try{
   session=await timedCall('/auth/status',{accountViewId},20000);
   if(!confirmedSession(session)||!hasEmail(session)||session.accountViewId!==accountViewId)throw new Error();
  }catch(error){
   if(error.status===401||error.status===412){offerFreshSignIn(error.status===401?labels.session:labels.mismatch);return;}
   el('retry-signin').hidden=false;
   el('return-signin').hidden=false;
   throw error;
  }
  el('return-signin').hidden=true;
  await account(session);
 }
 async function restoreSignIn(){
  if(!interruptedPath&&recovering()){await resumeCode();return;}
  if(!interruptedPath&&recoveryFlag('panel')){await resumeAccount();return;}
  const retry=el('retry-signin');
  retry.hidden=el('return-signin').hidden=true;
  const controller=new AbortController();
  // Bound both startup reads, including the response bodies. Never replay a sign-in action.
  const timer=setTimeout(()=>controller.abort(),20000);
  const action=interruptedPath;
  // Only an ordinary startup read can yield to explicit email or provider sign-in.
  // Leave verification, recovery, linking and all cookie writes serialized.
  const task=activeWork;
  if(!action&&!incoming){
   task.cancelRead=()=>{
    activeWork=null;
    clearTimeout(timer);
    controller.abort();
   };
   controls();
  }
  const requestedEmail=email.trim().toLowerCase();
  // Neither sending a code nor a rejected stale challenge (412) can
  // sign this tab in. Another session may even have the same email.
  const pendingOnly=action==='/auth/send'||action==='/auth/pending';
  // A failed verify may never have reached the server. An unconsumed
  // request belongs to this form even if another tab already signed in.
  const checkingCode=action==='/auth/verify'&&!!challengeMarker;
  let session,pending;
  try{
   if(checkingCode){
    pending=await call('/auth/pending',{resumeId:challengeMarker,email:requestedEmail},controller.signal);
    if(pending?.pending!==false&&(!confirmedPending(pending)||pending.resumeId!==challengeMarker||pending.email!==requestedEmail)){
     throw new Error('Unconfirmed verification status');
    }
   }
   if(!pendingOnly&&!pending?.pending){
    try{
     session=await call('/auth/status',{},controller.signal);
     if(!confirmedSession(session)||!hasEmail(session))throw new Error('Unconfirmed session');
    }catch(error){
     if(error.status!==401)throw error;
     if(incoming)message.textContent=labels.session;
    }
   }
   if(activeWork!==task)return;
   if(!session&&!checkingCode){
    pending=await call('/auth/pending',pendingOnly?{email:requestedEmail}:{},controller.signal);
    if(pending?.pending!==false&&!confirmedPending(pending)){
     throw new Error('Unconfirmed code status');
    }
   }
  }catch(error){
   if(activeWork!==task)return;
   // A retry of the initial read would now clear the user's entry.
   if(!action&&recovering())return;
   // If the pending-code check is also unavailable, allow an explicit
   // local restart. An uncertain verification or link must still be resolved.
   if(pendingOnly&&!incoming)el('return-signin').hidden=false;
   retry.hidden=false;
   retry.scrollIntoView({block:'center'});
   throw error;
  }finally{clearTimeout(timer);delete task.cancelRead;}
  if(activeWork!==task)return;
  interruptedPath='';
  // Autofill or typing may have started while reading the shared session
  // or challenge. Keep this tab on the entered address in either case.
  const restoredEmail=session?.email??(pending?.pending?pending.email:'');
  if(!action&&restoredEmail){
   const entered=el('email-form').querySelector('[name=email]').value.trim().toLowerCase();
   if(!entered&&recovering())return; // Edited and then cleared during this read.
   if(entered&&entered!==restoredEmail.trim().toLowerCase()){
    rememberRequest();
    if(!incoming)setRecovery(true);
    feedback(session?labels.otherSession:labels.otherPending);
    message.scrollIntoView({block:'nearest'});
    return;
   }
  }
  if(session){
   if(action&&session.email!==requestedEmail){
    offerFreshSignIn(labels.mismatch);
    return;
   }
   if(action==='/auth/verify')await changedAccount(session,'authenticated');
   else await account(session);
   return;
  }
  if(pending?.pending===true&&(!action||pending.email===requestedEmail)){
   email=pending.email;restoreResend(pending);showCode(pending.challengeContext,action?labels.pending:labels.sent,pending.resumeId);
  }else if(action){
   const field=el('email-form').querySelector('[name=email]');
   el('email-form').hidden=false;
   field.value=email;field.focus();
   message.textContent=labels.noCode;
  }
 }
 // Reload has no link click and may follow a silent password-manager edit.
 // Only an empty, visible form can opt into ordinary startup on reload.
 // A missing pagehide or unavailable tab storage must not select another
 // tab's account. Never store the address, even for one navigation.
 function freshEntryReason(){
  const key='dc-empty-signin-v1';
  let empty=false;
  try{
   const previous=sessionStorage.getItem(key);
   sessionStorage.removeItem(key);
   empty=previous==='1';
  }catch{/* No confirmed empty form. */}
  // A page restored from memory skips initializeSignIn. Clear private
  // fields before the browser freezes it, without changing tab storage
  // for the next document or interrupting a submitted cookie operation.
  let cachedResumeId='';
  globalThis.addEventListener?.('pagehide',event=>{
   if(event.persisted){
    activeWork?.cancelRead?.();
    activeWork?.cancelLookup?.();
    const rechecking=activeWork?.cancelResume?.();
    if(activeWork)retired=true;
    const code=el('code-form');
    cachedResumeId=rechecking||(!retired&&!code.hidden&&recovering()?challengeMarker:'');
    resetAccountFields();
    email=challengeContext=challengeMarker=interruptedPath='';
    emailForm.querySelector('[name=email]').value='';
    code.querySelector('[name=code]').value='';
    message.textContent=el('code-message').textContent='';
    emailForm.hidden=code.hidden=existingCode.hidden=true;
    return;
   }
   try{
    if(!emailForm.hidden&&!emailForm.querySelector('[name=email]').value.trim())sessionStorage.setItem(key,'1');
    else sessionStorage.removeItem(key);
   }catch{/* Storage is optional. */}
  });
  globalThis.addEventListener?.('pageshow',event=>{
   if(!event.persisted)return;
   // Recheck only this document's own code. Never replay a send,
   // verification, registration or account link after traversal.
   const stored=readResumeId();
   const resume=cachedResumeId&&cachedResumeId===stored;
   cachedResumeId='';
   if(retired){
    // Leave any in-flight action to finish under its original lock.
    // Replace the frozen document without retrying that action.
    location.replace('/auth/signin?lang=${lang}&return_to='+encodeURIComponent(target)+'&fresh=1'+(stored?'&entry=1':''));
    return;
   }
   // The read already failed. Let the user decide when to retry,
   // without polling while offline or switching to a newer request.
   if(failedResumeId&&failedResumeId===stored){
    message.textContent=labels.failed;
    controls();
    return;
   }
   if(resume)void work(()=>resumeCode());
   else{showFreshSignIn(!!stored);controls();}
  });
  // A rebuilt document can have history state but no navigation timing.
  // Mark plain forms too, before any input or silent autofill. Request
  // and panel tags replace this flag when their identity is known.
  let seen=false,blocked=false;
  try{
   const state=history.state;
   seen=!!(state?.dcSignInEntry||state?.dcEmailView||state?.dcPanelView);
   if(!seen){
    history.replaceState({...state,dcSignInEntry:true},'');
    // Without a usable entry marker or timing, a new visit and a
    // rebuilt form are indistinguishable. Require explicit sign-in.
    blocked=!history.state?.dcSignInEntry;
   }
  }catch{blocked=true;}
  // Some webviews only expose the numeric Navigation Timing API.
  // A blocked timing read must not stop sign-in or assume a new visit.
  let type;
  try{type=globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.type;}
  catch{blocked=true;}
  if(!type){
   try{
    const legacy=globalThis.performance?.navigation?.type;
    if(legacy===2)type='back_forward';
    else if(legacy===1)type='reload';
    else if(legacy===0)type='navigate';
   }catch{blocked=true;}
   if(!type&&(blocked||seen))return 'history';
  }
  // Back/Forward can rebuild an older form before the browser restores
  // its fields. The empty flag belongs to the page just left, which may
  // be a different sign-in entry. Only trust it on a direct reload.
  if(type==='back_forward')return 'history';
  return !empty&&type==='reload'?'reload':null;
 }
 function initializeSignIn(){
  const freshEntry=freshEntryReason();
  const issue=new URLSearchParams(location.search).get('oauth_error');
  // A blocked history write can leave oauth_error on an older URL.
  // Back must not consume the language choice of a later provider attempt.
  const restoredError=issue&&freshEntry==='history';
  // After email verification retires the provider cookie, the callback
  // has no locale. Restore only this tab's language, never its old destination.
  if(issue&&!restoredError){
   try{
    const previous=sessionStorage.getItem('${oauthLanguageKey}');
    sessionStorage.removeItem('${oauthLanguageKey}');
    if(issue==='missing'&&previous==='en'&&'${lang}'!=='en'){
     location.replace('/auth/signin?lang=en&oauth_error=failed');
     return;
    }
   }catch{/* The default error page remains usable without storage. */}
  }
  el('retry-signin').addEventListener('click',()=>void work(pendingRegistration?checkRegistration:restoreSignIn));
  // Only retry discovery. Preserve the current email challenge and any typed digits.
  const retryProviders=el('retry-providers');
  retryProviders.addEventListener('click',()=>{
   if(!retryProviders.hidden&&!retryProviders.disabled)void loadProviders();
  });
  void loadProviders();
  setInterval(tick,1000);
  // A canceled or failed provider flow did not sign this tab in.
  // Resume only its own email request, never a shared session.
  if(freshEntry==='history'&&recoveryFlag('panel')&&
     !matchesView(panelViewKey,'dcPanelView')){
   showFreshSignIn(!!readResumeId());
   return;
  }
  if(restoredError&&!matchesView(viewKey,'dcEmailView')){
   showFreshSignIn(!!readResumeId());
   message.textContent=issue==='cancelled'?oauthLabels.cancelled:oauthLabels.failed;
   return;
  }
  if(recovering()&&(recoveryFlag('entry')||
     (freshEntry==='history'&&readResumeId()&&!matchesView(viewKey,'dcEmailView')))){
   showFreshSignIn(true);
   return;
  }
  if(issue||recovering()){
   setRecovery(true);
   incoming='';
  }
  if(freshEntry&&!issue&&!incoming&&!recovering()&&!recoveryFlag('panel')){
   // A rebuilt form may predate the code sent from another history entry.
   // Preserve the tab marker for Forward without reading that code here.
   showFreshSignIn(freshEntry==='history'&&!!readResumeId());
   return;
  }
  if(issue)void work(()=>resumeCode(issue==='cancelled'?oauthLabels.cancelled:oauthLabels.failed));
  else void work(restoreSignIn);
 }
 if(el('retry-signin'))initializeSignIn();
 </script></body></html>`;
 return new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':`default-src 'none'; img-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,'X-Content-Type-Options':'nosniff'}});
}
