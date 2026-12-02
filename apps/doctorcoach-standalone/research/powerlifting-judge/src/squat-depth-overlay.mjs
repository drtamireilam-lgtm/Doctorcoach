// Image geometry only. Actual hip-crease and top-of-patella surface locations
// must be identified on the same visible side of a level-camera bottom frame.
const depthPoint=p=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
export function squatDepthOverlay(marks={},width,height,{confirmed=false,uncertainty=.008}={}){
 const hip=depthPoint(marks.hip)?{x:marks.hip.x,y:marks.hip.y}:null,knee=depthPoint(marks.knee)?{x:marks.knee.x,y:marks.knee.y}:null;
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return {hip:null,knee:null,differencePixels:null,difference:null,result:'indeterminate',reason:'invalid-frame'};
 const difference=hip&&knee?hip.y-knee.y:null,differencePixels=difference===null?null:Math.round(difference*height);
 const validBand=Number.isFinite(uncertainty)&&uncertainty>=.003&&uncertainty<=.1;
 const result=confirmed&&difference!==null&&validBand?(difference>uncertainty?'below':difference< -uncertainty?'above':'indeterminate'):'indeterminate';
 return {hip,knee,lineY:knee?knee.y:null,differencePixels,difference,result,reason:!confirmed||difference===null||!validBand?'insufficient-landmark-evidence':result==='indeterminate'?'boundary-uncertainty':'visible-surface-comparison'};
}
// Review only the matching decoded paused frame; never present stale landmarks
// on successive moving frames. Times remain scoped to the currently loaded file.
export function matchingDepthReview(reviews,time,tolerance=.02){
 if(!Array.isArray(reviews)||!Number.isFinite(time)||!Number.isFinite(tolerance)||tolerance<0||tolerance>.03)return null;
 return reviews.filter(r=>Number.isFinite(r?.t)&&Math.abs(r.t-time)<=tolerance).sort((a,b)=>Math.abs(a.t-time)-Math.abs(b.t-time))[0]??null;
}
export function squatBottomTimes(rows){
 if(!Array.isArray(rows))return [];
 return [...new Set(rows.filter(r=>r?.kind==='pose-cycle-candidate'&&Number.isFinite(r.bottomAt)&&r.bottomAt>=0).map(r=>r.bottomAt))].sort((a,b)=>a-b);
}

// Explicitly opt-in playback of manual keyframes. This is interpolation, not tracking
// or evidence of legal depth. Never extrapolate, bridge long gaps or create a verdict.
export function interpolatedDepthMarks(reviews,time,maxGap=.6){
 if(!Array.isArray(reviews)||!Number.isFinite(time)||!Number.isFinite(maxGap)||maxGap<=0||maxGap>.6)return null;
 const rows=reviews.filter(r=>Number.isFinite(r?.t)&&depthPoint(r.marks?.hip)&&depthPoint(r.marks?.knee)).slice().sort((a,b)=>a.t-b.t);
 const exact=rows.find(r=>Math.abs(r.t-time)<=.02);
 if(exact)return {marks:exact.marks,interpolated:false};
 const before=rows.filter(r=>r.t<time).at(-1),after=rows.find(r=>r.t>time);
 if(!before||!after||after.t-before.t>maxGap)return null;
 const f=(time-before.t)/(after.t-before.t),mix=(a,b)=>({x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f});
 return {marks:{hip:mix(before.marks.hip,after.marks.hip),knee:mix(before.marks.knee,after.marks.knee)},interpolated:true};
}
