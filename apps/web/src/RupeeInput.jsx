import React, {useEffect, useId, useRef, useState} from 'react';
import {paiseToRupees, rupeesToPaise} from './paise.mjs';

// An amount typed in rupees. The form (or onChange) receives whole paise, so nothing downstream changes.
// Pass `name` for uncontrolled forms (a hidden field carries the paise) and/or `onChange(paiseString|null)`.
// Starts empty when there is no default, and shows a problem only after the field was left or a submit was tried.
export default function RupeeInput({label, name, defaultPaise = '', value, onChange, min = 0, required = false, hint}) {
  const id = useId(), [text, setText] = useState(paiseToRupees(defaultPaise)), [touched, setTouched] = useState(false);
  const paise = text.trim() === '' ? '' : rupeesToPaise(text);
  const low = paise !== null && paise !== '' && BigInt(paise) < BigInt(min);
  const problem = paise === null ? 'Enter rupees with up to two decimals, like 20 or 20.50.' : low ? `Enter at least ₹${paiseToRupees(String(min))}.` : '';
  const shown = touched && problem, ref = useRef(null);
  useEffect(() => { ref.current?.setCustomValidity(problem); }, [problem]);
  // A saved or loaded value (paise) replaces what is typed only when it differs from it.
  useEffect(() => { if (value !== undefined && value !== null && String(value) !== String(paise)) setText(paiseToRupees(String(value))); }, [value]);
  return <label htmlFor={id}>{label} (₹)
    <input ref={ref} id={id} type="text" inputMode="decimal" autoComplete="off" required={required} value={text} aria-invalid={Boolean(shown)} aria-describedby={shown ? id + '-e' : undefined}
      onBlur={() => setTouched(true)} onInvalid={() => setTouched(true)}
      onChange={e => { setText(e.target.value); const p = e.target.value.trim() === '' ? '' : rupeesToPaise(e.target.value); onChange?.(p === null || (p !== '' && BigInt(p) < BigInt(min)) ? null : p); }}/>
    {name && <input type="hidden" name={name} value={problem ? '' : paise ?? ''}/>}
    {hint && <small>{hint}</small>}
    {shown && <small id={id + '-e'} role="alert" className="field-error">{problem}</small>}
  </label>;
}
