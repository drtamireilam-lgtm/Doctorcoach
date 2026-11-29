// MediaPipe 33-point image landmarks. Geometry only: never produces official judging flags.
export const POSE_SCHEMA='dc-pose-samples-v1';
export const POSE_MODEL_SHA='59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a';
export const POSE_MIN_CONFIDENCE=.65;
export const POSE_EDGES=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,29],[29,31],[28,30],[30,32]];
const POSE_TRIPLES={leftKnee:[23,25,27],rightKnee:[24,26,28],leftHip:[11,23,25],rightHip:[12,24,26],leftElbow:[11,13,15],rightElbow:[12,14,16]};
const poseFinite=Number.isFinite;
export function usableLandmark(p,min=POSE_MIN_CONFIDENCE){
 return !!p&&poseFinite(p.x)&&poseFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&poseFinite(p.visibility)&&p.visibility>=min&&p.visibility<=1&&(p.presence==null||(poseFinite(p.presence)&&p.presence>=min&&p.presence<=1));
}
export function assessPose(poses,width,height,{min=POSE_MIN_CONFIDENCE}={}){
 const empty=(reason,count=0)=>({status:reason,personCount:count,points:[],angles:Object.fromEntries(Object.keys(POSE_TRIPLES).map(k=>[k,null])),torsoLean:null,depthProxy:null});
 if(!poseFinite(width)||!poseFinite(height)||width<16||height<16||!poseFinite(min)||min<.5||min>1)return empty('invalid');
 if(!Array.isArray(poses)||poses.length===0)return empty('no-pose');
 if(poses.length!==1)return empty('ambiguous',poses.length);
 if(!Array.isArray(poses[0])||poses[0].length!==33)return empty('invalid',1);
 const points=poses[0].map(p=>usableLandmark(p,min)?{x:p.x,y:p.y,visibility:p.visibility}:null);
 // Coordinates scaled in image pixels; this avoids distorted angle estimates on portrait video.
 const px=p=>[p.x*width,p.y*height],subtract=(a,b)=>[a[0]-b[0],a[1]-b[1]],norm=a=>Math.hypot(...a),minSegment=Math.min(width,height)*.025;
 const angle=(a,b,c)=>{
  if(!points[a]||!points[b]||!points[c])return null;
  const u=subtract(px(points[a]),px(points[b])),v=subtract(px(points[c]),px(points[b])),nu=norm(u),nv=norm(v);
  if(nu<minSegment||nv<minSegment)return null;
  return Math.round(Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/(nu*nv))))*180/Math.PI*10)/10;
 };
 const angles=Object.fromEntries(Object.entries(POSE_TRIPLES).map(([k,v])=>[k,angle(...v)]));
 let torsoLean=null;
 if([11,12,23,24].every(i=>points[i])){
  const s=[(points[11].x+points[12].x)*width/2,(points[11].y+points[12].y)*height/2],h=[(points[23].x+points[24].x)*width/2,(points[23].y+points[24].y)*height/2],d=subtract(s,h);
  if(norm(d)>=minSegment)torsoLean=Math.round(Math.atan2(Math.abs(d[0]),Math.abs(d[1]))*180/Math.PI*10)/10;
 }
 // Model hip/knee centres are not visible upper thigh/knee surfaces required for a depth ruling.
 const depthProxy={left:points[23]&&points[25]?Math.round((points[23].y-points[25].y)*1000)/10:null,right:points[24]&&points[26]?Math.round((points[24].y-points[26].y)*1000)/10:null};
 const status=Object.values(angles).some(v=>v!==null)?'measured':'low-confidence';
 return {status,personCount:1,points,angles,torsoLean,depthProxy};
}
export function validatePoseTrace(data){
 if(!data||data.schema!==POSE_SCHEMA||!poseFinite(data.width)||!poseFinite(data.height)||data.width<16||data.height<16||data.width>8192||data.height>8192||!Array.isArray(data.samples)||data.samples.length>1800)throw Error('Invalid pose trace');
 let last=-1;
 const samples=data.samples.map(s=>{
  if(!s||!poseFinite(s.t)||s.t<0||s.t<=last||!Array.isArray(s.poses)||s.poses.length>2||s.poses.some(p=>!Array.isArray(p)||p.length!==33))throw Error('Invalid pose sample');
  last=s.t;
  return {t:s.t,...assessPose(s.poses,data.width,data.height)};
 });
 return {source:'imported-unverified',width:data.width,height:data.height,samples};
}
export function summarizePose(samples){
 const statuses={measured:0,'no-pose':0,ambiguous:0,'low-confidence':0,invalid:0};
 const byAngle=Object.fromEntries(Object.keys(POSE_TRIPLES).map(k=>[k,{n:0,min:null,max:null}]));
 for(const s of samples){
  statuses[s.status]=(statuses[s.status]??0)+1;
  for(const k of Object.keys(byAngle)){const n=s.angles?.[k];if(poseFinite(n)){const a=byAngle[k];a.n++;a.min=a.min===null?n:Math.min(a.min,n);a.max=a.max===null?n:Math.max(a.max,n);}}
 }
 return {total:samples.length,statuses,byAngle};
}
