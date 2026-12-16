import { createIcon } from './Icons.js';
import {
  LOCAL_PULL_REQUESTS,
  LOCAL_ISSUES,
  getQuickActions,
  getRepoScopeItems,
} from '../data/commands.js';
import { matchCommandItem, renderHighlightedText } from '../utils/fuzzyMatch.js';
import { loadRecents, recordRecent, clearRecents } from '../utils/recents.js';
import {
  fetchRemoteRepositories,
  SIMULATION_MODES,
  DEFAULT_EMPTY_DEMO_QUERY,
} from '../services/repositoryService.js';

/**
 * Core Command Palette controller:
 *  - Global Scope (Recent, Repositories, Pull Requests, Issues, Quick Actions)
 *  - Scoped Drill-Down (`>` Commands mode and Repository sub-navigation chips)
 *  - Fuzzy search filtering with character-level <mark> highlighting
 *  - WAI-ARIA 1.2 Combobox/Listbox keyboard navigation (ArrowDown/ArrowUp wrap-around,
 *    Home/End, Enter execute/drill, Tab drill-down, aria-activedescendant, scrollIntoView)
 *  - Explicit Loading (`role="status"` / `aria-busy="true"`), neutral Empty State
 *    with one-click Clear Filter, and recoverable HTTP 503 Failure State (`role="alert"`)
 */
export class CommandPalette {
  /**
   * @param {object} config
   * @param {import('./ModalShell.js').ModalShell} config.modalShell
   * @param {HTMLInputElement} config.inputEl
   * @param {HTMLElement} config.scopeSlotEl
   * @param {HTMLElement} config.clearQueryBtnEl
   * @param {HTMLElement} config.statusSlotEl
   * @param {HTMLElement} config.listboxEl
   * @param {HTMLElement | null} [config.liveRegionEl]
   * @param {HTMLElement | null} [config.footerStatusEl]
   * @param {() => string} config.getTheme
   * @param {(theme: string) => string} config.setTheme
   * @param {(result: object) => void} config.onExecute
   * @param {(state: { status: string, mode: string, repoCount: number, errorMessage: string | null }) => void} [config.onSyncStateChange]
   */
  constructor({
    modalShell,
    inputEl,
    scopeSlotEl,
    clearQueryBtnEl,
    statusSlotEl,
    listboxEl,
    liveRegionEl = null,
    footerStatusEl = null,
    getTheme,
    setTheme,
    onExecute,
    onSyncStateChange = null,
  }) {
    this.modalShell = modalShell;
    this.inputEl = inputEl;
    this.scopeSlotEl = scopeSlotEl;
    this.clearQueryBtnEl = clearQueryBtnEl;
    this.statusSlotEl = statusSlotEl;
    this.listboxEl = listboxEl;
    this.liveRegionEl = liveRegionEl;
    this.footerStatusEl = footerStatusEl;
    this.getTheme = getTheme;
    this.setTheme = setTheme;
    this.onExecute = onExecute;
    this.onSyncStateChange = onSyncStateChange;

    this.repositories = [];
    this.recents = loadRecents();
    /** @type {null | { type: 'commands', label: string, prefix: string } | { type: 'repo', label: string, repo: object }} */
    this.scope = null;
    this.query = '';
    this.renderedOptions = [];
    this.activeIndex = -1;

    // Async remote index state machine: 'idle' | 'loading' | 'ready' | 'error'
    this.syncStatus = 'idle';
    this.syncError = null;
    this.simulationMode = SIMULATION_MODES.NORMAL;
    this._abortController = null;

    // Prevents stationary pointer from hijacking highlight during keyboard scrolling
    this._lastPointerPos = { x: -1, y: -1 };

    this._bindEvents();
    this.render();
  }

