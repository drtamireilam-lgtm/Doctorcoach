import {inputRecord,textField} from './care.ts';
import {TrainingError} from './training.ts';
import {calendarDate,shiftCalendarDay} from './training-calendar.ts';
export const nutritionFoodGroups=['grains','protein-foods','vegetables','fruit','dairy-alternatives','fats','drinks'] as const;
export type NutritionFoodGroup=typeof nutritionFoodGroups[number];
export const foodGroupsCopy:Record<NutritionFoodGroup,{he:string;en:string}>={grains:{he:'דגנים ומזונות עמילניים',en:'Grains and starches'},'protein-foods':{he:'מזונות המכילים חלבון',en:'Protein foods'},vegetables:{he:'ירקות',en:'Vegetables'},fruit:{he:'פירות',en:'Fruit'},'dairy-alternatives':{he:'מוצרי חלב וחלופות',en:'Dairy and alternatives'},fats:{he:'שמנים וממרחים',en:'Oils and spreads'},drinks:{he:'משקאות',en:'Drinks'}};
type Food={id:string;group:NutritionFoodGroup;he:string;en:string};
export const nutritionFoods:readonly Food[]=[
 {id:'bread',group:'grains',he:'לחם',en:'Bread'},{id:'rice',group:'grains',he:'אורז',en:'Rice'},{id:'oats',group:'grains',he:'שיבולת שועל',en:'Oats'},{id:'pasta',group:'grains',he:'פסטה',en:'Pasta'},{id:'potato',group:'grains',he:'תפוח אדמה',en:'Potato'},
 {id:'eggs',group:'protein-foods',he:'ביצים',en:'Eggs'},{id:'chicken',group:'protein-foods',he:'עוף',en:'Chicken'},{id:'fish',group:'protein-foods',he:'דג',en:'Fish'},{id:'lentils',group:'protein-foods',he:'עדשים',en:'Lentils'},{id:'tofu',group:'protein-foods',he:'טופו',en:'Tofu'},{id:'chickpeas',group:'protein-foods',he:'גרגירי חומוס',en:'Chickpeas'},
 {id:'cucumber',group:'vegetables',he:'מלפפון',en:'Cucumber'},{id:'tomato',group:'vegetables',he:'עגבנייה',en:'Tomato'},{id:'carrot',group:'vegetables',he:'גזר',en:'Carrot'},{id:'broccoli',group:'vegetables',he:'ברוקולי',en:'Broccoli'},
 {id:'apple',group:'fruit',he:'תפוח',en:'Apple'},{id:'banana',group:'fruit',he:'בננה',en:'Banana'},{id:'orange',group:'fruit',he:'תפוז',en:'Orange'},{id:'berries',group:'fruit',he:'פירות יער',en:'Berries'},
 {id:'milk',group:'dairy-alternatives',he:'חלב',en:'Milk'},{id:'yogurt',group:'dairy-alternatives',he:'יוגורט',en:'Yogurt'},{id:'cheese',group:'dairy-alternatives',he:'גבינה',en:'Cheese'},{id:'soy-drink',group:'dairy-alternatives',he:'משקה סויה',en:'Soy drink'},
 {id:'olive-oil',group:'fats',he:'שמן זית',en:'Olive oil'},{id:'tahini',group:'fats',he:'טחינה',en:'Tahini'},{id:'avocado',group:'fats',he:'אבוקדו',en:'Avocado'},{id:'nuts',group:'fats',he:'אגוזים',en:'Nuts'},{id:'water',group:'drinks',he:'מים',en:'Water'},{id:'tea',group:'drinks',he:'תה',en:'Tea'},
];
export const planGoals=['regularity','adequacy','variety','tolerance','access','hydration','recovery'] as const;
export type PlanGoal=typeof planGoals[number];
export const goalCopy:Record<PlanGoal,{he:string;en:string}>={regularity:{he:'שגרת אכילה גמישה',en:'Flexible meal routine'},adequacy:{he:'תזונה מספקת',en:'Adequate nourishment'},variety:{he:'מגוון והעדפות',en:'Variety and preferences'},tolerance:{he:'סבילות ונוחות',en:'Tolerance and comfort'},access:{he:'נגישות למזון',en:'Access to food'},hydration:{he:'שתייה מספקת',en:'Adequate hydration'},recovery:{he:'התאוששות מאימון',en:'Training recovery'}};
export const mealTimes=['breakfast','lunch','dinner','snack','other'] as const;
export type MealTime=typeof mealTimes[number];
export const mealCopy:Record<MealTime,{he:string;en:string}>={breakfast:{he:'בוקר',en:'Breakfast'},lunch:{he:'צהריים',en:'Lunch'},dinner:{he:'ערב',en:'Dinner'},snack:{he:'ארוחת ביניים',en:'Snack'},other:{he:'מועד אחר',en:'Other occasion'}};
export const mealContexts=['all-days','training','rest'] as const;
export type MealContext=typeof mealContexts[number];
export const contextCopy:Record<MealContext,{he:string;en:string}>={'all-days':{he:'כל הימים',en:'All days'},training:{he:'יום אימון',en:'Training day'},rest:{he:'יום מנוחה',en:'Rest day'}};
export type PlanMeal={time:MealTime;context:MealContext;foods:string[];alternatives:string[];description:string;alternativesNote:string};
export type PersonalPlanContent={title:string;goals:PlanGoal[];meals:PlanMeal[];preferences:string;allergies:string;clinicalContext:string;followup:string;followupDay:string|null};
export type PersonalPlan={id:string;revision:number;editVersion:number;previousId:string|null;state:'draft'|'published'|'withdrawn';content:PersonalPlanContent;createdAt:string;updatedAt:string;publishedAt:string|null;withdrawnAt:string|null};
export type PersonalPlanBundle={viewer:'patient'|'dietitian';available:boolean;canManage:boolean;activeId:string|null;latestId:string|null;offset:number;plans:PersonalPlan[];historyLimited:boolean;today:string};
const invalid=()=>new TrainingError('פרטי התוכנית אינם תקינים.');
function pick<T extends string>(value:unknown,options:readonly T[]):T{if(!options.some(x=>x===value))throw invalid();return value as T;}
function choices<T extends string>(v:unknown,options:readonly T[],max:number):T[]{if(!Array.isArray(v)||v.length>max||new Set(v).size!==v.length)throw invalid();return v.map(x=>pick(x,options));}
export function emptyPersonalPlan():PersonalPlanContent{return {title:'',goals:[],meals:[],preferences:'',allergies:'',clinicalContext:'',followup:'',followupDay:null};}
export function parsePersonalPlan(value:unknown,today:string):PersonalPlanContent{
 const p=inputRecord(value),keys=['title','goals','meals','preferences','allergies','clinicalContext','followup','followupDay'];
 if(Object.keys(p).some(k=>!keys.includes(k))||!Array.isArray(p.meals)||p.meals.length>12)throw invalid();
 const ids=nutritionFoods.map(f=>f.id);
 const meals=p.meals.map(raw=>{const m=inputRecord(raw);if(Object.keys(m).some(k=>!['time','context','foods','alternatives','description','alternativesNote'].includes(k)))throw invalid();
 const foods=choices(m.foods,ids,12),alternatives=choices(m.alternatives,ids,12),description=textField(m.description??'','תיאור הארוחה',500,0),alternativesNote=textField(m.alternativesNote??'','הערות לחלופות',500,0);
 if(!foods.length&&!description)throw invalid();return {time:pick(m.time,mealTimes),context:pick(m.context,mealContexts),foods,alternatives,description,alternativesNote};});
 const followupDay=p.followupDay===null||p.followupDay===undefined||p.followupDay===''?null:calendarDate(p.followupDay);
 if(followupDay&&(followupDay<today||followupDay>shiftCalendarDay(today,365)))throw invalid();
 return {title:textField(p.title,'כותרת',120,2),goals:choices(p.goals,planGoals,planGoals.length),meals,preferences:textField(p.preferences??'','העדפות',1500,0),allergies:textField(p.allergies??'','אלרגיות',1500,0),clinicalContext:textField(p.clinicalContext??'','הקשר קליני',2000,0),followup:textField(p.followup??'','מעקב',1500,0),followupDay};
}
export function canPublishPersonalPlan(p:PersonalPlanContent,today:string){return p.goals.length>0&&p.meals.length>0&&p.allergies.trim().length>0&&p.followup.trim().length>0&&(!p.followupDay||p.followupDay>=today);}
