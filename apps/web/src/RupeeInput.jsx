import React, {useId, useState} from 'react';
import {paiseToRupees, rupeesToPaise} from './paise.mjs';

// An amount typed in rupees. The form (or onChange) receives whole paise, so nothing downstream changes.
// Pass `name` for uncontrolled forms (a hidden field carries the paise) and/or `onChange(paiseString|null)`.
export default function RupeeInput({label, name, defaultPaise = '', onChange, min = 0, required = false, hint}) {
  const id = useId(), [text, setText] = useState(paiseToRupees(defaultPaise));
  const paise = text.trim() === '' ? '' : rupeesToPaise(text);
  const low = paise !== null && paise !== '' && BigInt(paise) < BigInt(min);
  const error = paise === null ? 'Enter rupees with up to two decimals, like 20 or 20.50.' : low ? `Enter at least ₹${paiseToRupees(String(min))}.` : '';
  return <label htmlFor={id}>{label} (₹)
    <input id={id} type="text" inputMode="decimal" autoComplete="off" required={required} value={text} aria-invalid={Boolean(error)} aria-describedby={error ? id + '-e' : undefined}
      onChange={e => { setText(e.target.value); const p = e.target.value.trim() === '' ? '' : rupeesToPaise(e.target.value); onChange?.(p === null || (p !== '' && BigInt(p) < BigInt(min)) ? null : p); }}/>
    {name && <input type="hidden" name={name} value={error ? '' : paise ?? ''}/>}
    {hint && <small>{hint}</small>}
    {error && <small id={id + '-e'} role="alert" className="field-error">{error}</small>}
  </label>;
}
