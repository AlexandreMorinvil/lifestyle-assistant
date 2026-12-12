// @ts-check
// Helpers for touch gestures.

export function hasScrolledHorizontalAncestor(target) {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 2 && el.scrollLeft > 0) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}
