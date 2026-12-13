import React, {useEffect, useRef, useState} from 'react';
import {copyText} from './copy.mjs';

// Copy button. It says "Copied" only after the clipboard accepted the text, and says why when it did not.
export default function LiquidCopy({text, label = 'Copy'}) {
  const [state, setState] = useState('idle'), [why, setWhy] = useState(''), timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    if (state === 'copying') return;
    setState('copying');
    const r = await copyText(text);
    setState(r.ok ? 'copied' : 'failed'); setWhy(r.ok ? '' : r.reason);
    clearTimeout(timer.current); timer.current = setTimeout(() => setState('idle'), r.ok ? 1800 : 5000);
  }
  return <span className="liquid-copy"><button type="button" className="secondary" data-state={state} disabled={!text} onClick={copy}>
    <span className="liquid-copy-face">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Not copied' : label}</span></button>
    <span role="status" className="liquid-copy-status">{state === 'copied' ? 'Copied to the clipboard.' : why}</span></span>;
}
