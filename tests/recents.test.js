import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRecents, recordRecent, clearRecents } from '../src/utils/recents.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('loadRecents returns curated defaults when storage is empty', () => {
  const storage = createMemoryStorage();
  const items = loadRecents(storage);
  assert.ok(items.length >= 2);
  assert.equal(items[0].id, 'repo-smis-portal');
});

test('recordRecent prepends, deduplicates, and caps at 4 items', () => {
  const storage = createMemoryStorage();
  let recents = loadRecents(storage);

  recents = recordRecent({ id: 'a', kind: 'command', title: 'A', route: '/a' }, recents, storage);
  recents = recordRecent({ id: 'b', kind: 'command', title: 'B', route: '/b' }, recents, storage);
  recents = recordRecent({ id: 'a', kind: 'command', title: 'A', route: '/a' }, recents, storage);

  assert.equal(recents[0].id, 'a');
  assert.equal(recents.filter((r) => r.id === 'a').length, 1);
  assert.ok(recents.length <= 4);

  const reloaded = loadRecents(storage);
  assert.equal(reloaded[0].id, 'a');
});

test('clearRecents persists an explicit empty list', () => {
  const storage = createMemoryStorage();
  const cleared = clearRecents(storage);
  assert.deepEqual(cleared, []);
  assert.deepEqual(loadRecents(storage), []);
});
