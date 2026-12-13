import React, {useLayoutEffect, useRef} from 'react';
import {nextIndex, stretchFrames} from './tabs-geometry.mjs';

// A segmented control with one continuous indicator. It is a radio group, so every choice stays a real button
// reachable by keyboard (arrows, Home, End). Choosing a tab stretches the indicator over the distance and settles it.
// Picking another tab mid-move starts from where the indicator is now. Reduced motion jumps straight there.
export default function LiquidTabs({label, options, value, onChange, disabled = false}) {
  const root = useRef(null), indicator = useRef(null), anim = useRef(null), last = useRef(null);
  const index = Math.max(0, options.findIndex(o => o.value === value));
  function target() { const b = root.current?.querySelectorAll('[role=radio]')[index]; return b ? {left: b.offsetLeft, width: b.offsetWidth} : null; }
  useLayoutEffect(() => {
    const ind = indicator.current, to = target();
    if (!ind || !to) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let from = last.current;
    if (anim.current) { const r = ind.getBoundingClientRect(), p = root.current.getBoundingClientRect(); from = {left: r.left - p.left, width: r.width}; anim.current.cancel(); anim.current = null; }
    const place = r => { ind.style.transform = `translateX(${r.left}px)`; ind.style.width = r.width + 'px'; };
    place(to);
    if (from && !reduce && (from.left !== to.left || from.width !== to.width) && ind.animate) {
      const a = ind.animate(stretchFrames(from, to), {duration: 380, easing: 'cubic-bezier(.2,.9,.25,1.05)'});
      anim.current = a; a.onfinish = a.oncancel = () => { if (anim.current === a) anim.current = null; };
    }
    last.current = to;
  }, [index, options.length]);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => { const to = target(), ind = indicator.current; if (to && ind && !anim.current) { ind.style.transform = `translateX(${to.left}px)`; ind.style.width = to.width + 'px'; last.current = to; } });
    ro.observe(root.current); return () => ro.disconnect();
  });
  function key(e) {
    const n = nextIndex(e.key, index, options.length);
    if (n === null) return;
    e.preventDefault(); onChange(options[n].value);
    root.current.querySelectorAll('[role=radio]')[n]?.focus();
  }
  return <div className="liquid-tabs-wrap"><span className="liquid-tabs-label" id={'lt-' + label.replace(/\W+/g, '-')}>{label}</span>
    <div ref={root} className="liquid-tabs" role="radiogroup" aria-labelledby={'lt-' + label.replace(/\W+/g, '-')} onKeyDown={key}>
      <span ref={indicator} className="liquid-tabs-indicator" aria-hidden="true"/>
      {options.map((o, i) => <button key={o.value} type="button" role="radio" aria-checked={i === index} tabIndex={i === index ? 0 : -1} disabled={disabled}
        className="liquid-tab" onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div></div>;
}
