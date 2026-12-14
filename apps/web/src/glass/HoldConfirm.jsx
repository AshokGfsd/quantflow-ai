import React, {useEffect, useId, useRef, useState} from 'react';
import {HOLD_MS, holdProgress, isHoldKey} from './hold.mjs';

// Press and hold to confirm a hard-to-undo action. Releasing early cancels and drains the fill. It works with the pointer and with a held
// Space or Enter, and says so in its description. Reduced motion shows the same progress without easing. onConfirm runs once per full hold.
export default function HoldConfirm({children, onConfirm, disabled = false, durationMs = HOLD_MS, className = 'danger'}) {
  const [progress, setProgress] = useState(0), [done, setDone] = useState(false);
  const hint = useId(), start = useRef(0), raf = useRef(0), fired = useRef(false), btn = useRef(null);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => { if (disabled) cancel(); }, [disabled]);
  function tick() {
    const p = holdProgress(performance.now() - start.current, durationMs);
    setProgress(p);
    if (p >= 1) { if (!fired.current) { fired.current = true; setDone(true); onConfirm?.(); } return; }
    raf.current = requestAnimationFrame(tick);
  }
  function begin() { if (disabled || start.current) return; fired.current = false; setDone(false); start.current = performance.now(); raf.current = requestAnimationFrame(tick); }
  function cancel() { cancelAnimationFrame(raf.current); start.current = 0; setProgress(0); }
  function end() { cancel(); }
  return <span className="hold-confirm">
    <button type="button" ref={btn} className={className} disabled={disabled} aria-describedby={hint} data-holding={progress > 0 && !done ? 'true' : 'false'} style={{'--hold': progress}}
      onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); begin(); }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onKeyDown={e => { if (isHoldKey(e)) { e.preventDefault(); begin(); } else if (e.key === ' ' || e.key === 'Enter') e.preventDefault(); }}
      onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') end(); }} onBlur={end} onContextMenu={e => e.preventDefault()}>
      <span className="hold-confirm-fill" aria-hidden="true"/><span className="hold-confirm-face">{children}</span></button>
    <small id={hint}>Press and hold for {Math.round(durationMs / 100) / 10} seconds{progress > 0 && !done ? ' …' : ''}. Release to cancel.</small>
    <span role="status" className="sr-only">{done ? 'Confirmed.' : ''}</span></span>;
}
