// Rupees with up to two decimals → whole paise as a string; null when not a positive amount.
export function toPaise(v){const m=/^\s*([0-9]{1,12})(?:\.([0-9]{1,2}))?\s*$/.exec(v);if(!m)return null;const p=BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0'));return p>0n?p.toString():null;}

// Rupee text with up to two decimals → whole paise as a string (zero allowed); null when not an amount.
export function rupeesToPaise(v){const m=/^\s*(?:₹\s*)?([0-9]{1,12})(?:\.([0-9]{1,2}))?\s*$/.exec(String(v??'').replaceAll(',',''));return m?(BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0'))).toString():null;}
// Whole paise → plain rupee text for an input ("2000" → "20", "2050" → "20.50"); '' when not whole paise.
export function paiseToRupees(p){try{const n=BigInt(p);if(n<0n)return '';const r=n/100n,f=n%100n;return f===0n?r.toString():r+'.'+String(f).padStart(2,'0').replace(/0$/,'');}catch{return '';}}
