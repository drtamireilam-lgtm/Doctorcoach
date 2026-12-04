import {modelNervePathway} from '../lib/neuro-pathways';
export function NervePathwaySummary({name,language}:{name:string;language:'he'|'en'}){
 const info=modelNervePathway(name);if(!info)return null;const he=language==='he';
 return <div className="nerve-pathway-summary" data-nerve-pathway={name}>
  <strong>{he?'מה העצב עושה?':'What does this nerve do?'}</strong><p data-nerve-function>{info.function[language]}</p>
  <strong>{he?'איפה הוא עובר?':'Where does it run?'}</strong><p data-nerve-route>{info.path[language]}</p>
 </div>;
}
