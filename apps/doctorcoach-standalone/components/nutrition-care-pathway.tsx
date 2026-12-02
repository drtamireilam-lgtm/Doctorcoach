'use client';
import {useLanguage} from './language-provider';
import type {WellnessBundle} from '../lib/wellness';
import {nutritionCareOverview} from '../lib/nutrition-care-pathway';
type Tab='assessment'|'plan'|'weekly'|'daily'|'graphs';
export function NutritionCarePathway({bundle,week,onTab}:{bundle:WellnessBundle;week:string;onTab:(tab:Tab)=>void}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const overview=nutritionCareOverview(bundle,week);if(!overview)return null;
 const stages:{tab:Tab;title:string;description:string;recorded:boolean}[]=[
  {tab:'assessment',title:t('הערכה ראשונית','Initial assessment'),description:t('רקע תזונתי, תרופות, תוספים והעדפות','Nutrition history, medications, supplements and preferences'),recorded:overview.assessmentRecorded},
  {tab:'plan',title:t('ליווי אישי','Personal care plan'),description:t('הנחיות שנרשמו על ידי הדיאטן המורשה','Guidance recorded by the authorized dietitian'),recorded:overview.planRecorded},
  {tab:'weekly',title:t('מעקב שבועי','Weekly check-in'),description:t('תחושות, סבילות, קשיים ושאלות לצוות','Experience, food tolerance, difficulties and questions'),recorded:overview.weeklyRecorded}
 ];
 return <section className="panel care-stack" data-nutrition-pathway dir={en?'ltr':'rtl'} aria-labelledby="nutrition-pathway-title">
  <div><span className="eyebrow">{t('מסלול תזונה קלינית','Clinical nutrition pathway')}</span><h2 id="nutrition-pathway-title">{bundle.self?t('הליווי התזונתי שלי','My nutrition care'):t('מעקב תזונתי בתיק','Nutrition care in this file')}</h2><p className="care-muted">{t('מצב התיעוד בלבד. אינו אבחון או המלצה אוטומטית.','Documentation status only; not a diagnosis or automated recommendation.')}</p></div>
  <div className="nutrition-pathway-grid">{stages.map(stage=><button className="button secondary nutrition-pathway-step" type="button" key={stage.tab} onClick={()=>onTab(stage.tab)}><strong>{stage.title}</strong><span>{stage.description}</span><small>{stage.recorded?t('קיים תיעוד','Recorded'):t('טרם תועד','Not recorded yet')}</small></button>)}</div>
  <div className="care-row"><p>{t('דיווחים שבועיים בתיק ללא מענה עדכני','Loaded weekly reports without an up-to-date response')}: <strong>{overview.pendingReviewCount}</strong></p><button className="button secondary" type="button" onClick={()=>onTab('weekly')}>{t('לדיווחים ולמענה','Open reports and responses')}</button></div>
  {!bundle.self&&!bundle.canPlan&&<p className="note">{t('כתיבת מענה או תוכנית דורשת דיאטן משויך עם הסמכה מאומתת.','Writing a response or plan requires an assigned dietitian with verified credentials.')}</p>}
 </section>;
}
