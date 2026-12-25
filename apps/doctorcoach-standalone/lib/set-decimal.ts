/** Preserve the distinction between an optional blank and a malformed entry.
 * A native number input can discard the comma before React sees the edit. */
export function normalizeSetDecimal(raw:string):string|null {
 const value=raw.trim();
 if(!value)return '';
 return /^(?:\d+|\d*[.,]\d+)$/.test(value)?value.replace(',','.'):null;
}

/** Counts and durations are whole units. A comma or exponent must never
 * silently change the amount when a mobile keyboard submits the field. */
export function parseSetAmount(raw:string,max:number):number|null {
 const value=raw.trim();
 if(!/^\d+$/.test(value))return null;
 const n=Number(value);
 return n>=1&&n<=max?n:null;
}
