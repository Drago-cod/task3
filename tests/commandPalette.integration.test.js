import test from 'node:test';
import assert from 'node:assert/strict';
import { ModalShell, isEditableElement } from '../src/components/ModalShell.js';
import { CommandPalette } from '../src/components/CommandPalette.js';
import { SIMULATION_MODES } from '../src/services/repositoryService.js';

/**
 * Minimal, zero-dependency DOM harness to exercise ModalShell, focusTrap,
 * and CommandPalette directly under `node --test`.
 */
function createDomHarness() {
  const docListeners = new Map();
  let activeElement = null;

  class MockEvent {
    constructor(type, props = {}) {
      this.type = type;
      this.defaultPrevented = false;
      this.target = null;
      this.currentTarget = null;
      Object.assign(this, props);
    }
    preventDefault() {
      this.defaultPrevented = true;
    }
  }

  class MockNode {
    constructor(nodeType, text = '') {
      this.nodeType = nodeType;
      this.parentNode = null;
      this._text = text;
    }
    get textContent() {
      return this._text;
    }
    set textContent(val) {
      this._text = String(val ?? '');
    }
  }

  class MockElement extends MockNode {
    constructor(tagName) {
      super(1);
      this.tagName = tagName.toUpperCase();
      this.id = '';
      this.className = '';
      this.hidden = false;
      this.disabled = false;
      this.inert = false;
      this.isContentEditable = false;
      this.isConnected = true;
      this.value = '';
      this.placeholder = '';
      this.title = '';
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.style = {};
      this.dataset = {};
      this.attributes = new Map();
      this.children = [];
      this.childNodes = [];
      this.listeners = new Map();
      this.scrollIntoViewCalls = [];
      this.classList = {
        add: (...cls) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.add(c);
          this.className = Array.from(set).join(' ');
        },
        remove: (...cls) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          this.className = Array.from(set).join(' ');
        },
        contains: (c) => this.className.split(/\s+/).includes(c),
      };
    }

    get textContent() {
      if (this.childNodes.length === 0) return this._text;
      return this.childNodes.map((n) => n.textContent).join('');
    }

    set textContent(val) {
      this.children = [];
      this.childNodes = [];
      this._text = String(val ?? '');
    }

    setAttribute(name, value) {
      const str = String(value);
      this.attributes.set(name, str);
      if (name === 'id') this.id = str;
      if (name === 'class') this.className = str;
      if (name === 'tabindex') this.tabIndex = Number(str);
    }

    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    hasAttribute(name) {
      return this.attributes.has(name);
    }

    removeAttribute(name) {
      this.attributes.delete(name);
    }

    appendChild(child) {
      child.parentNode = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) {
        this.children.push(child);
      }
      return child;
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selectorList) {
      const selectors = selectorList.split(',').map((s) => s.trim());
      const out = [];
      const visit = (el) => {
        for (const child of el.children) {
          if (selectors.some((sel) => matchesSimpleSelector(child, sel))) {
            out.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }

    getClientRects() {
      return this.hidden ? [] : [{ width: 100, height: 24 }];
    }

    focus() {
      activeElement = this;
    }

    scrollIntoView(opts) {
      this.scrollIntoViewCalls.push(opts);
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(event) {
      event.target = event.target || this;
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const handlers = cur.listeners?.get(event.type);
        if (handlers) {
          for (const fn of Array.from(handlers)) {
            fn(event);
          }
        }
        cur = cur.parentNode;
      }
      const docHandlers = docListeners.get(event.type);
      if (docHandlers) {
        event.currentTarget = mockDocument;
        for (const fn of Array.from(docHandlers)) {
          fn(event);
        }
      }
      return !event.defaultPrevented;
    }
  }

  function matchesSimpleSelector(el, sel) {
    if (sel === '[hidden]') return Boolean(el.hidden);
    if (sel === '[role="option"]') return el.getAttribute('role') === 'option';
    if (sel === '[role="alert"]') return el.getAttribute('role') === 'alert';
    if (sel === '[role="status"]') return el.getAttribute('role') === 'status';
    if (sel === 'mark.cmd-match') return el.tagName === 'MARK' && el.classList.contains('cmd-match');
    if (sel === '.scope-chip') return el.classList.contains('scope-chip');
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('button')) return el.tagName === 'BUTTON' && !el.disabled;
    if (sel.startsWith('input')) return el.tagName === 'INPUT' && !el.disabled;
    if (sel.startsWith('a[href]')) return el.tagName === 'A' && el.hasAttribute('href');
    if (sel.startsWith('[tabindex]')) {
      const ti = el.getAttribute('tabindex');
      return ti !== null && ti !== '-1';
    }
    return false;
  }

  const body = new MockElement('body');
  const docEl = new MockElement('html');
  docEl.appendChild(body);
  activeElement = body;

  const mockDocument = {
    body,
    documentElement: docEl,
    get activeElement() {
      return activeElement;
    },
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    createTextNode: (txt) => new MockNode(3, txt),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      event.target = event.target || activeElement || body;
      const handlers = docListeners.get(event.type);
      if (handlers) {
        for (const fn of Array.from(handlers)) fn(event);
      }
    },
  };

  globalThis.HTMLElement = MockElement;
  globalThis.document = mockDocument;
  globalThis.window = {
    location: { href: 'http://127.0.0.1:8765/' },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    localStorage: {
      _map: new Map(),
      getItem(k) {
        return this._map.has(k) ? this._map.get(k) : null;
      },
      setItem(k, v) {
        this._map.set(k, String(v));
      },
    },
  };
  globalThis.requestAnimationFrame = (cb) => {
    cb();
    return 1;
  };

  // Build component DOM tree
  const appShell = mockDocument.createElement('div');
  appShell.id = 'app-shell';
  const triggerBtn = mockDocument.createElement('button');
  triggerBtn.id = 'palette-trigger-btn';
  triggerBtn.setAttribute('aria-expanded', 'false');
  const heroBtn = mockDocument.createElement('button');
  heroBtn.id = 'hero-open-btn';
  const externalInput = mockDocument.createElement('input');
  externalInput.id = 'external-search';
  appShell.appendChild(triggerBtn);
  appShell.appendChild(heroBtn);
  appShell.appendChild(externalInput);
  body.appendChild(appShell);

  const backdropEl = mockDocument.createElement('div');
  backdropEl.id = 'palette-backdrop';
  backdropEl.hidden = true;

  const dialogEl = mockDocument.createElement('div');
  dialogEl.id = 'command-palette-dialog';
  dialogEl.setAttribute('role', 'dialog');
  dialogEl.setAttribute('aria-modal', 'true');
  dialogEl.setAttribute('tabindex', '-1');

  const scopeSlotEl = mockDocument.createElement('div');
  const inputEl = mockDocument.createElement('input');
  inputEl.id = 'palette-input';
  inputEl.setAttribute('role', 'combobox');
  inputEl.setAttribute('aria-expanded', 'false');

  const clearQueryBtnEl = mockDocument.createElement('button');
  clearQueryBtnEl.id = 'palette-clear-btn';
  clearQueryBtnEl.hidden = true;

  const closeBtnEl = mockDocument.createElement('button');
  closeBtnEl.id = 'palette-close-btn';

  const statusSlotEl = mockDocument.createElement('div');
  const listboxEl = mockDocument.createElement('div');
  listboxEl.id = 'palette-listbox';
  listboxEl.setAttribute('role', 'listbox');
  listboxEl.setAttribute('aria-busy', 'false');

  const liveRegionEl = mockDocument.createElement('div');
  const footerStatusEl = mockDocument.createElement('span');

  dialogEl.appendChild(scopeSlotEl);
  dialogEl.appendChild(inputEl);
  dialogEl.appendChild(clearQueryBtnEl);
  dialogEl.appendChild(closeBtnEl);
  dialogEl.appendChild(statusSlotEl);
  dialogEl.appendChild(listboxEl);
  dialogEl.appendChild(liveRegionEl);
  dialogEl.appendChild(footerStatusEl);
  backdropEl.appendChild(dialogEl);
  body.appendChild(backdropEl);

  let theme = 'dark';
  const executed = [];
  let palette = null;

  const modalShell = new ModalShell({
    backdropEl,
    dialogEl,
    inputEl,
    backgroundEl: appShell,
    triggerEls: [triggerBtn, heroBtn],
    closeBtnEl,
    onOpen: () => palette?.handleOpen(),
  });

  palette = new CommandPalette({
    modalShell,
    inputEl,
    scopeSlotEl,
    clearQueryBtnEl,
    statusSlotEl,
    listboxEl,
    liveRegionEl,
    footerStatusEl,
    getTheme: () => theme,
    setTheme: (next) => {
      theme = next;
      return theme;
    },
    onExecute: (rec) => executed.push(rec),
  });

  return {
    MockEvent,
    mockDocument,
    appShell,
    triggerBtn,
    heroBtn,
    externalInput,
    backdropEl,
    dialogEl,
    scopeSlotEl,
    inputEl,
    clearQueryBtnEl,
    closeBtnEl,
    statusSlotEl,
    listboxEl,
    modalShell,
    palette,
    executed,
    getTheme: () => theme,
  };
}

