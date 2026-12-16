import { ModalShell } from './components/ModalShell.js';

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

function bootstrap() {
  initShortcutHint();

  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      applyTheme(getCurrentTheme() === 'dark' ? 'light' : 'dark');
    });
  }

  const backdropEl = document.getElementById('palette-backdrop');
  const dialogEl = document.getElementById('command-palette-dialog');
  const inputEl = document.getElementById('palette-input');
  const backgroundEl = document.getElementById('app-shell');
  const closeBtnEl = document.getElementById('palette-close-btn');
  const triggerBtn = document.getElementById('palette-trigger-btn');
  const heroOpenBtn = document.getElementById('hero-open-btn');

  new ModalShell({
    backdropEl,
    dialogEl,
    inputEl,
    backgroundEl,
    triggerEls: [triggerBtn, heroOpenBtn],
    closeBtnEl,
  });
}

bootstrap();
