// A decimal such as 4.1 minutes can multiply to 245.99999999999997.
// Restore a whole second only if it converts back to the exact input.
// Leave fractional seconds for the caller's integer validation.
export function minutesToSeconds(minutes:number){
 const seconds=minutes*60,whole=Math.round(seconds);
 return whole/60===minutes?whole:seconds;
}

export function parseRestSeconds(raw:string):number|null{
 const text=raw.trim().toLowerCase();if(!text)return null;
 const clock=/^(\d+):([0-5]\d)$/.exec(text),quantity=/^(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?|שניות|שנייה|min|mins|minutes?|דקות|דקה)?$/.exec(text);
 const amount=quantity?Number(quantity[1]):NaN;
 const value=clock?Number(clock[1])*60+Number(clock[2]):/^(min|דק)/.test(quantity?.[2]??'')?minutesToSeconds(amount):amount;
 if(!Number.isInteger(value)||value<0||value>1800)throw new Error('Rest: enter 0–1800 seconds, explicit minutes, or mm:ss. / מנוחה: יש להזין שניות, דקות מפורשות או דקות:שניות.');return value;
}
