'use client';
import {Localize} from './language-provider';
import {ProgramDecimalField,type ProgramDecimalProps} from './program-decimal-field';

export function RepetitionRange(props:Omit<ProgramDecimalProps,'field'|'required'>){
 if(props.item.unit!=='reps')return null;
 return <Localize><div>
  <ProgramDecimalField {...props} field="repsMax"/>
  <span className="field-hint">מספר החזרות הרגיל הוא הגבול התחתון. ריק = יעד חזרות יחיד.</span>
 </div></Localize>;
}