test('Modal lifecycle: Ctrl+K, / guard in inputs, focus trap, and exact focus restoration', () => {
  const h = createDomHarness();

  // `/` ignored while focused inside an editable input
  assert.equal(isEditableElement(h.externalInput), true);
  h.externalInput.focus();
  h.externalInput.dispatchEvent(new h.MockEvent('keydown', { key: '/' }));
  assert.equal(h.modalShell.isOpen, false);

  // `Ctrl+K` from heroBtn opens modal, sets background inert, and focuses search input
  h.heroBtn.focus();
  h.heroBtn.dispatchEvent(new h.MockEvent('keydown', { key: 'k', ctrlKey: true }));
  assert.equal(h.modalShell.isOpen, true);
  assert.equal(h.appShell.inert, true);
  assert.equal(h.appShell.getAttribute('aria-hidden'), 'true');
  assert.equal(h.mockDocument.activeElement, h.inputEl);
  assert.equal(h.inputEl.getAttribute('aria-expanded'), 'true');

  // Shift+Tab from first focusable wraps to last focusable inside modal (closeBtnEl)
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'Tab', shiftKey: true }));
  assert.equal(h.mockDocument.activeElement, h.closeBtnEl);

  // Tab from last focusable wraps back to inputEl (never escapes behind backdrop)
  h.closeBtnEl.dispatchEvent(new h.MockEvent('keydown', { key: 'Tab', shiftKey: false }));
  assert.equal(h.mockDocument.activeElement, h.inputEl);

  // Escape closes modal, clears inert, and restores focus to exact triggering button (heroBtn)
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'Escape' }));
  assert.equal(h.modalShell.isOpen, false);
  assert.equal(h.appShell.inert, false);
  assert.equal(h.mockDocument.activeElement, h.heroBtn);
});

