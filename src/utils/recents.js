/**
 * Persistent Recent Items Store (with safe storage fallback for private/sandboxed modes).
 */

const STORAGE_KEY = 'gh-palette-recents-v1';
const MAX_RECENTS = 4;

const DEFAULT_RECENTS = [
  {
    id: 'repo-smis-portal',
    kind: 'repo',
    title: 'drago-cod/smis-portal',
    subtitle: 'Recent repository · Press Enter or Tab to open scope',
    route: 'https://github.com/drago-cod/smis-portal',
    icon: 'repo',
    drillable: true,
    repoFullName: 'drago-cod/smis-portal',
  },
  {
    id: 'pr-142',
    kind: 'pr',
    title: '#142 Fix OAuth callback redirect loop',
    subtitle: 'drago-cod/smis-portal · Open · 2 approvals',
    route: 'https://github.com/drago-cod/smis-portal/pull/142',
    icon: 'pr',
    badge: 'Open',
    badgeTone: 'success',
  },
  {
    id: 'cmd-switch-theme',
    kind: 'command',
    actionId: 'switch-theme',
    title: 'Switch Theme',
    subtitle: 'Toggle GitHub Dark / Light appearance',
    route: 'action://preferences/theme',
    icon: 'theme',
    badge: 'Action',
  },
];

/**
 * Loads recent items from storage or returns curated initial defaults.
 * @param {Storage | null} [storage]
 */
export function loadRecents(storage = getSafeStorage()) {
  if (!storage) return DEFAULT_RECENTS.map((item) => ({ ...item }));

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_RECENTS.map((item) => ({ ...item }));
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_RECENTS.map((item) => ({ ...item }));
    }
    return parsed.slice(0, MAX_RECENTS);
  } catch (_) {
    return DEFAULT_RECENTS.map((item) => ({ ...item }));
  }
}

/**
 * Prepends an executed item to recent history (deduplicated by `id`).
 * @param {object} item
 * @param {object[]} currentRecents
 * @param {Storage | null} [storage]
 */
export function recordRecent(item, currentRecents, storage = getSafeStorage()) {
  if (!item || !item.id || item.actionId === 'clear-recents') {
    return currentRecents;
  }

  const snapshot = {
    id: item.id,
    kind: item.kind,
    actionId: item.actionId,
    copyValue: item.copyValue,
    title: item.title,
    subtitle: item.subtitle,
    route: item.route,
    icon: item.icon || 'history',
    badge: item.badge,
    badgeTone: item.badgeTone,
    drillable: Boolean(item.drillable),
    repoFullName: item.fullName || item.repoFullName || null,
  };

  const next = [snapshot, ...currentRecents.filter((entry) => entry.id !== snapshot.id)].slice(
    0,
    MAX_RECENTS,
  );

  saveRecents(next, storage);
  return next;
}

/**
 * Clears all recent items and persists an explicit empty list.
 * @param {Storage | null} [storage]
 */
export function clearRecents(storage = getSafeStorage()) {
  saveRecents([], storage);
  return [];
}

function saveRecents(items, storage) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch (_) {}
}

function getSafeStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch (_) {
    return null;
  }
}
