import type {Copy} from './neural-atlas.ts';
/** Educational examples of functional changes, never diagnosis from a symptom or model click. */
const b=(he:string,en:string):Copy=>({he,en});
export const nerveInjuryEffects:Record<string,Copy>={
 median:b('ייתכנו קושי בתנועות האגודל ובאחיזה, ושינוי בתחושה בחלק החישורי של כף היד והאצבעות.','Thumb movement and grasp may be affected, with altered sensation in the radial hand and fingers.'),
 ulnar:b('ייתכנו חולשה בתנועות האצבעות ובאחיזה ושינוי תחושה בצד הגומדי של כף היד.','Finger movements and grasp may weaken, with altered sensation on the ulnar side of the hand.'),
 radial:b('ייתכן קושי ביישור שורש כף היד והאצבעות (למשל צניחת שורש כף היד), עם שינוי תחושה בהתאם להיקף הפגיעה.','Wrist and finger extension may weaken (including wrist drop), with sensory changes depending on the extent.'),
 axillary:b('ייתכנו חולשה בהרחקת הזרוע ושינוי תחושה בצד החיצוני של הכתף.','Shoulder abduction may weaken, with altered sensation over the lateral shoulder.'),
 musculocutaneous:b('ייתכנו חולשה בכפיפת המרפק ובסיבוב האמה כלפי מעלה, ושינוי תחושה בצד החיצוני של האמה.','Elbow flexion and forearm supination may weaken, with altered lateral forearm sensation.'),
 suprascapular:b('ייתכנו חולשה בהרחקת הזרוע או בסיבובה החיצוני.','Shoulder abduction or external rotation may weaken.'),
 'long-thoracic':b('ייתכנו חולשה בשליטה בשכמה וקושי בהרמת הזרוע; לעיתים השכמה בולטת.','Scapular control and arm elevation may be impaired; scapular winging can occur.'),
 femoral:b('ייתכן קושי ביישור הברך ושינוי תחושה בירך הקדמית או בצד הפנימי של השוק.','Knee extension may weaken, with altered anterior thigh or medial lower-leg sensation.'),
 obturator:b('ייתכן קושי בקירוב הירך; לעיתים מופיע שינוי תחושה בצד הפנימי של הירך.','Hip adduction may weaken; medial thigh sensation may change.'),
 saphenous:b('ייתכן שינוי תחושה בצד הפנימי של השוק או כף הרגל. זהו עצב תחושתי, ללא עצבוב שרירים.','Sensation along the medial leg or foot may change. This is a sensory nerve, not a motor supply.'),
 'lateral-femoral-cutaneous':b('ייתכנו נימול, צריבה או שינוי תחושה בירך הקדמית־צדית, ללא חולשת שריר ישירה.','Tingling, burning or altered anterolateral thigh sensation may occur, without direct motor weakness.'),
 sciatic:b('ייתכנו חולשה בתנועות הברך, הקרסול וכף הרגל ושינויי תחושה בגפה, לפי הענפים המעורבים.','Knee, ankle and foot movements and lower-limb sensation may be affected depending on involved branches.'),
 tibial:b('ייתכן קושי בדחיפת כף הרגל כלפי מטה או בתנועות האצבעות ושינוי תחושה בסוליה.','Plantarflexion or toe movements may weaken, with altered sensation over the sole.'),
 'common-fibular':b('ייתכנו קושי בהרמת כף הרגל ובתנועתה החוצה (למשל צניחת כף רגל) ושינוי תחושה בגב כף הרגל.','Dorsiflexion and eversion may weaken (including foot drop), with altered dorsal foot sensation.'),
 'superficial-fibular':b('ייתכנו חולשה בהטיית כף הרגל החוצה ושינוי תחושה ברוב גב כף הרגל.','Foot eversion may weaken, with altered sensation over much of the dorsum of the foot.'),
 'deep-fibular':b('ייתכנו חולשה בהרמת כף הרגל וביישור האצבעות ושינוי תחושה במרווח הראשון בין האצבעות.','Dorsiflexion or toe extension may weaken, with altered first-web-space sensation.'),
 sural:b('ייתכן שינוי תחושה בצד האחורי־צדי של השוק או כף הרגל. זהו עצב תחושתי.','Posterolateral lower-leg or lateral foot sensation may change. This is a sensory nerve.'),
 'intercostal-1':b('ייתכנו כאב או שינוי תחושה לאורך אזור בית החזה והפרעה בתפקוד השרירים הבין־צלעיים, לפי הרמה.','Chest-wall sensation or intercostal muscle function may be affected, depending on the level.')
};
export type NeuroAnchor={x:number;y:number;width:number;height:number;visible:boolean};
/** Place a compact card adjacent to the hit when possible, otherwise above/below.
 * The card is always contained within the stage, including 320px mobile widths. */
export function contextCardPlacement({x,y,width,height,visible}:NeuroAnchor,cardHeight:number){
 const gap=10,pad=8,w=Math.min(280,Math.max(0,width-2*pad)),h=Math.min(cardHeight,Math.max(0,height-2*pad));
 const px=x*width,py=y*height;
 const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(v,Math.max(lo,hi)));
 let left=width-w-pad,top=pad;
 if(visible){
  if(px+gap+w<=width-pad){left=px+gap;top=py-h*.3;}
  else if(px-gap-w>=pad){left=px-gap-w;top=py-h*.3;}
  else {left=px-w/2;top=py+gap+h<=height-pad?py+gap:py-gap-h;}
 }
 return {left:clamp(left,pad,width-w-pad),top:clamp(top,pad,height-h-pad),width:w,maxHeight:h};
}