test('Keyboard listbox nav: ArrowDown/ArrowUp wrap-around, Home/End, aria-activedescendant, scrollIntoView', async () => {
  const h = createDomHarness();
  h.modalShell.open({ triggerEl: h.triggerBtn });
  await new Promise((r) => setTimeout(r, 240));

  const total = h.palette.renderedOptions.length;
  assert.ok(total > 5);
  assert.equal(h.palette.activeIndex, 0);
  assert.equal(h.inputEl.getAttribute('aria-activedescendant'), h.palette.renderedOptions[0].id);

  // ArrowUp from index 0 wraps around to last option
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'ArrowUp' }));
  assert.equal(h.palette.activeIndex, total - 1);
  assert.equal(
    h.inputEl.getAttribute('aria-activedescendant'),
    h.palette.renderedOptions[total - 1].id,
  );
  assert.deepEqual(h.palette.renderedOptions[total - 1].element.scrollIntoViewCalls.at(-1), {
    block: 'nearest',
  });

  // ArrowDown from last option wraps around to index 0
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'ArrowDown' }));
  assert.equal(h.palette.activeIndex, 0);

  // End jumps to last, Home jumps back to first
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'End' }));
  assert.equal(h.palette.activeIndex, total - 1);
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'Home' }));
  assert.equal(h.palette.activeIndex, 0);
});

