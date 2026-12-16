import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStateFromSearch,
  fetchRemoteRepositories,
  RemoteIndexError,
  SIMULATION_MODES,
} from '../src/services/repositoryService.js';

const FAST_TIMINGS = { normalMs: 5, slowMs: 15, errorMs: 5, retryMs: 5 };

test('parseStateFromSearch recognizes error, slow, empty, and normal URL flags', () => {
  assert.deepEqual(parseStateFromSearch('?state=error'), {
    mode: SIMULATION_MODES.ERROR,
    explicit: true,
  });
  assert.deepEqual(parseStateFromSearch('?state=slow'), {
    mode: SIMULATION_MODES.SLOW,
    explicit: true,
  });
  assert.deepEqual(parseStateFromSearch('?state=empty'), {
    mode: SIMULATION_MODES.EMPTY,
    explicit: true,
  });
  assert.deepEqual(parseStateFromSearch(''), {
    mode: SIMULATION_MODES.NORMAL,
    explicit: false,
  });
});

test('fetchRemoteRepositories resolves repositories in normal mode', async () => {
  const repos = await fetchRemoteRepositories({
    mode: SIMULATION_MODES.NORMAL,
    timings: FAST_TIMINGS,
  });
  assert.ok(repos.length >= 3);
  assert.ok(repos.some((r) => r.fullName === 'drago-cod/smis-portal'));
  assert.ok(repos.some((r) => r.fullName === 'drago-cod/bu-alumni-portal'));
  assert.ok(repos.some((r) => r.fullName === 'drago-cod/esp32-greenhouse'));
});

test('fetchRemoteRepositories throws HTTP 503 RemoteIndexError on error mode and recovers on retry', async () => {
  await assert.rejects(
    () =>
      fetchRemoteRepositories({
        mode: SIMULATION_MODES.ERROR,
        isRetry: false,
        timings: FAST_TIMINGS,
      }),
    (err) => {
      assert.ok(err instanceof RemoteIndexError);
      assert.equal(err.status, 503);
      assert.match(err.message, /HTTP 503 Service Unavailable/);
      return true;
    },
  );

  const recovered = await fetchRemoteRepositories({
    mode: SIMULATION_MODES.ERROR,
    isRetry: true,
    timings: FAST_TIMINGS,
  });
  assert.ok(recovered.length >= 3);
});

test('fetchRemoteRepositories aborts cleanly when AbortSignal fires', async () => {
  const controller = new AbortController();
  const promise = fetchRemoteRepositories({
    mode: SIMULATION_MODES.SLOW,
    signal: controller.signal,
    timings: { slowMs: 500 },
  });
  controller.abort();

  await assert.rejects(promise, (err) => err && err.name === 'AbortError');
});
