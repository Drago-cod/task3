import { createFocusTrap } from '../utils/focusTrap.js';

/**
 * Checks whether the event target is an editable text field where single-key
 * shortcuts like `/` must not hijack typing.
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
export function isEditableElement(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

/**
 * Accessible Modal Shell for the GitHub Command Palette.
 * Manages open/close lifecycle, keyboard triggers (Ctrl+K, Cmd+K, /),
 * Escape & backdrop dismissal, scroll locking, and focus restoration.
 */
export class ModalShell {
  /**
   * @param {object} config
   * @param {HTMLElement} config.backdropEl
   * @param {HTMLElement} config.dialogEl
   * @param {HTMLElement} config.inputEl
   * @param {HTMLElement | null} config.backgroundEl
   * @param {HTMLElement[]} [config.triggerEls]
   * @param {HTMLElement | null} [config.closeBtnEl]
   * @param {() => void} [config.onOpen]
   * @param {() => void} [config.onClose]
   */
  constructor({
    backdropEl,
    dialogEl,
    inputEl,
    backgroundEl,
    triggerEls = [],
    closeBtnEl = null,
    onOpen = null,
    onClose = null,
  }) {
    this.backdropEl = backdropEl;
    this.dialogEl = dialogEl;
    this.inputEl = inputEl;
    this.triggerEls = triggerEls.filter(Boolean);
    this.closeBtnEl = closeBtnEl;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.isOpen = false;

    this.focusTrap = createFocusTrap({
      container: dialogEl,
      backgroundEl,
      fallbackTriggerEl: this.triggerEls[0] || null,
    });

    this._handleGlobalKeydown = this._handleGlobalKeydown.bind(this);
    this._handleBackdropMouseDown = this._handleBackdropMouseDown.bind(this);
    this._handleCloseClick = this._handleCloseClick.bind(this);

    this._bindEvents();
  }

  _bindEvents() {
    document.addEventListener('keydown', this._handleGlobalKeydown);
    this.backdropEl.addEventListener('mousedown', this._handleBackdropMouseDown);

    if (this.closeBtnEl) {
      this.closeBtnEl.addEventListener('click', this._handleCloseClick);
    }

    for (const btn of this.triggerEls) {
      btn.addEventListener('click', (event) => {
        this.open({ triggerEl: event.currentTarget });
      });
    }
  }

  _handleGlobalKeydown(event) {
    const key = event.key.toLowerCase();

    // Ctrl+K / Cmd+K toggles the palette from anywhere
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'k') {
      event.preventDefault();
      if (this.isOpen) {
        this.close();
      } else {
        this.open({ triggerEl: document.activeElement });
      }
      return;
    }

    // Pressing `/` outside editable fields opens the palette
    if (
      !this.isOpen &&
      event.key === '/' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !isEditableElement(event.target)
    ) {
      event.preventDefault();
      this.open({ triggerEl: document.activeElement });
      return;
    }

    // Escape closes the modal cleanly and restores focus
    if (this.isOpen && event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  _handleBackdropMouseDown(event) {
    // Only dismiss when clicking directly on the backdrop scrim, not inside the dialog
    if (event.target === this.backdropEl) {
      event.preventDefault();
      this.close();
    }
  }

  _handleCloseClick() {
    this.close();
  }

  _syncTriggerAria(expanded) {
    for (const btn of this.triggerEls) {
      if (btn.hasAttribute('aria-expanded')) {
        btn.setAttribute('aria-expanded', String(expanded));
      }
    }
    if (this.inputEl && this.inputEl.getAttribute('role') === 'combobox') {
      this.inputEl.setAttribute('aria-expanded', String(expanded));
    }
  }

  /**
   * Opens the modal dialog and activates the focus trap.
   * @param {object} [options]
   * @param {HTMLElement | null} [options.triggerEl]
   */
  open({ triggerEl = null } = {}) {
    if (this.isOpen) {
      this.inputEl.focus({ preventScroll: true });
      return;
    }

    this.isOpen = true;
    this.backdropEl.hidden = false;
    document.body.style.overflow = 'hidden';
    this._syncTriggerAria(true);

    this.focusTrap.activate({
      triggerEl,
      initialFocusEl: this.inputEl,
    });

    if (typeof this.onOpen === 'function') {
      this.onOpen();
    }
  }

  /**
   * Closes the modal dialog and restores focus to the triggering element.
   */
  close() {
    if (!this.isOpen) return;

    this.isOpen = false;
    this.backdropEl.hidden = true;
    document.body.style.overflow = '';
    this._syncTriggerAria(false);

    this.focusTrap.deactivate();

    if (typeof this.onClose === 'function') {
      this.onClose();
    }
  }
}
