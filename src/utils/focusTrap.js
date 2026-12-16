/**
 * Focus Trap & Background Inert Manager
 *
 * Guarantees that while the command palette dialog is open:
 *  1. Tab / Shift+Tab cycles strictly inside visible focusable dialog controls.
 *  2. Background page elements are marked `inert` + `aria-hidden="true"`.
 *  3. Focus is captured prior to open and restored back to the exact triggering
 *     element when the dialog closes.
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled]):not([aria-disabled="true"])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Returns all currently visible, keyboard-focusable elements within `container`.
 * @param {HTMLElement} container
 * @returns {HTMLElement[]}
 */
export function getFocusableElements(container) {
  if (!container) return [];
  const candidates = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => {
    if (el.hidden || el.closest('[hidden]')) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return el.getClientRects().length > 0;
  });
}

/**
 * Creates a reusable focus trap bound to a modal dialog and background root.
 * @param {object} options
 * @param {HTMLElement} options.container - The dialog container element.
 * @param {HTMLElement | null} options.backgroundEl - Page wrapper to mark inert while open.
 * @param {HTMLElement | null} [options.fallbackTriggerEl] - Used only if trigger was document.body.
 */
export function createFocusTrap({ container, backgroundEl, fallbackTriggerEl = null }) {
  let active = false;
  let returnFocusEl = null;

  function setBackgroundInert(isInert) {
    if (!backgroundEl) return;
    if ('inert' in backgroundEl) {
      backgroundEl.inert = isInert;
    }
    if (isInert) {
      backgroundEl.setAttribute('aria-hidden', 'true');
    } else {
      backgroundEl.removeAttribute('aria-hidden');
    }
  }

  function handleKeydown(event) {
    if (!active || event.key !== 'Tab' || event.defaultPrevented) return;

    const focusables = getFocusableElements(container);
    if (focusables.length === 0) {
      event.preventDefault();
      container.focus();
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const current = document.activeElement;

    if (event.shiftKey) {
      if (current === first || !container.contains(current)) {
        event.preventDefault();
        last.focus();
      }
    } else if (current === last || !container.contains(current)) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleFocusIn(event) {
    if (!active) return;
    if (!container.contains(event.target)) {
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    }
  }

  /**
   * Activates the focus trap and moves initial focus inside the dialog.
   * @param {object} [params]
   * @param {HTMLElement | null} [params.triggerEl] - Explicit element that triggered opening.
   * @param {HTMLElement | null} [params.initialFocusEl] - Target inside dialog to focus first.
   */
  function activate({ triggerEl = null, initialFocusEl = null } = {}) {
    if (active) return;

    const candidate =
      triggerEl instanceof HTMLElement
        ? triggerEl
        : document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;

    if (candidate && candidate !== document.body && candidate !== document.documentElement) {
      returnFocusEl = candidate;
    } else {
      returnFocusEl = fallbackTriggerEl;
    }

    active = true;
    setBackgroundInert(true);

    container.addEventListener('keydown', handleKeydown);
    document.addEventListener('focusin', handleFocusIn);

    const target =
      initialFocusEl instanceof HTMLElement
        ? initialFocusEl
        : getFocusableElements(container)[0] || container;

    if (target && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    }

    // Fallback check on next frame in case browser layout deferred visibility
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (
          active &&
          target &&
          document.activeElement !== target &&
          typeof target.focus === 'function'
        ) {
          target.focus({ preventScroll: true });
        }
      });
    }
  }

  /**
   * Deactivates the trap, removes background inertness, and restores exact trigger focus.
   */
  function deactivate() {
    if (!active) return;
    active = false;

    container.removeEventListener('keydown', handleKeydown);
    document.removeEventListener('focusin', handleFocusIn);
    setBackgroundInert(false);

    const targetToRestore = returnFocusEl;
    returnFocusEl = null;

    if (
      targetToRestore &&
      targetToRestore.isConnected &&
      typeof targetToRestore.focus === 'function'
    ) {
      targetToRestore.focus({ preventScroll: true });
    }
  }

  return {
    activate,
    deactivate,
    isActive: () => active,
  };
}