  _bindEvents() {
    this.inputEl.addEventListener('input', () => {
      const value = this.inputEl.value;

      // Typing `>` at the start of Global Scope activates the Commands scope chip
      if (!this.scope && value.startsWith('>')) {
        this.setScope({ type: 'commands', label: 'Commands', prefix: '>' });
        const remainder = value.slice(1).trimStart();
        this.inputEl.value = remainder;
        this.query = remainder;
        this.render({ resetActive: true });
        return;
      }

      this.query = value;
      this.render({ resetActive: true });
    });

    this.inputEl.addEventListener('keydown', (event) => {
      this._handleInputKeydown(event);
    });

    // Real pointer movement updates active option without colliding with keyboard scroll
    this.listboxEl.addEventListener('pointermove', (event) => {
      if (
        event.clientX === this._lastPointerPos.x &&
        event.clientY === this._lastPointerPos.y
      ) {
        return;
      }
      this._lastPointerPos = { x: event.clientX, y: event.clientY };

      const optionEl = event.target.closest('[role="option"]');
      if (!optionEl) return;
      const idx = Number(optionEl.dataset.index);
      if (Number.isInteger(idx) && idx !== this.activeIndex) {
        this.setActiveIndex(idx, { scroll: false });
      }
    });

    if (this.clearQueryBtnEl) {
      this.clearQueryBtnEl.addEventListener('click', () => {
        this.inputEl.value = '';
        this.query = '';
        this.render({ resetActive: true });
        this.inputEl.focus({ preventScroll: true });
      });
    }
  }

  _handleInputKeydown(event) {
    const count = this.renderedOptions.length;

    if (event.key === 'ArrowDown') {
      if (count === 0) return;
      event.preventDefault();
      const next = this.activeIndex < 0 ? 0 : (this.activeIndex + 1) % count;
      this.setActiveIndex(next, { scroll: true });
      return;
    }

    if (event.key === 'ArrowUp') {
      if (count === 0) return;
      event.preventDefault();
      const prev = this.activeIndex <= 0 ? count - 1 : this.activeIndex - 1;
      this.setActiveIndex(prev, { scroll: true });
      return;
    }

    if (event.key === 'Home') {
      if (count === 0) return;
      event.preventDefault();
      this.setActiveIndex(0, { scroll: true });
      return;
    }

    if (event.key === 'End') {
      if (count === 0) return;
      event.preventDefault();
      this.setActiveIndex(count - 1, { scroll: true });
      return;
    }

    if (event.key === 'Enter') {
      if (count === 0 || this.activeIndex < 0 || this.activeIndex >= count) return;
      event.preventDefault();
      this.activateItem(this.renderedOptions[this.activeIndex].item);
      return;
    }

    // Tab drills into a scoped item when active (otherwise falls through to modal focus trap)
    if (event.key === 'Tab' && !event.shiftKey) {
      const activeEntry = this.renderedOptions[this.activeIndex];
      if (!this.scope && activeEntry && activeEntry.item && activeEntry.item.drillable) {
        const repo = this._resolveRepoForItem(activeEntry.item);
        if (repo) {
          event.preventDefault();
          this.recents = recordRecent(repo, this.recents);
          this.setScope({ type: 'repo', label: repo.fullName, repo });
          return;
        }
      }
    }

    // Backspace on an empty input pops the active scope chip back to Global Scope
    if (
      event.key === 'Backspace' &&
      this.scope &&
      this.inputEl.value === '' &&
      this.inputEl.selectionStart === 0 &&
      this.inputEl.selectionEnd === 0
    ) {
      event.preventDefault();
      this.clearScope();
    }
  }

  /**
   * Configures simulation mode and triggers an explicit sync when requested.
   * @param {string} mode - 'normal' | 'slow' | 'empty' | 'error'
   * @param {{ openModal?: boolean, triggerEl?: HTMLElement | null, presetQuery?: string | null }} [options]
   */
  applySimulationMode(mode, { openModal = false, triggerEl = null, presetQuery = null } = {}) {
    this.simulationMode = mode;

    // Reset scope when switching simulation scenarios
    this.scope = null;
    this._renderScopeChip();
    this._updateInputPlaceholder();

    if (mode === SIMULATION_MODES.EMPTY) {
      const emptyQuery = presetQuery ?? DEFAULT_EMPTY_DEMO_QUERY;
      this.inputEl.value = emptyQuery;
      this.query = emptyQuery;
    } else if (presetQuery !== null) {
      this.inputEl.value = presetQuery;
      this.query = presetQuery;
    } else {
      this.inputEl.value = '';
      this.query = '';
    }

    // Force a fresh remote index fetch before opening modal so handleOpen won't double-fetch
    this.syncRemoteRepositories({ isRetry: false, force: true });

    if (openModal) {
      this.modalShell.open({ triggerEl });
    }
  }

