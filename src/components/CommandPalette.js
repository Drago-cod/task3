import { createIcon } from './Icons.js';
import {
  REMOTE_REPOSITORIES,
  LOCAL_PULL_REQUESTS,
  LOCAL_ISSUES,
  getQuickActions,
  getRepoScopeItems,
} from '../data/commands.js';
import { matchCommandItem, renderHighlightedText } from '../utils/fuzzyMatch.js';
import { loadRecents, recordRecent, clearRecents } from '../utils/recents.js';

/**
 * Core Command Palette controller:
 *  - Global Scope (Recent, Repositories, Pull Requests, Issues, Quick Actions)
 *  - Scoped Drill-Down (`>` Commands mode and Repository sub-navigation chips)
 *  - Fuzzy search filtering with character-level <mark> highlighting
 *  - Execution callback emitting realistic destination/action results
 */
export class CommandPalette {
  /**
   * @param {object} config
   * @param {import('./ModalShell.js').ModalShell} config.modalShell
   * @param {HTMLInputElement} config.inputEl
   * @param {HTMLElement} config.scopeSlotEl
   * @param {HTMLElement} config.clearQueryBtnEl
   * @param {HTMLElement} config.resultsContainerEl
   * @param {() => string} config.getTheme
   * @param {(theme: string) => string} config.setTheme
   * @param {(result: object) => void} config.onExecute
   */
  constructor({
    modalShell,
    inputEl,
    scopeSlotEl,
    clearQueryBtnEl,
    resultsContainerEl,
    getTheme,
    setTheme,
    onExecute,
  }) {
    this.modalShell = modalShell;
    this.inputEl = inputEl;
    this.scopeSlotEl = scopeSlotEl;
    this.clearQueryBtnEl = clearQueryBtnEl;
    this.resultsContainerEl = resultsContainerEl;
    this.getTheme = getTheme;
    this.setTheme = setTheme;
    this.onExecute = onExecute;

    this.repositories = [...REMOTE_REPOSITORIES];
    this.recents = loadRecents();
    /** @type {null | { type: 'commands', label: string, prefix: string } | { type: 'repo', label: string, repo: object }} */
    this.scope = null;
    this.query = '';
    this.renderedOptions = [];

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
        this.render();
        return;
      }

      this.query = value;
      this.render();
    });

    this.inputEl.addEventListener('keydown', (event) => {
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
    });

    if (this.clearQueryBtnEl) {
      this.clearQueryBtnEl.addEventListener('click', () => {
        this.inputEl.value = '';
        this.query = '';
        this.render();
        this.inputEl.focus({ preventScroll: true });
      });
    }
  }

  /**
   * Resets transient search state whenever the palette opens cleanly.
   */
  handleOpen() {
    this.render();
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
    this.render();
    this.inputEl.focus({ preventScroll: true });
  }

  /**
   * Returns to Global Scope and keeps focus inside the search input.
   */
  clearScope() {
    if (!this.scope) return;
    this.scope = null;
    this._renderScopeChip();
    this._updateInputPlaceholder();
    this.render();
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

  /**
   * Computes filtered and scored groups for the current scope and query.
   */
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

    // Global Scope
    const groups = [];

    if (!q && this.recents.length > 0) {
      groups.push({
        id: 'recent',
        title: 'Recent',
        items: this.recents.map((item) => ({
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

  /**
   * Resolves a repository reference from an item (including Recent repo entries).
   */
  _resolveRepoForItem(item) {
    if (!item || !item.drillable) return null;
    if (item.fullName) return item;
    if (item.repoFullName) {
      return this.repositories.find((r) => r.fullName === item.repoFullName) || null;
    }
    return null;
  }

  /**
   * Drills into a scoped repository item or executes a leaf command/navigation item.
   * @param {object} item
   */
  activateItem(item) {
    if (!item) return;

    // Drill into repository scope when selecting a repository from Global Scope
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
   * Renders the current filtered command groups into the palette results container.
   */
  render() {
    if (this.clearQueryBtnEl) {
      this.clearQueryBtnEl.hidden = this.query.length === 0;
    }

    const groups = this._buildGroups();
    this.renderedOptions = [];
    this.resultsContainerEl.textContent = '';

    if (groups.length === 0) {
      const emptyBox = document.createElement('div');
      emptyBox.className = 'palette-placeholder';
      emptyBox.textContent = `No matches for "${this.query.trim()}".`;
      this.resultsContainerEl.appendChild(emptyBox);
      return;
    }

    let flatIndex = 0;

    for (const group of groups) {
      const groupEl = document.createElement('div');
      groupEl.className = 'cmd-group';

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
          scopeHint.textContent = 'Scope';
          trailing.appendChild(scopeHint);
          trailing.appendChild(createIcon('chevronRight', 'cmd-chevron'));
        } else if (item.badge) {
          const badge = document.createElement('span');
          badge.className = `cmd-badge${item.badgeTone ? ` cmd-badge--${item.badgeTone}` : ''}`;
          badge.textContent = item.badge;
          trailing.appendChild(badge);
        }

        optionEl.appendChild(trailing);

        optionEl.addEventListener('click', () => {
          this.activateItem(item);
        });

        groupEl.appendChild(optionEl);
        this.renderedOptions.push({ id: optionId, element: optionEl, item });
        flatIndex++;
      }

      this.resultsContainerEl.appendChild(groupEl);
    }
  }
}
