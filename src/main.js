import { ModalShell } from './components/ModalShell.js';
import { CommandPalette } from './components/CommandPalette.js';
import { parseStateFromSearch, SIMULATION_MODES } from './services/repositoryService.js';

const executionHistory = [];
let toastTimer = null;

function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('gh-palette-theme', next);
  } catch (_) {}
  return next;
}

function getCurrentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function initShortcutHint() {
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  const badge = document.getElementById('trigger-shortcut-badge');
  if (badge && isMac) {
    badge.textContent = '⌘ K';
  }
}

function showToast({ title, detail, tone = 'default' }) {
  const region = document.getElementById('toast-region');
  if (!region) return;

  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  region.textContent = '';

  const toast = document.createElement('div');
  toast.className = `toast${tone !== 'default' ? ` toast--${tone}` : ''}`;

  const body = document.createElement('div');
  body.className = 'toast-body';

  const titleEl = document.createElement('div');
  titleEl.className = 'toast-title';
  titleEl.textContent = title;
  body.appendChild(titleEl);

  if (detail) {
    const detailEl = document.createElement('div');
    detailEl.className = 'toast-detail';
    detailEl.textContent = detail;
    body.appendChild(detailEl);
  }

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'toast-dismiss';
  dismissBtn.setAttribute('aria-label', 'Dismiss notification');
  dismissBtn.textContent = '×';
  dismissBtn.addEventListener('click', () => {
    region.textContent = '';
  });

  toast.appendChild(body);
  toast.appendChild(dismissBtn);
  region.appendChild(toast);

  toastTimer = setTimeout(() => {
    region.textContent = '';
  }, 5000);
}

function renderExecutionPreview(record) {
  const pillEl = document.getElementById('execution-status-pill');
  const routeUrlEl = document.getElementById('preview-route-url');
  const metaEl = document.getElementById('preview-route-meta');
  const logListEl = document.getElementById('execution-log-list');

  if (pillEl) {
    pillEl.textContent = 'Executed';
    pillEl.className = 'status-pill status-pill--success';
  }

  if (routeUrlEl) {
    routeUrlEl.textContent = record.route;
  }

  if (metaEl) {
    metaEl.textContent = '';
    const timeStr = record.timestamp.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = [
      `Command: ${record.title}`,
      `Scope: ${record.scope}`,
      `Time: ${timeStr}`,
    ];
    for (const part of parts) {
      const span = document.createElement('span');
      span.textContent = part;
      metaEl.appendChild(span);
    }
  }

  executionHistory.unshift(record);
  if (executionHistory.length > 5) {
    executionHistory.pop();
  }

  if (logListEl) {
    logListEl.textContent = '';
    for (const entry of executionHistory) {
      const li = document.createElement('li');
      li.className = 'execution-log-item';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'execution-log-title';
      titleSpan.textContent = entry.title;

      const routeSpan = document.createElement('span');
      routeSpan.className = 'execution-log-route';
      routeSpan.textContent = entry.route;

      li.appendChild(titleSpan);
      li.appendChild(routeSpan);
      logListEl.appendChild(li);
    }
  }

  if (record.actionId === 'show-shortcuts') {
    const shortcutsPanel = document.getElementById('shortcuts-panel');
    if (shortcutsPanel) {
      shortcutsPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      shortcutsPanel.style.borderColor = 'var(--focus-ring)';
      setTimeout(() => {
        shortcutsPanel.style.borderColor = '';
      }, 1400);
    }
  }
}

function updateUrlStateParam(mode) {
  try {
    const url = new URL(window.location.href);
    if (mode === SIMULATION_MODES.NORMAL) {
      url.searchParams.delete('state');
    } else {
      url.searchParams.set('state', mode);
    }
    window.history.replaceState({}, '', url.toString());
  } catch (_) {}
}

function updateSimButtonsUI(activeMode) {
  const buttons = document.querySelectorAll('[data-sim-mode]');
  for (const btn of buttons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.simMode === activeMode));
  }
}

