import type {progressDashboard} from './progress-dashboard.ts';
export type ComparisonCard=ReturnType<typeof progressDashboard>['cards'][number];
export type ComparisonMetric='weight'|'estimate'|'rpe'|'percent';
export const comparisonColors=['#3b82f6','#e05252','#159b72','#a56ce5','#d28b17','#168da5'] as const;
export const comparisonDashes=['','8 4','3 4','12 4 3 4','2 3','10 5'] as const;
export function toggleComparisonSlot(slots:readonly (string|null)[],key:string){
 const existing=slots.indexOf(key),free=slots.indexOf(null);
 if(existing<0&&free<0)return [...slots];
 return slots.map((v,i)=>i===(existing>=0?existing:free)?existing>=0?null:key:v);
}
/** A shared calendar axis; per-day highest load/estimate, or mean of actual reported sets. */
export function comparisonPoints(card:ComparisonCard,metric:ComparisonMetric){
 const days=new Map<string,ComparisonCard['points']>();
 for(const p of card.points){const list=days.get(p.day)??[];list.push(p);days.set(p.day,list);}
 let baseline:number|null=null;
 return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,items])=>{
  const load=metric==='percent'?'weight':metric;
  const known=items.map(p=>p[load]).filter((v):v is number=>v!==null&&Number.isFinite(v));
  const reports=items.reduce((n,p)=>n+p.rpeReports,0);
  const raw=metric==='rpe'?(reports?items.reduce((n,p)=>n+p.rpeSum,0)/reports:null):known.length?Math.max(...known):null;
  if(metric==='percent'&&baseline===null&&raw!==null&&raw>0)baseline=raw;
  const value=metric==='percent'?(baseline!==null&&raw!==null?(raw-baseline)/baseline*100:null):raw;
  return {day,time:Date.parse(day+'T00:00:00Z'),value,raw,reports,items};
 });
}
