// Only for a disposable pilotRuntime instance; public nutrition booking is still disabled.
// A synthetic existing appointment lets us test scoped scheduling without enabling any real service.
import {randomUUID} from 'node:crypto';
export async function seedNutritionAppointment(r,diet,patient,label='SYNTHETIC nutrition appointment'){
 const id=randomUUID(),serviceId=randomUUID(),at=new Date().toISOString();
 const offer={id:serviceId,title:'SYNTHETIC appointment service',description:'SYNTHETIC description',provider:'lior',format:'video',durationMinutes:30,priceAgorot:30000,priceConfirmed:true,status:'listed',bookingUrl:'',version:0};
 await diet.json('/api/nutrition-services',offer,'PUT');
 await r.db.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,staff_note,payment_reference,created_at,updated_at) VALUES(?,?,?, ?,?,'lior',30,30000,'SYNTHETIC PRIVATE preference','requested','SYNTHETIC PRIVATE note','SYNTHETIC PRIVATE payment',?,?)").bind(id,patient.id,'Synthetic patient',serviceId,label,at,at).run();
 return id;
}
