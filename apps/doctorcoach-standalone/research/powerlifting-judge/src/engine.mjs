// Pure, causal prototype. Image coordinates are fractions of image height;
// all posture/contact flags must be independently observed, never inferred from bar stillness.
export const LIFTS=['squat','bench','deadlift'];
export const CONFIG=Object.freeze({travel:.045,still:.003,closure:.006,hold:.30,maxGap:.20,delay:.067});
const yes=(f,...keys)=>keys.every(k=>f[k]===true);
const finite=Number.isFinite;
export class AttemptEngine {
 constructor(lift,{mode='single',config={}}={}){
  if(!LIFTS.includes(lift)||!['single','reps'].includes(mode)||(mode==='reps'&&lift!=='bench'))throw Error('Invalid attempt type');
  this.lift=lift;this.mode=mode;this.cfg={...CONFIG,...config};
  if(Object.values(this.cfg).some(x=>!finite(x)||x<0)||this.cfg.maxGap<=0||this.cfg.hold<=0||this.cfg.travel<=this.cfg.closure||this.cfg.closure<=this.cfg.still)throw Error('Invalid thresholds');
  this.reset();
 }
 reset(){this.phase='setup';this.last=null;this.lastSignature=null;this.top=null;this.bottom=null;this.window=[];this.pending=null;this.events=[];this.repetition=1;this.started=false;this.closed=false;this.repPress=false;}
 event(kind,t,extra={}){const ev={kind,t,lift:this.lift,rep:this.repetition,...extra};this.events.push(ev);return ev;}
 clear(t,reason){if(this.pending){this.event('cancelled',t,{command:this.pending.command,reason});this.pending=null;}this.window=[];}
 stop(t=this.last??0,reason='stopped'){if(this.closed)return;this.clear(t,reason);this.closed=true;this.phase='ended';this.event('ended',t,{reason});}
 stable(f,condition){if(!condition){this.window=[];return false;}this.window.push({t:f.t,y:f.barY});while(this.window.length>1&&this.window[1].t<=f.t-this.cfg.hold)this.window.shift();const ys=this.window.map(p=>p.y);return f.t-this.window[0].t+1e-9>=this.cfg.hold&&Math.max(...ys)-Math.min(...ys)<=this.cfg.still;}
 arm(command,f,evidence,next){if(this.pending)return;this.pending={command,decision:f.t,due:f.t+this.cfg.delay,y:f.barY,evidence,next};this.event('candidate',f.t,{command,evidence});}
 // Revalidate on the raw current frame at the final software dispatch instant.
 qualifies(command,f){
  if(!yes(f,'tracked','framing','unobstructed','cameraStable'))return false;
  const setup=()=>this.lift==='bench'?yes(f,'elbowsLocked','setupReady'):yes(f,'kneesLocked','hipsExtended','torsoUpright','feetStill','setupReady');
  const lock=()=>this.lift==='bench'?yes(f,'elbowsLocked','feetStill'):this.lift==='squat'?yes(f,'kneesLocked','hipsExtended','torsoUpright','feetStill'):yes(f,'kneesLocked','hipsExtended','shouldersBehind');
  if(command==='Start'||command==='Squat')return setup();
  if(command==='Press')return yes(f,'contact','bottomPosition');
  if(command==='Down'||command==='Rack')return lock()&&(this.mode!=='reps'||f.endSet===true);
  return false;
 }
 step(f){
  const begin=this.events.length;
  if(this.closed)return [];
  if(!f||!finite(f.t)||f.t<0)return [];
  const signature=JSON.stringify([f.barY,...['tracked','framing','unobstructed','cameraStable','setupReady','kneesLocked','hipsExtended','torsoUpright','feetStill','elbowsLocked','contact','bottomPosition','floor','shouldersBehind','endSet'].map(k=>f[k])]);
  if(this.last!==null&&f.t<=this.last){if(f.t===this.last&&signature===this.lastSignature)return [];this.stop(this.last,f.t===this.last?'conflicting-duplicate':'out-of-order');return this.events.slice(begin);}
  this.lastSignature=signature;
  const gap=this.last!==null&&f.t-this.last>this.cfg.maxGap+1e-9;this.last=f.t;
  if(gap||!yes(f,'tracked','framing','unobstructed','cameraStable')||!finite(f.barY)||f.barY<0||f.barY>1){
   this.clear(f.t,gap?'frame-gap':'tracking-or-framing');
   if(this.phase!=='setup')this.stop(f.t,gap?'frame-gap':'tracking-or-framing');
   else this.event('withheld',f.t,{reason:gap?'frame-gap':'tracking-or-framing'});
   return this.events.slice(begin);
  }
  if(this.pending){const p=this.pending;
   if(!this.qualifies(p.command,f)||Math.abs(f.barY-p.y)>this.cfg.still){
    this.clear(f.t,'evidence-changed');
    // A cancelled Press cannot be re-issued after ascent has begun.
   }else if(f.t+1e-9>=p.due){
    this.event('command',f.t,{command:p.command,decision:p.decision,evidence:p.evidence,dispatch:f.t});
    this.pending=null;this.window=[];
    if(p.command==='Press')this.repPress=true;
    if(p.command==='Squat'||p.command==='Start')this.started=true;
    this.phase=p.next;
    if(p.command==='Rack'||p.command==='Down'){this.closed=true;this.phase='ended';}
    return this.events.slice(begin);
   }else return this.events.slice(begin);
  }
  const y=f.barY,c=this.cfg;
  if(this.phase==='setup'){
   if(this.lift==='deadlift'){
    if(this.stable(f,yes(f,'floor'))){this.bottom=y;this.phase='floor';this.window=[];}
   }else{
    const command=this.lift==='bench'?'Start':'Squat';
    if(this.stable(f,this.qualifies(command,f))){this.top=y;this.arm(command,f,['observed setup','stable bar'],'ready');}
   }
  }else if(this.phase==='ready'){
   if(y-this.top>=c.travel){this.bottom=y;this.phase='descent';this.repPress=false;this.window=[];}
  }else if(this.phase==='descent'){
   this.bottom=Math.max(this.bottom,y);
   if(this.bottom-y>c.closure){this.phase='ascent';this.window=[];if(this.lift==='bench'&&!this.repPress)this.event('withheld',f.t,{command:'Press',reason:'ascent-before-pause-confirmed'});}
   else if(this.lift==='bench'&&!this.repPress&&this.stable(f,this.qualifies('Press',f)&&this.bottom-y<=c.still)){this.arm('Press',f,['observed contact and bottom position','stable bar'],'descent');}
  }else if(this.phase==='floor'){
   if(this.bottom-y>=c.travel){this.top=y;this.phase='ascent';this.window=[];}
  }else if(this.phase==='ascent'){
   if(this.lift==='deadlift'){
    this.top=Math.min(this.top,y);
    if(y-this.top>c.closure){this.stop(f.t,'return-before-down');}
    else if(this.stable(f,this.qualifies('Down',f))){this.arm('Down',f,['observed knee and hip extension','shoulders behind','stable bar'],'ended');}
   }else{
    if(y<=this.top+c.closure){
     if(this.mode==='reps'&&f.endSet!==true){if(this.stable(f,yes(f,'elbowsLocked','feetStill'))){this.repetition++;this.phase='ready';this.top=y;this.window=[];}}
     else if(this.stable(f,this.qualifies('Rack',f))){this.arm('Rack',f,['return to top','observed stable finish'],'ended');}
    }else this.window=[];
   }
  }
  return this.events.slice(begin);
 }
}
export function replay(lift,frames,options={}){
 const engine=new AttemptEngine(lift,options);for(const frame of frames)engine.step(frame);
 if(!engine.closed)engine.stop(engine.last??0,'recording-ended');
 return {lift,mode:engine.mode,events:engine.events,commands:engine.events.filter(e=>e.kind==='command'),phase:engine.phase};
}
/** External landmarks, not inferred bone centres. y is down-positive, normalized.
 * A caller must explicitly attest a lateral, unobstructed same-side bottom frame.
 */
export function assessDepth({hip,knee,lateral,visible,sameSide,bottom,uncertainty=.008}={}){
 if(!yes({lateral,visible,sameSide,bottom},'lateral','visible','sameSide','bottom')||!finite(hip)||!finite(knee)||hip<0||hip>1||knee<0||knee>1||!finite(uncertainty)||uncertainty<.003||uncertainty>.1)return {result:'indeterminate',difference:null,reason:'insufficient-landmark-evidence'};
 const difference=hip-knee;
 return {result:difference>uncertainty?'below':difference< -uncertainty?'above':'indeterminate',difference,reason:Math.abs(difference)<=uncertainty?'boundary-uncertainty':'visible-surface-comparison'};
}
