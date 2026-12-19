'use client';
import {Localize,useLanguage} from './language-provider';
import {ProgramDecimalField,type ProgramDecimalProps} from './program-decimal-field';
import {effortName} from '../lib/effort';

export function SetTargetEditor({item,setPending,onChange}:Omit<ProgramDecimalProps,'field'|'required'>){
 const english=useLanguage().language==='en';
 return <Localize><details className="panel care-form">
  <summary>{english?`Per-set ${effortName(item.effortScale)} targets`:`יעד ${effortName(item.effortScale)} נפרד לכל סט`}</summary><p>היעד הרגיל חל על כל הסטים. כאן אפשר לבחור יעד שונה לכל סט; החישוב לסט הבא ישתמש ביעד של אותו סט.</p>
  {Array.from({length:item.sets},(_,index)=>
    <div className="care-grid" key={index}>
      <ProgramDecimalField key={item.effortScale} item={item} field={index} setPending={setPending} onChange={onChange}/>
    </div>)}
 </details></Localize>;
}
