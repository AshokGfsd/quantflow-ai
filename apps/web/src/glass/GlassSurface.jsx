import React, {useEffect, useRef} from 'react';

// A glass panel. `level` picks the material (1 content, 2 interactive, 3 floating, 4 overlay; see DESIGN-SYSTEM.md).
// With `interactive`, a soft highlight follows the pointer. The position goes into CSS variables on the element,
// not into React state, so moving the pointer never re-renders anything.
export default function GlassSurface({as: Tag = 'div', level = 1, interactive = false, className = '', children, ...rest}) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!interactive || !el || !matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0, x = 0, y = 0;
    const paint = () => { frame = 0; el.style.setProperty('--gx', x + 'px'); el.style.setProperty('--gy', y + 'px'); };
    const move = e => { const r = el.getBoundingClientRect(); x = e.clientX - r.left; y = e.clientY - r.top; if (!frame) frame = requestAnimationFrame(paint); };
    const leave = () => { cancelAnimationFrame(frame); frame = 0; el.style.removeProperty('--gx'); el.style.removeProperty('--gy'); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave);
    return () => { cancelAnimationFrame(frame); el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); };
  }, [interactive]);
  return <Tag ref={ref} className={`glass-surface ${className}`.trim()} data-glass-level={level} data-glass-interactive={interactive || undefined} {...rest}>{children}</Tag>;
}
