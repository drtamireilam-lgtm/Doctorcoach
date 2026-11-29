export function syntheticRepFusion(lift='squat',{occlusion=true,continuous=false}={}){
 const cycle=continuous?(lift==='deadlift'?[65,85,110,138,165,140,115,85]:[165,140,110,65,105,140]):lift==='deadlift'?[65,65,80,110,140,165,165,165,145,115,80,65,65]:[165,165,150,125,95,65,70,100,135,165,165,165,165];
 const values=continuous?(lift==='deadlift'?[65,...cycle,...cycle,65,85,110,138,165,165,165]:[...cycle,...cycle,...cycle,165,165,165]):[...cycle,...cycle,...cycle],poseSamples=[],frames=[];
 const pt=(x,y)=>({x,y,visibility:.95,presence:.95});
 for(const [i,value] of values.entries()){
  const bend=(165-value)/100,points=Array(33).fill(null);
  for(const [side,indices] of [['left',[11,23,25,27,13,15]],['right',[12,24,26,28,14,16]]]){
   const shift=side==='left'?0:.08,[shoulder,hip,knee,ankle,elbow,wrist]=indices;
   points[shoulder]=pt(.4+shift,.25+bend*.08);points[hip]=pt(.4+shift,.48+(lift==='bench'?0:bend*.10));points[knee]=pt(.42+shift,.66);points[ankle]=pt(.4+shift,.86);points[elbow]=pt(.44+shift,.31);points[wrist]=pt(.44+shift,.25+bend*.12);
  }
  poseSamples.push({t:i/5,status:'measured',personCount:1,points,angles:{leftKnee:value,rightKnee:value,leftHip:value,rightHip:value,leftElbow:value,rightElbow:value}});
 }
 const span=cycle.length/5;
 const gapFrom=continuous?(lift==='deadlift'?span+.46:span+.38):lift==='deadlift'?span+.43:span+.78,gapTo=continuous?(lift==='deadlift'?span+.60:span+.66):lift==='deadlift'?span+.67:span+1.22;
 for(let i=0;i<values.length*6-5;i++){
  const t=i/30,index=Math.floor(i/6),fraction=(i%6)/6,value=values[index]+((values[index+1]??values[index])-values[index])*fraction;
  const hidden=occlusion&&(t>=gapFrom&&t<gapTo||t>=2*span-.03),barY=.25+(165-value)*.0035;
  frames.push({t,tracked:!hidden,metricEligible:!hidden,barY:hidden?null:barY,x:hidden?null:.4,
   breakBefore:!hidden&&frames.at(-1)?.tracked===false,recovered:!hidden&&frames.at(-1)?.tracked===false});
 }
 return {frames,poseSamples,source:'synthetic',poseSource:'synthetic',lift,width:320,height:480};
}

export function syntheticDualSideExample(lift='squat'){
 const a=syntheticRepFusion(lift);
 for(const s of a.poseSamples){
  const side=s.t>=2.6&&s.t<5.2?'left':s.t>=5.2?'right':null;
  if(!side)continue;
  const ids=side==='left'?[11,23,25,27,13,15]:[12,24,26,28,14,16];
  for(const i of ids)s.points[i]=null;
  for(const key of ['Knee','Hip','Elbow'])s.angles[side+key]=null;
 }
 return a;
}
