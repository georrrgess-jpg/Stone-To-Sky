// Stops touch scrolling from chaining out of a list, tab strip or panel into the page around the game.
// Inside an app frame the page can otherwise rubber-band or keep scrolling after a list reaches its end.
// A touch move is let through only when a scrollable element under the finger can still move that way.

function scrollableOnAxis(el: Element | null, horizontal: boolean, towardEnd: boolean): boolean {
  for (let e = el as HTMLElement | null; e && e !== document.documentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    const o = horizontal ? cs.overflowX : cs.overflowY;
    if (o !== 'auto' && o !== 'scroll') continue;
    const size = horizontal ? e.clientWidth : e.clientHeight, whole = horizontal ? e.scrollWidth : e.scrollHeight, pos = horizontal ? e.scrollLeft : e.scrollTop;
    if (whole <= size + 1) continue; // not scrollable on this axis: look further out
    if (towardEnd ? pos < whole - size - 1 : pos > 0) return true;
    return false; // scrollable but already at its end: the gesture must not pass to the page
  }
  return false;
}

export function guardScroll() {
  let sx = 0, sy = 0;
  document.addEventListener('touchstart', (e) => { if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1 || !e.cancelable) return;
    if ((e.target as Element).closest('input, textarea, select')) return; // sliders and fields keep their own drag
    const t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    const horizontal = Math.abs(dx) > Math.abs(dy);
    // dragging down or right moves a scroller toward its start; up or left toward its end
    const towardEnd = horizontal ? dx < 0 : dy < 0;
    if (!scrollableOnAxis(e.target as Element, horizontal, towardEnd)) e.preventDefault();
  }, { passive: false });
}
