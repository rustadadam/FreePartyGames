// Keeps focused text boxes visible when a mobile virtual keyboard opens.
// - On browsers where the layout viewport stays full height (iOS Safari, Android resizes-visual),
//   sets `--vvh` (visual viewport height) and `--kb` (keyboard occlusion) on `:root` and toggles
//   `is-kb-open` so fixed/sticky bottom docks unstick and the page gains bottom scroll room.
// - On browsers that shrink the layout viewport (Android resizes-content), detects the shrink
//   while a text input has focus so sticky docks still unstick instead of covering inputs.
// - Scrolls the focused input into the visual viewport, clear of `.phone-head` and `.banner`.

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'password', 'number']);
const KEYBOARD_MIN_PX = 80;
const SHRINK_MIN_PX = 100;
const TOP_MARGIN_PX = 12;
const BOTTOM_MARGIN_PX = 20;

function isTextEntry(el: Element | null): el is HTMLElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
  if (el instanceof HTMLInputElement) {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    return TEXT_INPUT_TYPES.has(type) && !el.disabled && !el.readOnly;
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

function stickyTopClearance(vvTop: number): number {
  let clear = 0;
  for (const selector of ['.banner', '.phone-head']) {
    const el = document.querySelector(selector);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.top <= vvTop + 2 && r.bottom > vvTop) {
      clear = Math.max(clear, r.bottom - vvTop);
    }
  }
  return clear;
}

function scrollDelta(el: HTMLElement, deltaY: number): number {
  let remaining = deltaY;
  for (let parent = el.parentElement; parent && parent !== document.body && Math.abs(remaining) > 1; parent = parent.parentElement) {
    const oy = getComputedStyle(parent).overflowY;
    if (oy !== 'auto' && oy !== 'scroll') continue;
    const before = parent.scrollTop;
    parent.scrollTop += remaining;
    remaining -= parent.scrollTop - before;
  }
  if (Math.abs(remaining) > 1) {
    window.scrollBy({ top: remaining, behavior: 'auto' });
  }
  return remaining;
}

export function ensureInputVisible(el: HTMLElement): void {
  if (!document.contains(el) || !isTextEntry(el)) return;
  const vv = window.visualViewport;
  const vvTop = vv ? vv.offsetTop : 0;
  const vvHeight = vv ? vv.height : window.innerHeight;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;

  const safeTop = vvTop + stickyTopClearance(vvTop) + TOP_MARGIN_PX;
  const safeBottom = vvTop + vvHeight - BOTTOM_MARGIN_PX;
  const avail = Math.max(40, safeBottom - safeTop);

  let deltaY = 0;
  if (rect.bottom > safeBottom) {
    deltaY = rect.height <= avail ? rect.bottom - safeBottom : rect.top - safeTop;
  } else if (rect.top < safeTop) {
    deltaY = rect.top - safeTop;
  }

  if (Math.abs(deltaY) > 2) scrollDelta(el, deltaY);
}

export function installKeyboardGuard(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined;

  const root = document.documentElement;
  const vv = window.visualViewport;
  let restingHeight = vv ? vv.height : window.innerHeight;
  let clearTimer: number | null = null;
  let settleTimers: number[] = [];

  const clearSettle = () => {
    for (const id of settleTimers) window.clearTimeout(id);
    settleTimers = [];
  };

  const resetCss = () => {
    root.classList.remove('is-kb-open');
    root.style.removeProperty('--vvh');
    root.style.removeProperty('--kb');
  };

  const sync = (scrollFocused: boolean) => {
    const active = document.activeElement;
    const vvHeight = vv ? vv.height : window.innerHeight;
    if (!isTextEntry(active)) {
      restingHeight = vvHeight;
      resetCss();
      return;
    }

    const layoutHeight = root.clientHeight || window.innerHeight;
    const occlusion = Math.max(0, Math.round(layoutHeight - vvHeight));
    const shrank = Math.max(0, Math.round(restingHeight - vvHeight));
    const kbOpen = occlusion > KEYBOARD_MIN_PX || shrank > SHRINK_MIN_PX;

    if (kbOpen) {
      root.classList.add('is-kb-open');
      root.style.setProperty('--vvh', `${Math.round(vvHeight)}px`);
      root.style.setProperty('--kb', `${occlusion}px`);
    } else {
      restingHeight = vvHeight;
      resetCss();
    }

    if (scrollFocused) ensureInputVisible(active);
  };

  const scheduleSettle = () => {
    clearSettle();
    settleTimers = [0, 120, 300, 500].map((ms) => window.setTimeout(() => sync(true), ms));
  };

  const onFocusIn = (e: FocusEvent) => {
    if (clearTimer !== null) {
      window.clearTimeout(clearTimer);
      clearTimer = null;
    }
    if (!isTextEntry(e.target as Element | null)) return;
    sync(true);
    scheduleSettle();
  };

  const onFocusOut = () => {
    clearSettle();
    if (clearTimer !== null) window.clearTimeout(clearTimer);
    // Wait briefly so focus moving directly between two inputs does not flicker the layout.
    clearTimer = window.setTimeout(() => {
      clearTimer = null;
      sync(false);
    }, 60);
  };

  const onInput = (e: Event) => {
    if (isTextEntry(e.target as Element | null) && document.activeElement === e.target) {
      ensureInputVisible(e.target as HTMLElement);
    }
  };

  const onViewportResize = () => {
    const active = document.activeElement;
    if (!isTextEntry(active)) {
      restingHeight = vv ? vv.height : window.innerHeight;
      resetCss();
      return;
    }
    sync(true);
  };

  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('input', onInput);
  vv?.addEventListener('resize', onViewportResize);
  window.addEventListener('resize', onViewportResize);

  return () => {
    clearSettle();
    if (clearTimer !== null) window.clearTimeout(clearTimer);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    document.removeEventListener('input', onInput);
    vv?.removeEventListener('resize', onViewportResize);
    window.removeEventListener('resize', onViewportResize);
    resetCss();
  };
}