test('Scoped drill-down (repo + > commands), match highlighting, Backspace pop, and command execution', async () => {
  const h = createDomHarness();
  h.modalShell.open({ triggerEl: h.triggerBtn });
  await new Promise((r) => setTimeout(r, 240));

  // Filter for smis-portal and confirm <mark class="cmd-match"> highlights
  h.inputEl.value = 'smis';
  h.inputEl.dispatchEvent(new h.MockEvent('input'));
  const marks = h.listboxEl.querySelectorAll('mark.cmd-match');
  assert.ok(marks.length > 0);
  assert.equal(marks[0].textContent.toLowerCase(), 'smis');

  // Press Tab on active drillable repository to enter repo scope chip
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'Tab' }));
  assert.equal(h.palette.scope?.type, 'repo');
  assert.equal(h.palette.scope?.label, 'drago-cod/smis-portal');
  assert.ok(h.scopeSlotEl.querySelector('.scope-chip'));

  const repoTitles = h.palette.renderedOptions.map((o) => o.item.title);
  for (const required of ['Code', 'Issues', 'Pull Requests', 'Actions', 'Settings']) {
    assert.ok(repoTitles.includes(required), `Missing repo sub-nav item: ${required}`);
  }

  // Backspace on empty input pops back to Global Scope
  h.inputEl.value = '';
  h.inputEl.selectionStart = 0;
  h.inputEl.selectionEnd = 0;
  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'Backspace' }));
  assert.equal(h.palette.scope, null);

  // Typing `>` activates Commands scope chip and executing Switch Theme flips theme & closes modal
  h.inputEl.value = '>switch theme';
  h.inputEl.dispatchEvent(new h.MockEvent('input'));
  assert.equal(h.palette.scope?.type, 'commands');
  assert.equal(h.palette.renderedOptions[0].item.title, 'Switch Theme');

  h.inputEl.dispatchEvent(new h.MockEvent('keydown', { key: 'Enter' }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.modalShell.isOpen, false);
  assert.equal(h.getTheme(), 'light');
  assert.equal(h.executed.length, 1);
  assert.equal(h.executed[0].title, 'Switch Theme');
  assert.equal(h.mockDocument.activeElement, h.triggerBtn);
});

test('Explicit Loading, Empty (Clear Filter), and HTTP 503 Failure (local fallback + Retry recovery)', async () => {
  const h = createDomHarness();

  // Trigger HTTP 503 Error mode
  h.palette.applySimulationMode(SIMULATION_MODES.ERROR, {
    openModal: true,
    triggerEl: h.triggerBtn,
  });

  // Immediately enters Loading state with role="status" and aria-busy="true"
  assert.equal(h.listboxEl.getAttribute('aria-busy'), 'true');
  assert.ok(h.statusSlotEl.querySelector('[role="status"]'));

  // Wait for simulated 503 error to reject
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(h.listboxEl.getAttribute('aria-busy'), 'false');
  const alertEl = h.statusSlotEl.querySelector('[role="alert"]');
  assert.ok(alertEl, 'Expected role="alert" banner on HTTP 503 failure');
  assert.match(alertEl.textContent, /HTTP 503 Service Unavailable/);
  assert.match(alertEl.textContent, /Local navigation commands remain available/);

  // Local Quick Actions remain available while offline
  assert.ok(h.palette.renderedOptions.some((o) => o.item.title === 'Switch Theme'));

  // Click Retry Sync button and verify clean recovery
  const retryBtn = h.statusSlotEl.querySelector('#palette-retry-sync-btn');
  assert.ok(retryBtn);
  retryBtn.dispatchEvent(new h.MockEvent('click'));
  assert.equal(h.listboxEl.getAttribute('aria-busy'), 'true');

  await new Promise((r) => setTimeout(r, 650));
  assert.equal(h.palette.syncStatus, 'ready');
  assert.equal(h.statusSlotEl.querySelector('[role="alert"]'), null);
  assert.ok(h.palette.repositories.some((r) => r.fullName === 'drago-cod/esp32-greenhouse'));

  // Verify neutral Empty State and working Clear Filter button
  h.inputEl.value = 'no-such-command-999';
  h.inputEl.dispatchEvent(new h.MockEvent('input'));
  assert.equal(h.palette.renderedOptions.length, 0);
  assert.match(
    h.listboxEl.textContent,
    /No matching commands or repositories for 'no-such-command-999'/,
  );

  const clearFilterBtn = h.listboxEl.querySelector('#palette-clear-filter-btn');
  assert.ok(clearFilterBtn);
  clearFilterBtn.dispatchEvent(new h.MockEvent('click'));
  assert.equal(h.inputEl.value, '');
  assert.ok(h.palette.renderedOptions.length > 5);
  assert.equal(h.mockDocument.activeElement, h.inputEl);
});
