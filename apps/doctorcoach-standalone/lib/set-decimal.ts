/** Preserve the distinction between an optional blank and a malformed entry.
 * A native number input can discard the comma before React sees the edit. */
export function normalizeSetDecimal(raw:string):string|null {
 const value=raw.trim();
 if(!value)return '';
 return /^(?:\d+|\d*[.,]\d+)$/.test(value)?value.replace(',','.'):null;
}