function updateRemoteIndexPill({ status, repoCount }) {
  const pill = document.getElementById('remote-index-pill');
  if (!pill) return;

  if (status === 'loading') {
    pill.textContent = 'Syncing…';
    pill.className = 'status-pill status-pill--attention';
  } else if (status === 'error') {
    pill.textContent = 'HTTP 503 Offline';
    pill.className = 'status-pill status-pill--danger';
  } else if (status === 'ready') {
    pill.textContent = `Synced (${repoCount} repos)`;
    pill.className = 'status-pill status-pill--success';
  } else {
    pill.textContent = 'Index Idle';
    pill.className = 'status-pill';
  }
}

function bootstrap() {
  initShortcutHint();

  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const backdropEl = document.getElementById('palette-backdrop');
  const dialogEl = document.getElementById('command-palette-dialog');
  const inputEl = document.getElementById('palette-input');
  const scopeSlotEl = document.getElementById('palette-scope-slot');
  const clearQueryBtnEl = document.getElementById('palette-clear-btn');
  const statusSlotEl = document.getElementById('palette-status-slot');
  const listboxEl = document.getElementById('palette-listbox');
  const liveRegionEl = document.getElementById('palette-live-region');
  const footerStatusEl = document.getElementById('palette-footer-status');
  const backgroundEl = document.getElementById('app-shell');
  const closeBtnEl = document.getElementById('palette-close-btn');
  const triggerBtn = document.getElementById('palette-trigger-btn');
  const heroOpenBtn = document.getElementById('hero-open-btn');
  const heroCommandsBtn = document.getElementById('hero-commands-btn');

  let palette = null;

  const modalShell = new ModalShell({
    backdropEl,
    dialogEl,
    inputEl,
    backgroundEl,
    triggerEls: [triggerBtn, heroOpenBtn],
    closeBtnEl,
    onOpen: () => {
      if (palette) palette.handleOpen();
    },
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
    getTheme: getCurrentTheme,
    setTheme: applyTheme,
    onExecute: (record) => {
      renderExecutionPreview(record);
      showToast({
        title: record.title,
        detail: record.summary,
        tone: record.tone,
      });
    },
    onSyncStateChange: (syncInfo) => {
      updateRemoteIndexPill(syncInfo);
      updateSimButtonsUI(syncInfo.mode);
      if (syncInfo.status === 'ready' && syncInfo.mode === SIMULATION_MODES.NORMAL) {
        updateUrlStateParam(SIMULATION_MODES.NORMAL);
      }
    },
  });

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const next = applyTheme(getCurrentTheme() === 'dark' ? 'light' : 'dark');
      palette.render();
      showToast({
        title: 'Theme Updated',
        detail: `Switched to GitHub ${next === 'dark' ? 'Dark' : 'Light'} mode`,
        tone: 'success',
      });
    });
  }

  if (heroCommandsBtn) {
    heroCommandsBtn.addEventListener('click', (event) => {
      modalShell.open({ triggerEl: event.currentTarget });
      palette.setScope({ type: 'commands', label: 'Commands', prefix: '>' });
    });
  }

  // Reviewer simulation controls (zero code edits required)
  const simButtons = document.querySelectorAll('[data-sim-mode]');
  for (const btn of simButtons) {
    btn.addEventListener('click', (event) => {
      const mode = btn.dataset.simMode || SIMULATION_MODES.NORMAL;
      updateSimButtonsUI(mode);
      updateUrlStateParam(mode);
      palette.applySimulationMode(mode, {
        openModal: true,
        triggerEl: event.currentTarget,
      });
    });
  }

  // Support direct URL flags: ?state=error | ?state=slow | ?state=empty
  const initial = parseStateFromSearch(window.location.search);
  updateSimButtonsUI(initial.mode);
  if (initial.explicit && initial.mode !== SIMULATION_MODES.NORMAL) {
    palette.applySimulationMode(initial.mode, {
      openModal: true,
      triggerEl: triggerBtn,
    });
  }
}

bootstrap();
