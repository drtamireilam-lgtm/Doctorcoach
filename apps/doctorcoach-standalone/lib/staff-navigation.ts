import type {CareClient} from './care.ts';
const tabs=new Set(['summary','programs','checkins','videos','nutrition','recovery','progress','assignments','documents','messages']);
const focusByTab:Record<string,readonly string[]>={
 summary:['notes','background','tasks'],programs:['active-program'],checkins:['pending'],videos:['pending'],nutrition:['personal-plan','journal','daily','weekly','joint-plan','referrals','joint-workspace','joint-reviews','followup','communication'],recovery:['readiness','rehab','return'],progress:['workouts','week','session','timeline','visit'],documents:['medical-background','medical-recommendations','medical-documents','medical-injuries','medical-labs'],
};
export type StaffFileTarget={tab:string;focus?:string;record?:string};
export type StaffClientTarget=StaffFileTarget&{client:string|null};
export function staffFileTarget(tab:string,focus?:string|null,record?:string|null):StaffFileTarget{
 const safeTab=tabs.has(tab)?tab:'summary';
 if(!focus||!focusByTab[safeTab]?.includes(focus))return {tab:safeTab};
 const validRecord=(focus==='session'||focus==='visit'||focus==='rehab'||focus==='return'||focus==='active-program'||focus==='medical-documents'||focus==='medical-recommendations'||focus==='medical-injuries')&&record&&record.length<=200;
 return {tab:safeTab,focus,...(validRecord?{record}: {})};
}
export function staffClientHref(client:string,tab='summary',focus?:string,record?:string){
 const target=staffFileTarget(tab,focus,record),params=new URLSearchParams({client,tab:target.tab});
 if(target.focus)params.set('focus',target.focus);
 if(target.record)params.set('record',target.record);
 return '#team?'+params;
}
export function staffClientTarget(hash:string):StaffClientTarget{
 const [route,query]=hash.split('?');if(route!=='#team')return {client:null,tab:'summary'};
 const params=new URLSearchParams(query),client=params.get('client');
 return {client:client&&client.length<=200?client:null,...staffFileTarget(params.get('tab')??'summary',params.get('focus'),params.get('record'))};
}
export const staffSessionAnchor=(id:string)=>'staff-session-'+encodeURIComponent(id);
export const staffProgramAnchor=(id:string)=>'staff-program-'+encodeURIComponent(id);
export function visibleStaffClients(clients:CareClient[],query:string,pendingOnly=false){
 const search=query.trim().toLocaleLowerCase();
 return clients.filter(c=>(c.name+' '+c.goal).toLocaleLowerCase().includes(search)&&(!pendingOnly||c.pendingCheckins>0||c.pendingVideos>0)).sort((a,b)=>(b.pendingCheckins+b.pendingVideos)-(a.pendingCheckins+a.pendingVideos)||a.name.localeCompare(b.name));
}

