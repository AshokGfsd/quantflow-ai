// Pure geometry and keyboard rules for LiquidTabs, kept apart from the DOM so they can be tested.

// The indicator leaves its old place, stretches to cover both old and new, then settles in the new one.
// Rectangles are {left, width} in the same coordinate space.
export function stretchFrames(from, to) {
  const left = Math.min(from.left, to.left), right = Math.max(from.left + from.width, to.left + to.width);
  return [
    {transform: `translateX(${from.left}px)`, width: from.width + 'px'},
    {transform: `translateX(${left}px)`, width: (right - left) + 'px', offset: .45},
    {transform: `translateX(${to.left}px)`, width: to.width + 'px'}
  ];
}
// Roving-tabindex keys for a horizontal radio group. Returns the index to select, or null when the key is not handled.
export function nextIndex(key, index, count) {
  if (count < 1) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}
