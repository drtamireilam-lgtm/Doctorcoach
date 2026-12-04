import {neuralRegions, nervesForMuscle} from './neural-atlas.ts';
import {jointMovements} from './anatomy-joint-movements.ts';
export const neuroTabs=[['atlas','מקלעות','Plexuses'],['3d','גוף בתלת־ממד: עצבים ושרירים','3D body: nerves & muscles'],['sensory','דרמטומים ותחושה','Dermatomes & sensation'],['exam','מיוטומים ורפלקסים','Myotomes & reflexes'],['pathology','אנטומיה פתולוגית','Pathological anatomy'],['motion','עצב–שריר–תנועה','Nerve–muscle–motion']] as const;
export type NeuroTab=typeof neuroTabs[number][0];
export const neuroHref=(tab:NeuroTab)=>'#learn?neural=1'+(tab==='atlas'?'':'&module='+tab);
export function neuroTab(hash:string):NeuroTab{const tab=new URLSearchParams(hash.split('?')[1]??'').get('module');return neuroTabs.find(x=>x[0]===tab)?.[0]??'atlas';}
export const examSource='https://pmc.ncbi.nlm.nih.gov/articles/PMC8152171/';
export const reflexSource='https://www.merckmanuals.com/professional/neurologic-disorders/neurologic-examination/how-to-assess-reflexes';
// Original educational landmark illustrations, not boundaries or a scoring worksheet.
export const sensoryPoints=[
 ['C2','עורף','Occiput',100,27,'back'],['C3','שקע מעל הבריח','Supraclavicular fossa',120,66,'front'],['C4','מפרק AC','AC joint',139,74,'front'],
 ['C5','צד חישורי של המרפק','Radial elbow crease',160,132,'front'],['C6','אגודל','Thumb',171,206,'back'],['C7','אצבע אמצעית','Middle finger',182,217,'back'],['C8','זרת','Little finger',191,207,'back'],['T1','צד גומדי של המרפק','Ulnar elbow crease',148,132,'front'],['T2','פסגת בית השחי','Axilla',133,90,'front'],
 ...Array.from({length:10},(_,i)=>['T'+(i+3),i===1?'גובה מרווח בין־צלעי רביעי':i===3?'גובה זיז החרב':i===7?'גובה הטבור':i===9?'אזור מפשעתי עליון':'נקודה סגמנטלית בגו',i===1?'Fourth intercostal level':i===3?'Xiphoid level':i===7?'Umbilical level':i===9?'Upper inguinal area':'Segmental trunk landmark',113,101+i*8,'front'] as const),
 ['L1','אזור המפשעה','Inguinal region',120,192,'front'],['L2','קדמת הירך','Anterior thigh',121,224,'front'],['L3','צד תיכון של הברך','Medial knee',111,279,'front'],['L4','פטישון תיכון','Medial malleolus',112,351,'front'],['L5','גב כף הרגל','Dorsum of foot',122,367,'front'],['S1','עקב צדי','Lateral heel',137,361,'back'],['S2','גומה מאחורי הברך','Popliteal fossa',128,279,'back'],['S3','אזור העכוז התיכון','Medial gluteal region',0,0,'text'],['S4–5','אזור פריאנלי','Perianal region',0,0,'text']
] as const;
export const peripheralSensory=[
 ['brachial','median','כף היד החישורית ושלוש וחצי אצבעות בקירוב','Radial palm and approximately radial 3½ digits'],
 ['brachial','ulnar','צד גומדי של כף היד והאצבעות','Ulnar hand and digits'],['brachial','radial','גב כף היד החישורי, בעיקר המרווח הראשון','Radial dorsal hand, especially first web space'],
 ['lumbar','lateral-femoral-cutaneous','ירך קדמית־צדית','Anterolateral thigh'],['lumbar','saphenous','שוק תיכונה','Medial leg'],['sacral','superficial-fibular','רוב גב כף הרגל','Most dorsal foot'],['sacral','deep-fibular','המרווח הראשון בין אצבעות הרגל','First toe web space'],['sacral','tibial','סוליית כף הרגל דרך ענפי הפלנטר','Plantar foot via plantar branches'],['sacral','sural','שוק אחורית־צדית וכף רגל צדית','Posterolateral leg and lateral foot']
] as const;
export const myotomes=[
 ['C5','כפיפת מרפק','Elbow flexion','biceps-brachii','elbow-flexion'],['C6','פשיטת שורש כף היד','Wrist extension','extensor-carpi-radialis-longus','wrist-extension'],['C7','פשיטת מרפק','Elbow extension','triceps-brachii','elbow-extension'],['C8','כפיפת אצבעות','Finger flexion','flexor-digitorum-profundus','fingers-flexion'],['T1','הרחקת הזרת','Little finger abduction','hypothenar-group',''],
 ['L2','כפיפת ירך','Hip flexion','iliacus','hip-flexion'],['L3','פשיטת ברך','Knee extension','rectus-femoris','knee-extension'],['L4','כפיפה גבית של הקרסול','Ankle dorsiflexion','tibialis-anterior','ankle-dorsiflexion'],['L5','פשיטת הבוהן','Great toe extension','extensor-hallucis-longus',''],['S1','כפיפה כפית של הקרסול','Ankle plantarflexion','gastrocnemius','ankle-plantarflexion']
] as const;
export const reflexes=[['Biceps','בייספס','C5–C6','brachial','musculocutaneous'],['Brachioradialis','ברכיורדיאליס','C6','brachial','radial'],['Triceps','טרייספס','C7','brachial','radial'],['Patellar','פטלרי','L4','lumbar','femoral'],['Achilles','אכילס','S1','sacral','tibial']] as const;
const movementExamples:Record<string,readonly string[]>={'elbow-flexion':['biceps-brachii','brachialis','brachioradialis'],'elbow-extension':['triceps-brachii','anconeus'],'wrist-extension':['extensor-carpi-radialis-longus','extensor-carpi-radialis-brevis','extensor-carpi-ulnaris'],'fingers-flexion':['flexor-digitorum-superficialis','flexor-digitorum-profundus'],'hip-flexion':['iliacus','rectus-femoris'],'knee-extension':['rectus-femoris','vastus-medialis','vastus-lateralis','vastus-intermedius'],'ankle-dorsiflexion':['tibialis-anterior','extensor-hallucis-longus','extensor-digitorum-longus'],'ankle-plantarflexion':['gastrocnemius','soleus']};
export function relatedMovementNerves(id:string){const m=jointMovements.find(x=>x.id===id);return (movementExamples[id]??m?.muscles??[]).flatMap(slug=>nervesForMuscle(slug).map(path=>({slug,...path}))); }
export const pathologyCases=[
 {id:'disc',he:'בלט או פריצת דיסק',en:'Disc herniation',h:'רקמת דיסק בולטת לעבר מרחב השורש; יכולה להיות ללא תסמינים.',e:'Disc material protrudes toward the nerve-root space; it may be asymptomatic.',region:'sacral',nerve:'sciatic',source:'https://orthoinfo.aaos.org/en/diseases--conditions/herniated-disk-in-the-lower-back/'},
 {id:'carpal',he:'תסמונת התעלה הקרפלית',en:'Carpal tunnel syndrome',h:'העצב התיכון עובר במרחב מוגבל בשורש כף היד.',e:'The median nerve passes through a restricted wrist space.',region:'brachial',nerve:'median',source:'https://orthoinfo.aaos.org/en/diseases--conditions/carpal-tunnel-syndrome/'},
 {id:'cuff',he:'קרע בשרוול המסובב',en:'Rotator cuff tear',h:'הפרעה ברציפות גיד השרוול, המחבר בין השריר לעצם הזרוע.',e:'A rotator cuff tendon loses continuity between muscle and humerus.',region:'brachial',nerve:'suprascapular',source:'https://orthoinfo.aaos.org/en/diseases--conditions/rotator-cuff-tears/'},
 {id:'acl',he:'קרע ברצועה הצולבת הקדמית',en:'ACL tear',h:'הרצועה בתוך הברך מאבדת רציפות; היא אינה שריר או עצב.',e:'The intra-articular ligament loses continuity; it is neither muscle nor nerve.',region:'',nerve:'',source:'https://orthoinfo.aaos.org/en/diseases--conditions/anterior-cruciate-ligament-acl-injuries/'},
 {id:'meniscus',he:'קרע במניסקוס',en:'Meniscus tear',h:'שינוי ברציפות הסחוס הסיבי בתוך הברך.',e:'A discontinuity in the knee fibrocartilage.',region:'',nerve:'',source:'https://orthoinfo.aaos.org/en/diseases--conditions/meniscus-tears/'},
 {id:'achilles',he:'קרע בגיד אכילס',en:'Achilles tendon rupture',h:'הפרעה ברציפות הגיד המחבר את שרירי השוק לעקב.',e:'Discontinuity in the tendon joining calf muscles to heel.',region:'sacral',nerve:'tibial',source:'https://orthoinfo.aaos.org/en/diseases--conditions/achilles-tendon-rupture-tear/'}
] as const;
export const rootRegions=(root:string)=>neuralRegions.filter(r=>r.roots.includes(root));