  /**
   * Fetches remote repository metadata asynchronously with race-safe cancellation.
   * @param {{ isRetry?: boolean, force?: boolean }} [options]
   */
  async syncRemoteRepositories({ isRetry = false, force = false } = {}) {
    if (!force && !isRetry && this.syncStatus === 'ready' && this.repositories.length > 0) {
      this.render({ resetActive: true });
      return;
    }

    if (this._abortController) {
      this._abortController.abort();
    }
    const controller = new AbortController();
    this._abortController = controller;

    this.syncStatus = 'loading';
    this.syncError = null;
    if (!isRetry) {
      this.repositories = [];
    }
    this._emitSyncState();
    this.render({ resetActive: true });
    if (isRetry && this.modalShell.isOpen) {
      this.inputEl.focus({ preventScroll: true });
    }
    this.announce(
      isRetry
        ? 'Reconnecting to remote repository index...'
        : 'Loading remote repositories...',
    );

    try {
      const repos = await fetchRemoteRepositories({
        mode: this.simulationMode,
        isRetry,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      this.repositories = repos;
      this.syncStatus = 'ready';
      this.syncError = null;
      if (isRetry && this.simulationMode === SIMULATION_MODES.ERROR) {
        this.simulationMode = SIMULATION_MODES.NORMAL;
      }
      this._emitSyncState();
      this.render({ resetActive: true });
      this.announce(`Remote repositories synced. ${repos.length} repositories available.`);

      if (this.modalShell.isOpen) {
        this.inputEl.focus({ preventScroll: true });
      }
    } catch (error) {
      if (error && error.name === 'AbortError') return;

      this.repositories = [];
      this.syncStatus = 'error';
      this.syncError =
        error?.message || 'Failed to sync remote repositories (HTTP 503 Service Unavailable)';
      this._emitSyncState();
      this.render({ resetActive: true });
    }
  }

  _emitSyncState() {
    this._renderFooterStatus();
    if (typeof this.onSyncStateChange === 'function') {
      this.onSyncStateChange({
        status: this.syncStatus,
        mode: this.simulationMode,
        repoCount: this.repositories.length,
        errorMessage: this.syncError,
      });
    }
  }

  _renderFooterStatus() {
    if (!this.footerStatusEl) return;
    this.footerStatusEl.className = 'palette-sync-status';

    if (this.syncStatus === 'loading') {
      this.footerStatusEl.classList.add('palette-sync-status--loading');
      this.footerStatusEl.textContent = 'Syncing index…';
    } else if (this.syncStatus === 'error') {
      this.footerStatusEl.classList.add('palette-sync-status--error');
      this.footerStatusEl.textContent = 'Remote index offline (503)';
    } else if (this.syncStatus === 'ready') {
      this.footerStatusEl.classList.add('palette-sync-status--ready');
      this.footerStatusEl.textContent = `Index synced (${this.repositories.length} repos)`;
    } else {
      this.footerStatusEl.textContent = 'Index idle';
    }
  }

  /**
   * Updates visual selection, `aria-selected`, `aria-activedescendant`, and scroll position.
   * @param {number} index
   * @param {{ scroll?: boolean }} [options]
   */
  setActiveIndex(index, { scroll = true } = {}) {
    const count = this.renderedOptions.length;
    if (count === 0 || index < 0 || index >= count) {
      this.activeIndex = -1;
      this.inputEl.removeAttribute('aria-activedescendant');
      return;
    }

    if (this.activeIndex >= 0 && this.activeIndex < count) {
      const prev = this.renderedOptions[this.activeIndex];
      prev.element.classList.remove('cmd-option--active');
      prev.element.setAttribute('aria-selected', 'false');
    }

    this.activeIndex = index;
    const active = this.renderedOptions[index];
    active.element.classList.add('cmd-option--active');
    active.element.setAttribute('aria-selected', 'true');
    this.inputEl.setAttribute('aria-activedescendant', active.id);

    if (scroll && typeof active.element.scrollIntoView === 'function') {
      active.element.scrollIntoView({ block: 'nearest' });
    }
  }

  announce(message) {
    if (!this.liveRegionEl) return;
    this.liveRegionEl.textContent = '';
    requestAnimationFrame(() => {
      this.liveRegionEl.textContent = message;
    });
  }

  /**
   * Triggered by ModalShell whenever the dialog opens.
   */
  handleOpen() {
    if (this.syncStatus === 'idle') {
      this.syncRemoteRepositories({ isRetry: false, force: false });
      return;
    }
    this.render({ resetActive: true });
  }

  /**
   * Clears both text filter and scope filter (used by the Empty State "Clear Filter" button).
   */
  clearFilters() {
    this.scope = null;
    this.query = '';
    this.inputEl.value = '';
    if (this.simulationMode === SIMULATION_MODES.EMPTY) {
      this.simulationMode = SIMULATION_MODES.NORMAL;
      this._emitSyncState();
    }
    this._renderScopeChip();
    this._updateInputPlaceholder();
    this.render({ resetActive: true });
    this.announce('Cleared filter and scope. Showing all available commands.');
    this.inputEl.focus({ preventScroll: true });
  }

  /**
   * Activates either Commands (`>`) scope or a Repository drill-down scope.
   */
  setScope(nextScope) {
    this.scope = nextScope;
    this.inputEl.value = '';
    this.query = '';
    this._renderScopeChip();
    this._updateInputPlaceholder();
    this.render({ resetActive: true });
    this.announce(
      `Entered ${nextScope.label} scope. ${this.renderedOptions.length} options available.`,
    );
    this.inputEl.focus({ preventScroll: true });
  }

  /**
   * Returns to Global Scope and keeps focus inside the search input.
   */
  clearScope() {
    if (!this.scope) return;
    const prevLabel = this.scope.label;
    this.scope = null;
    this._renderScopeChip();
    this._updateInputPlaceholder();
    this.render({ resetActive: true });
    this.announce(`Removed ${prevLabel} scope. Returned to Global Scope.`);
    this.inputEl.focus({ preventScroll: true });
  }

  _updateInputPlaceholder() {
    if (!this.scope) {
      this.inputEl.placeholder = 'Search or jump to... (type > for commands)';
    } else if (this.scope.type === 'commands') {
      this.inputEl.placeholder = 'Filter commands... (Backspace to exit scope)';
    } else if (this.scope.type === 'repo') {
      this.inputEl.placeholder = `Jump inside ${this.scope.label}... (Backspace to go back)`;
    }
  }

  _renderScopeChip() {
    this.scopeSlotEl.textContent = '';
    if (!this.scope) return;

    const chip = document.createElement('span');
    chip.className = 'scope-chip';
    chip.dataset.scopeType = this.scope.type;

    if (this.scope.type === 'commands') {
      const prefix = document.createElement('span');
      prefix.className = 'scope-chip-prefix';
      prefix.textContent = '>';
      chip.appendChild(prefix);
    } else {
      chip.appendChild(createIcon('repo', 'scope-chip-icon'));
    }

    const label = document.createElement('span');
    label.className = 'scope-chip-label';
    label.textContent = this.scope.label;
    chip.appendChild(label);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'scope-chip-remove';
    removeBtn.setAttribute('aria-label', `Remove ${this.scope.label} scope`);
    removeBtn.title = 'Remove scope (Backspace)';
    removeBtn.appendChild(createIcon('x', 'scope-chip-x'));
    removeBtn.addEventListener('click', () => {
      this.clearScope();
    });

    chip.appendChild(removeBtn);
    this.scopeSlotEl.appendChild(chip);
  }

  _buildGroups() {
    const q = this.query.trim();
    const quickActions = getQuickActions(this.getTheme());

    if (this.scope && this.scope.type === 'commands') {
      const matches = this._filterAndSort(quickActions, q);
      return matches.length > 0 ? [{ id: 'commands', title: 'Commands (>)', items: matches }] : [];
    }

    if (this.scope && this.scope.type === 'repo') {
      const { subNavigation, repoActions, scopedPrs, scopedIssues } = getRepoScopeItems(
        this.scope.repo,
      );
      const groups = [];
      const navMatches = this._filterAndSort(subNavigation, q);
      if (navMatches.length > 0) {
        groups.push({ id: 'repo-nav', title: 'Repository Navigation', items: navMatches });
      }
      const actionMatches = this._filterAndSort(repoActions, q);
      if (actionMatches.length > 0) {
        groups.push({ id: 'repo-actions', title: 'Repository Actions', items: actionMatches });
      }
      const prMatches = this._filterAndSort(scopedPrs, q);
      if (prMatches.length > 0) {
        groups.push({ id: 'repo-prs', title: 'Pull Requests in Repo', items: prMatches });
      }
      const issueMatches = this._filterAndSort(scopedIssues, q);
      if (issueMatches.length > 0) {
        groups.push({ id: 'repo-issues', title: 'Issues in Repo', items: issueMatches });
      }
      return groups;
    }

    const groups = [];

    // Filter out remote repo entries from Recent while remote repositories are unavailable
    const availableRecents = this.recents.filter(
      (entry) => !entry.drillable || Boolean(this._resolveRepoForItem(entry)),
    );

    if (!q && availableRecents.length > 0) {
      groups.push({
        id: 'recent',
        title: 'Recent',
        items: availableRecents.map((item) => ({
          item,
          score: 0,
          titleIndices: [],
          subtitleIndices: [],
        })),
      });
    }

    const repoMatches = this._filterAndSort(this.repositories, q);
    if (repoMatches.length > 0) {
      groups.push({ id: 'repos', title: 'Repositories', items: repoMatches });
    }

    const prMatches = this._filterAndSort(LOCAL_PULL_REQUESTS, q);
    if (prMatches.length > 0) {
      groups.push({ id: 'prs', title: 'Pull Requests', items: prMatches });
    }

    const issueMatches = this._filterAndSort(LOCAL_ISSUES, q);
    if (issueMatches.length > 0) {
      groups.push({ id: 'issues', title: 'Issues', items: issueMatches });
    }

    const actionMatches = this._filterAndSort(quickActions, q);
    if (actionMatches.length > 0) {
      groups.push({ id: 'actions', title: 'Quick Actions (type >)', items: actionMatches });
    }

    return groups;
  }

  _filterAndSort(items, query) {
    const scored = [];
    for (const item of items) {
      const result = matchCommandItem(query, item);
      if (result.matched) {
        scored.push({
          item,
          score: result.score,
          titleIndices: result.titleIndices,
          subtitleIndices: result.subtitleIndices,
        });
      }
    }
    if (query) {
      scored.sort((a, b) => b.score - a.score);
    }
    return scored;
  }

  _resolveRepoForItem(item) {
    if (!item || !item.drillable) return null;
    const targetName = item.fullName || item.repoFullName;
    if (!targetName) return null;
    return this.repositories.find((r) => r.fullName === targetName) || null;
  }

  activateItem(item) {
    if (!item) return;

    if (item.actionId === 'sync-remote') {
      this.syncRemoteRepositories({ isRetry: true, force: true });
      return;
    }

    if (!this.scope && item.drillable) {
      const repo = this._resolveRepoForItem(item);
      if (repo) {
        this.recents = recordRecent(repo, this.recents);
        this.setScope({ type: 'repo', label: repo.fullName, repo });
        return;
      }
    }

    this._executeLeafItem(item);
  }

  async _executeLeafItem(item) {
    let summary = `Navigated to ${item.route}`;
    let tone = 'default';

    if (item.actionId === 'switch-theme') {
      const nextTheme = this.setTheme(this.getTheme() === 'dark' ? 'light' : 'dark');
      summary = `Theme switched to GitHub ${nextTheme === 'dark' ? 'Dark' : 'Light'} mode`;
      tone = 'success';
    } else if (item.actionId === 'copy-url') {
      const url = window.location.href;
      const copied = await this._copyToClipboard(url);
      summary = copied ? `Copied URL: ${url}` : `Clipboard unavailable — URL: ${url}`;
      tone = 'success';
    } else if (item.actionId === 'copy-text' && item.copyValue) {
      const copied = await this._copyToClipboard(item.copyValue);
      summary = copied
        ? `Copied to clipboard: ${item.copyValue}`
        : `Clipboard unavailable — value: ${item.copyValue}`;
      tone = 'success';
    } else if (item.actionId === 'clear-recents') {
      this.recents = clearRecents();
      summary = 'Cleared recent command palette history';
      tone = 'success';
    } else if (item.actionId === 'show-shortcuts') {
      summary = 'Highlighted keyboard shortcuts reference panel';
      tone = 'success';
    }

    const scopeLabel = this.scope ? this.scope.label : 'Global Scope';
    const executedRecord = {
      id: item.id,
      title: item.title,
      route: item.route,
      scope: scopeLabel,
      summary,
      tone,
      actionId: item.actionId || 'navigate',
      timestamp: new Date(),
    };

    if (item.actionId !== 'clear-recents') {
      this.recents = recordRecent(item, this.recents);
    }

    this.modalShell.close();
    this.inputEl.value = '';
    this.query = '';
    this.scope = null;
    this._renderScopeChip();
    this._updateInputPlaceholder();

    if (typeof this.onExecute === 'function') {
      this.onExecute(executedRecord);
    }
  }

  async _copyToClipboard(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  /**
   * Renders Loading (`role="status"` / `aria-busy="true"`) or Failure (`role="alert"`)
   * diagnostic banners cleanly above the listbox without blocking local commands.
   */
  _renderStatusBanner() {
    this.statusSlotEl.textContent = '';

    if (this.syncStatus === 'loading') {
      this.listboxEl.setAttribute('aria-busy', 'true');

      const banner = document.createElement('div');
      banner.className = 'palette-state-loading';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');

      const head = document.createElement('div');
      head.className = 'loading-header';

      const spinner = document.createElement('span');
      spinner.className = 'loading-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      head.appendChild(spinner);

      const label = document.createElement('span');
      label.className = 'loading-label';
      label.textContent = 'Syncing remote repositories…';
      head.appendChild(label);

      banner.appendChild(head);

      const skeletonList = document.createElement('div');
      skeletonList.className = 'skeleton-list';
      skeletonList.setAttribute('aria-hidden', 'true');

      for (let i = 0; i < 3; i++) {
        const row = document.createElement('div');
        row.className = 'skeleton-row';

        const iconBox = document.createElement('span');
        iconBox.className = 'skeleton-icon';
        row.appendChild(iconBox);

        const lines = document.createElement('div');
        lines.className = 'skeleton-lines';

        const linePrimary = document.createElement('span');
        linePrimary.className = 'skeleton-line skeleton-line--primary';
        linePrimary.style.width = i === 0 ? '52%' : i === 1 ? '64%' : '46%';
        lines.appendChild(linePrimary);

        const lineSecondary = document.createElement('span');
        lineSecondary.className = 'skeleton-line skeleton-line--secondary';
        lineSecondary.style.width = i === 0 ? '78%' : i === 1 ? '68%' : '72%';
        lines.appendChild(lineSecondary);

        row.appendChild(lines);
        skeletonList.appendChild(row);
      }

      banner.appendChild(skeletonList);
      this.statusSlotEl.appendChild(banner);
      return;
    }

    this.listboxEl.setAttribute('aria-busy', 'false');

    if (this.syncStatus === 'error') {
      const alert = document.createElement('div');
      alert.className = 'palette-state-error';
      alert.setAttribute('role', 'alert');

      const iconWrap = document.createElement('span');
      iconWrap.className = 'error-banner-icon';
      iconWrap.appendChild(createIcon('alert'));
      alert.appendChild(iconWrap);

      const content = document.createElement('div');
      content.className = 'error-banner-content';

      const title = document.createElement('div');
      title.className = 'error-banner-title';
      title.textContent =
        this.syncError || 'Failed to sync remote repositories (HTTP 503 Service Unavailable)';
      content.appendChild(title);

      const guidance = document.createElement('div');
      guidance.className = 'error-banner-guidance';
      guidance.textContent =
        "Local navigation commands remain available, or select 'Retry Sync' to reconnect.";
      content.appendChild(guidance);

      const actions = document.createElement('div');
      actions.className = 'error-banner-actions';

      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.id = 'palette-retry-sync-btn';
      retryBtn.className = 'btn btn-sm btn-danger-outline';
      retryBtn.appendChild(createIcon('refresh', 'btn-inline-icon'));
      const btnText = document.createElement('span');
      btnText.textContent = 'Retry Sync';
      retryBtn.appendChild(btnText);
      retryBtn.addEventListener('click', () => {
        this.syncRemoteRepositories({ isRetry: true, force: true });
      });

      actions.appendChild(retryBtn);
      content.appendChild(actions);
      alert.appendChild(content);
      this.statusSlotEl.appendChild(alert);
    }
  }

  /**
   * Renders the neutral zero-match Empty State with a one-click Clear Filter button.
   */
  _renderEmptyState() {
    const trimmed = this.query.trim();
    const emptyEl = document.createElement('div');
    emptyEl.className = 'palette-state-empty';
    emptyEl.setAttribute('role', 'status');

    const iconWrap = document.createElement('div');
    iconWrap.className = 'empty-state-icon';
    iconWrap.appendChild(createIcon('search'));
    emptyEl.appendChild(iconWrap);

    const heading = document.createElement('div');
    heading.className = 'empty-state-title';
    heading.textContent = 'No matching results';
    emptyEl.appendChild(heading);

    const message = document.createElement('p');
    message.className = 'empty-state-message';
    if (trimmed) {
      message.textContent = `No matching commands or repositories for '${trimmed}'. Try a broader term or clear the scope filter.`;
    } else if (this.scope) {
      message.textContent = `No matching commands or repositories in '${this.scope.label}'. Try a broader term or clear the scope filter.`;
    } else {
      message.textContent =
        'No matching commands or repositories found. Try a broader term or clear the scope filter.';
    }
    emptyEl.appendChild(message);

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.id = 'palette-clear-filter-btn';
    clearBtn.className = 'btn btn-sm';
    clearBtn.textContent = 'Clear Filter';
    clearBtn.addEventListener('click', () => {
      this.clearFilters();
    });
    emptyEl.appendChild(clearBtn);

    this.listboxEl.appendChild(emptyEl);
  }

  render({ resetActive = false } = {}) {
    if (this.clearQueryBtnEl) {
      this.clearQueryBtnEl.hidden = this.query.length === 0;
    }

    this._renderStatusBanner();

    const groups = this._buildGroups();
    const prevActiveIndex = this.activeIndex;
    this.renderedOptions = [];
    this.activeIndex = -1;
    this.listboxEl.textContent = '';

    if (groups.length === 0) {
      this.inputEl.removeAttribute('aria-activedescendant');
      if (this.syncStatus !== 'loading') {
        this._renderEmptyState();
      }
      return;
    }

    let flatIndex = 0;

    for (const group of groups) {
      const groupEl = document.createElement('div');
      groupEl.className = 'cmd-group';
      groupEl.setAttribute('role', 'group');
      groupEl.setAttribute('aria-labelledby', `cmd-group-${group.id}`);

      const headingEl = document.createElement('div');
      headingEl.className = 'cmd-group-heading';
      headingEl.id = `cmd-group-${group.id}`;
      headingEl.textContent = group.title;
      groupEl.appendChild(headingEl);

      for (const entry of group.items) {
        const { item, titleIndices, subtitleIndices } = entry;
        const optionId = `cmd-opt-${group.id}-${flatIndex}`;
        const optionEl = document.createElement('div');
        optionEl.className = 'cmd-option';
        optionEl.id = optionId;
        optionEl.setAttribute('role', 'option');
        optionEl.setAttribute('aria-selected', 'false');
        optionEl.dataset.index = String(flatIndex);

        const iconWrap = document.createElement('span');
        iconWrap.className = `cmd-option-icon cmd-icon--${item.kind || 'command'}`;
        iconWrap.appendChild(createIcon(item.icon || 'command'));
        optionEl.appendChild(iconWrap);

        const textWrap = document.createElement('div');
        textWrap.className = 'cmd-option-content';

        const titleEl = document.createElement('div');
        titleEl.className = 'cmd-option-title';
        renderHighlightedText(titleEl, item.title, titleIndices);
        textWrap.appendChild(titleEl);

        if (item.subtitle) {
          const subEl = document.createElement('div');
          subEl.className = 'cmd-option-subtitle';
          renderHighlightedText(subEl, item.subtitle, subtitleIndices);
          textWrap.appendChild(subEl);
        }

        optionEl.appendChild(textWrap);

        const trailing = document.createElement('div');
        trailing.className = 'cmd-option-trailing';

        if (!this.scope && item.drillable) {
          const scopeHint = document.createElement('span');
          scopeHint.className = 'cmd-scope-hint';
          scopeHint.textContent = 'Tab ▸ Scope';
          trailing.appendChild(scopeHint);
          trailing.appendChild(createIcon('chevronRight', 'cmd-chevron'));
        } else if (item.badge) {
          const badge = document.createElement('span');
          badge.className = `cmd-badge${item.badgeTone ? ` cmd-badge--${item.badgeTone}` : ''}`;
          badge.textContent = item.badge;
          trailing.appendChild(badge);
        }

        optionEl.appendChild(trailing);

        optionEl.addEventListener('mousedown', (event) => {
          event.preventDefault();
        });

        optionEl.addEventListener('click', () => {
          this.activateItem(item);
        });

        groupEl.appendChild(optionEl);
        this.renderedOptions.push({ id: optionId, element: optionEl, item });
        flatIndex++;
      }

      this.listboxEl.appendChild(groupEl);
    }

    const nextActive = resetActive
      ? 0
      : Math.min(Math.max(prevActiveIndex, 0), this.renderedOptions.length - 1);
    this.setActiveIndex(nextActive, { scroll: false });
  }
}
