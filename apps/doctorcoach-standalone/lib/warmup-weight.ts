import {normalizeSetDecimal} from './set-decimal.ts';

// Unlike optional historical measurements, a warm-up needs an explicit load.
// Zero is bodyweight. A missing or interrupted value must never become zero.
export function warmupWeight(raw:string):number|null {
  const text=normalizeSetDecimal(raw);
  if(!text)return null;
  const kg=Number(text);
  return kg<=1000?kg:null;
}
