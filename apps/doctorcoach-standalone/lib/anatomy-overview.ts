export type AnatomyOverview='body'|'skeleton'|'musculoskeletal'|'detailed';
/** Keep explicit old modes; use the unified detailed model for a fresh overview. */
export function anatomyOverviewFromHash(hash:string,fallback:AnatomyOverview='body'):AnatomyOverview{
 const query=new URLSearchParams(hash.split('?')[1]??'');
 const mode=query.get('atlas');if(mode==='body'||mode==='skeleton'||mode==='musculoskeletal'||mode==='detailed')return mode;
 return query.has('region')||query.has('muscle')?fallback:'detailed';
}
