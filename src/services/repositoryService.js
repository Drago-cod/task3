import { REMOTE_REPOSITORIES } from '../data/commands.js';

export const SIMULATION_MODES = Object.freeze({
  NORMAL: 'normal',
  SLOW: 'slow',
  EMPTY: 'empty',
  ERROR: 'error',
});

export const DEFAULT_EMPTY_DEMO_QUERY = 'kube-mesh-404';

/**
 * Structured error thrown when simulated remote repository sync fails.
 */
export class RemoteIndexError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code?: string }} [details]
   */
  constructor(message, { status = 503, code = 'SERVICE_UNAVAILABLE' } = {}) {
    super(message);
    this.name = 'RemoteIndexError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Parses a URL query string (e.g., `?state=error`, `?state=slow`, `?state=empty`)
 * into a recognized simulation mode.
 * @param {string} search
 * @returns {{ mode: string, explicit: boolean }}
 */
export function parseStateFromSearch(search) {
  if (!search) {
    return { mode: SIMULATION_MODES.NORMAL, explicit: false };
  }

  const params = new URLSearchParams(search);
  const raw = (params.get('state') || '').trim().toLowerCase();

  if (raw === 'error' || raw === '503' || raw === 'fail') {
    return { mode: SIMULATION_MODES.ERROR, explicit: true };
  }
  if (raw === 'slow' || raw === 'loading') {
    return { mode: SIMULATION_MODES.SLOW, explicit: true };
  }
  if (raw === 'empty' || raw === 'zero') {
    return { mode: SIMULATION_MODES.EMPTY, explicit: true };
  }
  if (raw === 'normal' || raw === 'ok' || raw === 'healthy') {
    return { mode: SIMULATION_MODES.NORMAL, explicit: true };
  }

  return { mode: SIMULATION_MODES.NORMAL, explicit: false };
}

/**
 * Abortable delay helper for deterministic async simulation.
 * @param {number} ms
 * @param {AbortSignal | undefined} signal
 */
function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(createAbortError());
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createAbortError() {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

/**
 * Simulates an asynchronous remote repository index fetch with AbortSignal cancellation.
 *
 * - `normal`: resolves quickly (~180ms) with remote repositories.
 * - `slow`: delays (~2400ms) so reviewers can inspect `role="status"` and `aria-busy="true"`.
 * - `error`: fails with HTTP 503 on initial sync, and recovers cleanly when `isRetry: true`.
 * - `empty`: resolves remote repositories quickly while pairing with a zero-match demo query.
 *
 * @param {object} [options]
 * @param {string} [options.mode]
 * @param {boolean} [options.isRetry]
 * @param {AbortSignal} [options.signal]
 * @param {{ normalMs?: number, slowMs?: number, errorMs?: number, retryMs?: number }} [options.timings]
 * @returns {Promise<typeof REMOTE_REPOSITORIES>}
 */
export async function fetchRemoteRepositories({
  mode = SIMULATION_MODES.NORMAL,
  isRetry = false,
  signal,
  timings = {},
} = {}) {
  const {
    normalMs = 180,
    slowMs = 2400,
    errorMs = 360,
    retryMs = 550,
  } = timings;

  if (mode === SIMULATION_MODES.ERROR && !isRetry) {
    await delay(errorMs, signal);
    throw new RemoteIndexError(
      'Failed to sync remote repositories (HTTP 503 Service Unavailable)',
      { status: 503, code: 'SERVICE_UNAVAILABLE' },
    );
  }

  const waitMs = isRetry
    ? retryMs
    : mode === SIMULATION_MODES.SLOW
      ? slowMs
      : normalMs;

  await delay(waitMs, signal);
  return REMOTE_REPOSITORIES.map((repo) => ({ ...repo }));
}
