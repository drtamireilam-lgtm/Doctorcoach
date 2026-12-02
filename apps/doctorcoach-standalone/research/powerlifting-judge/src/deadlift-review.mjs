// IPF March 2026 section 4.3: side-view projection of the anterior deltoid
// relative to the bar. Manual surface marks are not anatomical pose estimates.
const dlPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
export function assessDeadliftShoulder(marks={},evidence={},uncertainty=.012){
 const valid=Number.isFinite(uncertainty)&&uncertainty>=.003&&uncertainty<=.1;
 const direction=evidence.facing==='right'?1:evidence.facing==='left'?-1:0;
 const delta=direction&&dlPoint(marks.bar)&&dlPoint(marks.deltoid)?direction*(marks.bar.x-marks.deltoid.x):null;
 const confirmed=valid&&evidence.finish===true&&evidence.sideLevel===true&&evidence.visible===true&&delta!==null;
 return {state:!confirmed?'unknown':delta>uncertainty?'pass':delta< -uncertainty?'fail':'unknown',difference:delta,confirmed,uncertainty,source:'manual-surface-marks',officialJudgment:null};
}
// Image-plane lowering observation, NOT physical platform contact, grip control,
// command compliance, or a ruling. Use only a verified continuous bar track.
export function observeDeadliftReturn(samples,candidate,{maxGap=.25,travel=.05,returnBand=.02}={}){
 const none=reason=>({status:'unknown',reason,duration:null,officialJudgment:null});
 if(!Array.isArray(samples)||!candidate||!['pose-ascent-candidate','deadlift-reviewed-ascent','pose-cycle-candidate'].includes(candidate.kind)||!Number.isFinite(maxGap)||maxGap<=0||maxGap>.25||!Number.isFinite(travel)||travel<.03||travel>.2||!Number.isFinite(returnBand)||returnBand<.005||returnBand>.03)return none('missing-ascent');
 const start=candidate.bottomAt,finish=candidate.ascentEnd;
 if(!Number.isFinite(start)||!Number.isFinite(finish)||start<0||finish<=start||finish-start>20)return none('missing-ascent');
 const span=samples.filter(s=>Number.isFinite(s?.t)&&s.t>=start-.08&&s.t<=finish+10);
 if(span.length<5||Math.abs(span[0].t-start)>maxGap)return none('missing-start');
 const eligible=s=>s?.tracked===true&&s.metricEligible===true&&Number.isFinite(s.barY)&&s.barY>=0&&s.barY<=1;
 const run=[];
 for(const s of span){
  const prev=run.at(-1);
  if(!eligible(s)||prev&&(s.t<=prev.t||s.t-prev.t>maxGap+1e-9||s.breakBefore||s.manualCheckpoint))break;
  run.push(s);
 }
 let top=-1;
 for(let i=0;i<run.length;i++)if(run[i].t>=finish-.45&&run[i].t<=finish+.45&&(top<0||run[i].barY<run[top].barY))top=i;
 if(top<1||run[0].barY-run[top].barY<travel)return none('no-bracketed-return');
 const end=run.findIndex((s,i)=>i>top&&s.barY>=run[0].barY-returnBand);
 if(end<=top)return none('no-bracketed-return');
 const segment=run.slice(0,end+1);
 // A small final settling of the bar is not evaluated as a foul. Report only
 // the sampled return span; there is no automatic Down or control decision.
 return {status:'observed',start:run[0].t,top:run[top].t,end:run[end].t,duration:Math.round((run[end].t-run[top].t)*1000)/1000,sampleCount:segment.length,source:'sampled-image-bar-return',officialJudgment:null};
}
