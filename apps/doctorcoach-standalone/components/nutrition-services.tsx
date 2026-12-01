'use client';
import {useState} from 'react';
import {Localize} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {CareGate} from './care-ui';
import {ServiceEditor,NutritionRevenuePreview} from './service-workspace';
import {NutritionScope} from './nutrition-scope';
import type {ConsultationService} from '../lib/services';
export function NutritionServiceCatalog({includeScope=true}:{includeScope?:boolean}){return includeScope?<NutritionScope/>:null;}
export function NutritionServiceManager(){
 const resource=useCareResource<{services:ConsultationService[]}>('/api/nutrition-services'),[editing,setEditing]=useState<ConsultationService|null>(null);
 function create(){setEditing({id:crypto.randomUUID(),title:'',description:'',provider:'lior',format:'video',durationMinutes:45,priceAgorot:0,priceConfirmed:false,status:'draft',bookingUrl:'',paymentUrl:'',paymentInstructions:'',version:0,updatedAt:null});}
 return <Localize><section className="panel care-form"><h2>שירותי התזונה והמחירים שלי</h2><p>אפשר להגדיר פגישה, ייעוץ או הצעת חבילה בתיאור השירות. אין חבילות חודשיות או מחירים קבועים מראש.</p>{!resource.data||resource.error?<CareGate {...resource} section="dashboard"/>:<><button className="button primary" onClick={create}>הוספת שירות תזונה</button>{resource.data.services.map(service=><article key={service.id}><h3>{service.title}</h3><NutritionRevenuePreview priceAgorot={service.priceAgorot}/><button className="button secondary" onClick={()=>setEditing(service)}>עריכת השירות והמחיר</button></article>)}</>}{editing&&<ServiceEditor service={editing} endpoint="/api/nutrition-services" providerLocked onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);void resource.reload();}}/>}</section></Localize>;
}
