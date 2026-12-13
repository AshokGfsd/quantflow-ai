// Rupees with up to two decimals → whole paise as a string; null when not a positive amount.
export function toPaise(v){const m=/^\s*([0-9]{1,12})(?:\.([0-9]{1,2}))?\s*$/.exec(v);if(!m)return null;const p=BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0'));return p>0n?p.toString():null;}
