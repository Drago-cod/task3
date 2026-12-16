import test from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyMatch, matchCommandItem } from '../src/utils/fuzzyMatch.js';

test('fuzzyMatch returns empty indices and matched=true for empty query', () => {
  const res = fuzzyMatch('', 'drago-cod/smis-portal');
  assert.equal(res.matched, true);
  assert.deepEqual(res.indices, []);
});

test('fuzzyMatch highlights contiguous substring on word boundary with higher score', () => {
  const repoMatch = fuzzyMatch('smis', 'drago-cod/smis-portal');
  assert.equal(repoMatch.matched, true);
  assert.deepEqual(repoMatch.indices, [10, 11, 12, 13]);

  const prefixMatch = fuzzyMatch('drago', 'drago-cod/smis-portal');
  assert.equal(prefixMatch.matched, true);
  assert.deepEqual(prefixMatch.indices, [0, 1, 2, 3, 4]);
  assert.ok(prefixMatch.score > repoMatch.score);
});

test('fuzzyMatch finds non-contiguous ordered subsequences', () => {
  const res = fuzzyMatch('espgh', 'drago-cod/esp32-greenhouse');
  assert.equal(res.matched, true);
  assert.equal(res.indices.length, 5);
  const chars = res.indices.map((i) => 'drago-cod/esp32-greenhouse'[i]).join('');
  assert.equal(chars.toLowerCase(), 'espgh');
});

test('fuzzyMatch rejects non-matching queries', () => {
  const res = fuzzyMatch('kubernetes-xyz', 'drago-cod/smis-portal');
  assert.equal(res.matched, false);
  assert.deepEqual(res.indices, []);
});

test('matchCommandItem ranks title match above keyword-only match', () => {
  const titleItem = {
    title: 'Switch Theme',
    subtitle: 'Toggle appearance',
    keywords: ['color'],
  };
  const keywordOnlyItem = {
    title: 'Appearance Preferences',
    subtitle: 'Manage workspace defaults',
    keywords: ['theme'],
  };

  const r1 = matchCommandItem('theme', titleItem);
  const r2 = matchCommandItem('theme', keywordOnlyItem);

  assert.equal(r1.matched, true);
  assert.equal(r2.matched, true);
  assert.ok(r1.titleIndices.length > 0);
  assert.equal(r2.titleIndices.length, 0);
  assert.ok(r1.score > r2.score);
});
