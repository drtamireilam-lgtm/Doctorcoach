const common={tracked:true,framing:true,unobstructed:true,cameraStable:true};
const standing={kneesLocked:true,hipsExtended:true,torsoUpright:true,feetStill:true,setupReady:true};
const benchTop={elbowsLocked:true,feetStill:true,setupReady:true};
const deadTop={kneesLocked:true,hipsExtended:true,shouldersBehind:true};
const bottom={contact:true,bottomPosition:true};
export function makeTrace(lift,variant='positive'){
 let i=0;const frames=[];const hold=(y,n,flags={})=>{for(let m=0;m<n;m++)frames.push({t:Math.round(i++*1000/30)/1000,barY:y,...common,...flags});};
 const move=(a,b,n,flags={})=>{for(let m=1;m<=n;m++)hold(a+(b-a)*m/n,1,flags);};
 if(lift==='bench'){
  hold(.25,18,benchTop);move(.25,.48,18);hold(.48,18,variant==='no-contact'?{}:bottom);move(.48,.25,20);hold(.25,18,benchTop);
 }else if(lift==='squat'){
  hold(.28,18,standing);move(.28,.55,20);hold(.55,4);move(.55,.28,20);hold(.28,20,variant==='missing-knee'?{...standing,kneesLocked:undefined}:standing);
 }else if(lift==='deadlift'){
  hold(.66,18,{floor:true});if(variant==='no-lift'){hold(.66,60,{floor:true});return frames;}
  move(.66,.25,24);hold(.25,20,variant==='missing-knee'?{hipsExtended:true,shouldersBehind:true}:deadTop);move(.25,.66,18);
 }else throw Error('Unknown lift');
 return frames;
}
export const fixtureCases=[
 {id:'bench-positive',lift:'bench',variant:'positive',expected:['Start','Press','Rack']},
 {id:'bench-no-contact',lift:'bench',variant:'no-contact',expected:['Start','Rack']},
 {id:'squat-positive',lift:'squat',variant:'positive',expected:['Squat','Rack']},
 {id:'squat-missing-knee',lift:'squat',variant:'missing-knee',expected:['Squat']},
 {id:'deadlift-positive',lift:'deadlift',variant:'positive',expected:['Down']},
 {id:'deadlift-no-lift',lift:'deadlift',variant:'no-lift',expected:[]},
 {id:'deadlift-missing-knee',lift:'deadlift',variant:'missing-knee',expected:[]},
];
