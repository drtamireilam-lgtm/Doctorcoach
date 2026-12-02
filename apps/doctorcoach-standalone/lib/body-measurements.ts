/** Historical measurements only: no targets, forecasts or assumed measurements. */
export const bodyMetrics=[
 {key:'weight',he:'משקל גוף',en:'Body weight',unit:'kg',min:20,max:400,step:.05},
 {key:'waist',he:'היקף מותניים',en:'Waist circumference',unit:'cm',min:30,max:250,step:.1},
 {key:'hip',he:'היקף אגן',en:'Hip circumference',unit:'cm',min:30,max:250,step:.1},
 {key:'abdomen',he:'היקף בטן',en:'Abdominal circumference',unit:'cm',min:20,max:300,step:.1},
 {key:'chest',he:'היקף חזה',en:'Chest circumference',unit:'cm',min:20,max:300,step:.1},
 {key:'shoulders',he:'היקף כתפיים',en:'Shoulder circumference',unit:'cm',min:20,max:300,step:.1},
 {key:'back',he:'היקף גב',en:'Back circumference',unit:'cm',min:20,max:300,step:.1},
 {key:'neck',he:'היקף צוואר',en:'Neck circumference',unit:'cm',min:10,max:100,step:.1},
 {key:'armRight',he:'היקף זרוע ימין',en:'Right upper arm',unit:'cm',min:5,max:100,step:.1},
 {key:'armLeft',he:'היקף זרוע שמאל',en:'Left upper arm',unit:'cm',min:5,max:100,step:.1},
 {key:'thighRight',he:'היקף ירך ימין',en:'Right thigh',unit:'cm',min:5,max:180,step:.1},
 {key:'thighLeft',he:'היקף ירך שמאל',en:'Left thigh',unit:'cm',min:5,max:180,step:.1},
 {key:'calfRight',he:'היקף תאומים ימין',en:'Right calf',unit:'cm',min:5,max:120,step:.1},
 {key:'calfLeft',he:'היקף תאומים שמאל',en:'Left calf',unit:'cm',min:5,max:120,step:.1},
] as const;
export type BodyMetric=typeof bodyMetrics[number]['key'];
export const extraBodyMetrics=bodyMetrics.slice(3);
export type BodyMeasurementPoint={id:string;date:string;value:number;time:number};
type Row={id:string;kind:string;day:string;updatedAt:string;data:Record<string,unknown>};
export function bodyMeasurementPoints(rows:readonly Row[],metric:BodyMetric):BodyMeasurementPoint[]{
 const points=new Map<string,BodyMeasurementPoint>(),meta=bodyMetrics.find(m=>m.key===metric)!;
 for(const r of [...rows].sort((a,b)=>a.day.localeCompare(b.day)||a.updatedAt.localeCompare(b.updatedAt)||a.id.localeCompare(b.id))){
  const v=r.data[metric],time=Date.parse(r.day+'T00:00:00Z');
  if(r.kind!=='daily'||typeof v!=='number'||!Number.isFinite(v)||v<meta.min||v>meta.max||!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==r.day)continue;
  points.set(r.day,{id:r.id,date:r.day,value:v,time});
 }
 return [...points.values()];
}
export function bodyMeasurementComparison(from:BodyMeasurementPoint|undefined,to:BodyMeasurementPoint|undefined){
 if(!from||!to||to.time<=from.time)return null;
 const days=(to.time-from.time)/86400000,delta=to.value-from.value;
 return {days,delta,weekly:days>=7?delta*7/days:null};
}
/** Trailing calendar-day averages of historical measurements, never filling unmeasured days.
 * Require at least two distinct recorded days; count is shown alongside each average.
 */
export function bodyWeightAverages(points:readonly BodyMeasurementPoint[],days:3|7){
 const sorted=[...points].sort((a,b)=>a.time-b.time);
 return sorted.map((p,i)=>{
  const window=sorted.slice(0,i+1).filter(q=>q.time>=p.time-(days-1)*86400000);
  return {...p,count:window.length,average:window.length>=2?window.reduce((n,q)=>n+q.value,0)/window.length:null};
 });
}
