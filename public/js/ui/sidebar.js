// @ts-check
// The navigation sidebar: open and close, the active link, and the touch swipe that drags it in and out.
import { state } from '../core/state.js';
import { hasScrolledHorizontalAncestor } from './gestures.js';
import { syncModalScrollLock } from './modal.js';

function getSidebarEls() {
  return {
    sidebar: document.getElementById('app-sidebar'),
    backdrop: document.getElementById('sidebar-backdrop'),
    trigger: document.getElementById('sidebar-open'),
  };
}

/** @param {boolean} next */
export function setSidebarOpen(next) {
  const { sidebar, backdrop, trigger } = getSidebarEls();
  if (!sidebar || !backdrop) return;
  state.sidebarOpen = Boolean(next);
  sidebar.classList.remove('is-dragging');
  backdrop.classList.remove('is-dragging');
  sidebar.style.transform = '';
  backdrop.style.opacity = '';
  sidebar.classList.toggle('is-open', state.sidebarOpen);
  sidebar.setAttribute('aria-hidden', String(!state.sidebarOpen));
  backdrop.hidden = !state.sidebarOpen;
  if (state.sidebarOpen) {
    requestAnimationFrame(() => backdrop.classList.add('is-open'));
  } else {
    backdrop.classList.remove('is-open');
  }
  if (trigger) trigger.setAttribute('aria-expanded', String(state.sidebarOpen));
  syncModalScrollLock();
}

export function closeSidebar() {
  if (!state.sidebarOpen) {
    const { sidebar, backdrop } = getSidebarEls();
    sidebar?.classList.remove('is-dragging', 'is-open');
    if (sidebar) sidebar.style.transform = '';
    if (backdrop) {
      backdrop.classList.remove('is-dragging', 'is-open');
      backdrop.style.opacity = '';
      backdrop.hidden = true;
    }
    return;
  }
  setSidebarOpen(false);
}

/** @param {string} view The route's view name, such as `dashboard`. */
export function updateSidebarActive(view) {
  const activeKey =
    view === 'home'
      ? 'home'
      : view === 'move' || view === 'activity'
        ? 'move'
        : view === 'profile'
          ? 'profile'
          : view === 'data'
            ? 'data'
            : view === 'settings'
              ? 'settings'
              : 'sleep';
  /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#app-sidebar [data-sidebar-route]')).forEach(
    (a) => {
      a.classList.toggle('active', a.dataset.sidebarRoute === activeKey);
    },
  );
}

export function setupSidebar() {
  const { sidebar, backdrop, trigger } = getSidebarEls();
  if (!sidebar || !backdrop) return;

  trigger?.addEventListener('click', () => setSidebarOpen(!state.sidebarOpen));
  document.getElementById('sidebar-close')?.addEventListener('click', closeSidebar);
  backdrop.addEventListener('click', closeSidebar);
  sidebar.querySelectorAll('a, [data-sidebar-close]').forEach((el) => {
    el.addEventListener('click', () => closeSidebar());
  });

  // Left-edge swipe-to-open and swipe-left-to-close for touch / tablet devices
  const EDGE_ZONE_PX = 56;
  const LOCK_PX = 10;
  /**
   * The touch being tracked: opening from the left edge or closing the open sidebar.
   * @type {{ mode: 'open' | 'close', startX: number, startY: number, lastX: number, startTime: number,
   *   locked: boolean, wasDragging: boolean, width: number } | null}
   */
  let gesture = null;

  const resetGesture = () => {
    if (!gesture) return;
    const { wasDragging } = gesture;
    gesture = null;
    if (wasDragging) {
      sidebar.classList.remove('is-dragging');
      backdrop.classList.remove('is-dragging');
      sidebar.style.transform = '';
      backdrop.style.opacity = '';
    }
  };

  window.addEventListener(
    'touchstart',
    (ev) => {
      if (ev.touches.length !== 1) {
        resetGesture();
        return;
      }
      if (state.expandedChart || state.activeStampModal || state.activeStampConfirm) return;
      const t = ev.touches[0];
      if (!state.sidebarOpen) {
        if (t.clientX > EDGE_ZONE_PX) return;
        if (hasScrolledHorizontalAncestor(ev.target)) return;
        gesture = {
          mode: 'open',
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          startTime: performance.now(),
          locked: false,
          wasDragging: false,
          width: sidebar.getBoundingClientRect().width || 290,
        };
      } else {
        gesture = {
          mode: 'close',
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          startTime: performance.now(),
          locked: false,
          wasDragging: false,
          width: sidebar.getBoundingClientRect().width || 290,
        };
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'touchmove',
    (ev) => {
      if (!gesture || ev.touches.length !== 1) return;
      const t = ev.touches[0];
      const dx = t.clientX - gesture.startX;
      const dy = t.clientY - gesture.startY;
      gesture.lastX = t.clientX;

      if (!gesture.locked) {
        if (Math.hypot(dx, dy) < LOCK_PX) return;
        const isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
        const rightDir = gesture.mode === 'open' ? dx > 0 : dx < 0;
        if (!isHorizontal || !rightDir) {
          gesture = null;
          return;
        }
        gesture.locked = true;
        gesture.wasDragging = true;
        sidebar.classList.add('is-dragging');
        backdrop.classList.add('is-dragging');
        backdrop.hidden = false;
      }

      ev.preventDefault();
      const w = gesture.width;
      const progress =
        gesture.mode === 'open' ? Math.max(0, Math.min(1, dx / w)) : Math.max(0, Math.min(1, 1 + dx / w));
      const offsetX = (progress - 1) * w;
      sidebar.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
      backdrop.style.opacity = String(progress.toFixed(3));
    },
    { passive: false },
  );

  const finishGesture = () => {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    if (!g.wasDragging) return;
    const dx = g.lastX - g.startX;
    const elapsed = Math.max(1, performance.now() - g.startTime);
    const vx = dx / elapsed;
    const shouldOpen =
      g.mode === 'open' ? dx > g.width * 0.28 || vx > 0.35 : !(Math.abs(dx) > g.width * 0.26 || vx < -0.35);
    setSidebarOpen(shouldOpen);
  };

  window.addEventListener('touchend', finishGesture, { passive: true });
  window.addEventListener(
    'touchcancel',
    () => {
      if (!gesture) return;
      const shouldStayOpen = state.sidebarOpen;
      resetGesture();
      setSidebarOpen(shouldStayOpen);
    },
    { passive: true },
  );
}
