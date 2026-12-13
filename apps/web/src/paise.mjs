// Rupees with up to two decimals → whole paise as a string; null when not a positive amount.
export function toPaise(v){const m=/^\s*([0-9]{1,12})(?:\.([0-9]{1,2}))?\s*$/.exec(v);if(!m)return null;const p=BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0'));return p>0n?p.toString():null;}

// Rupee text with up to two decimals → whole paise as a string (zero allowed); null when not an amount.
export function rupeesToPaise(v){const m=/^\s*(?:₹\s*)?([0-9]{1,12})(?:\.([0-9]{1,2}))?\s*$/.exec(String(v??'').replaceAll(',',''));return m?(BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0'))).toString():null;}
// Whole paise → plain rupee text for an input ("2000" → "20", "2050" → "20.50"); '' when not whole paise.
export function paiseToRupees(p){if(p===''||p===null||p===undefined)return '';try{const n=BigInt(p);if(n<0n)return '';const r=n/100n,f=n%100n;return f===0n?r.toString():r+'.'+String(f).padStart(2,'0').replace(/0$/,'');}catch{return '';}}

// Quantity × price in whole paise as a string; null unless both are positive whole numbers.
export function orderTotalPaise(quantity,pricePaise){try{const q=BigInt(quantity),p=BigInt(pricePaise);return q>0n&&p>0n?(q*p).toString():null;}catch{return null;}}
// Whole paise → "₹376.50" with Indian digit grouping; '—' when not whole paise.
export function formatRupees(p){try{const n=BigInt(p);if(n<0n)return '—';return '₹'+(n/100n).toLocaleString('en-IN')+'.'+String(n%100n).padStart(2,'0');}catch{return '—';}}
