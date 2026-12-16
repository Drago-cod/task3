/**
 * Deterministic Fuzzy Matcher & Safe Character Highlight Renderer.
 *
 * Scoring hierarchy (highest to lowest):
 *   1. Exact case-insensitive match
 *   2. Prefix match at index 0
 *   3. Contiguous substring match aligned on a word boundary (/ - _ space . #)
 *   4. Contiguous substring match anywhere
 *   5. Ordered character subsequence (fuzzy) match with consecutive & boundary bonuses
 */

const BOUNDARY_CHARS = new Set(['/', '-', '_', ' ', '.', '#', ':']);

function isWordBoundary(text, index) {
  if (index === 0) return true;
  const prev = text[index - 1];
  if (BOUNDARY_CHARS.has(prev)) return true;
  // CamelCase boundary (e.g. "switchTheme")
  const curr = text[index];
  return prev >= 'a' && prev <= 'z' && curr >= 'A' && curr <= 'Z';
}

/**
 * Matches `rawQuery` against `text`, returning `{ matched, score, indices }`.
 * @param {string} rawQuery
 * @param {string} text
 * @returns {{ matched: boolean, score: number, indices: number[] }}
 */
export function fuzzyMatch(rawQuery, text) {
  const query = (rawQuery || '').trim().toLowerCase();
  if (!query) {
    return { matched: true, score: 0, indices: [] };
  }
  if (!text) {
    return { matched: false, score: -Infinity, indices: [] };
  }

  const lowerText = text.toLowerCase();

  // Fast path: prefer contiguous substring matches (selecting best boundary alignment)
  let bestSubstrIdx = -1;
  let bestSubstrScore = -Infinity;
  let searchFrom = 0;

  while (searchFrom <= lowerText.length - query.length) {
    const idx = lowerText.indexOf(query, searchFrom);
    if (idx === -1) break;

    let score = 200 + query.length * 10 - idx * 0.5;
    if (lowerText === query) score += 1000;
    else if (idx === 0) score += 300;
    else if (isWordBoundary(text, idx)) score += 180;

    if (score > bestSubstrScore) {
      bestSubstrScore = score;
      bestSubstrIdx = idx;
    }
    searchFrom = idx + 1;
  }

  if (bestSubstrIdx !== -1) {
    const indices = [];
    for (let i = 0; i < query.length; i++) {
      indices.push(bestSubstrIdx + i);
    }
    return { matched: true, score: bestSubstrScore, indices };
  }

  // Fuzzy subsequence match with DP to favor word boundaries and consecutive runs
  const qLen = query.length;
  const tLen = lowerText.length;
  if (qLen > tLen) {
    return { matched: false, score: -Infinity, indices: [] };
  }

  // Verify subsequence feasibility quickly before scoring
  let checkQi = 0;
  for (let ti = 0; ti < tLen && checkQi < qLen; ti++) {
    if (lowerText[ti] === query[checkQi]) checkQi++;
  }
  if (checkQi < qLen) {
    return { matched: false, score: -Infinity, indices: [] };
  }

  // DP tables: best score ending with query[i] matched at text[j]
  const NEG_INF = -1e9;
  const dp = Array.from({ length: qLen }, () => new Float64Array(tLen).fill(NEG_INF));
  const parent = Array.from({ length: qLen }, () => new Int32Array(tLen).fill(-1));

  for (let j = 0; j < tLen; j++) {
    if (lowerText[j] === query[0]) {
      let s = 10 - j * 0.4;
      if (j === 0) s += 35;
      else if (isWordBoundary(text, j)) s += 24;
      dp[0][j] = s;
    }
  }

  for (let i = 1; i < qLen; i++) {
    for (let j = i; j < tLen; j++) {
      if (lowerText[j] !== query[i]) continue;

      let bestPrevScore = NEG_INF;
      let bestPrevIdx = -1;

      for (let k = i - 1; k < j; k++) {
        if (dp[i - 1][k] === NEG_INF) continue;
        const gap = j - k - 1;
        let transition = dp[i - 1][k] + 10;
        if (gap === 0) {
          transition += 18; // consecutive character bonus
        } else {
          transition -= Math.min(gap * 1.2, 14);
        }
        if (isWordBoundary(text, j)) {
          transition += 20;
        }

        if (transition > bestPrevScore) {
          bestPrevScore = transition;
          bestPrevIdx = k;
        }
      }

      dp[i][j] = bestPrevScore;
      parent[i][j] = bestPrevIdx;
    }
  }

  let bestEndScore = NEG_INF;
  let bestEndIdx = -1;
  for (let j = qLen - 1; j < tLen; j++) {
    if (dp[qLen - 1][j] > bestEndScore) {
      bestEndScore = dp[qLen - 1][j];
      bestEndIdx = j;
    }
  }

  if (bestEndIdx === -1 || bestEndScore === NEG_INF) {
    return { matched: false, score: -Infinity, indices: [] };
  }

  const indices = new Array(qLen);
  let cur = bestEndIdx;
  for (let i = qLen - 1; i >= 0; i--) {
    indices[i] = cur;
    cur = parent[i][cur];
  }

  // Small penalty for excessively long titles to prefer tighter matches
  const finalScore = bestEndScore - (tLen - qLen) * 0.1;
  return { matched: true, score: finalScore, indices };
}

/**
 * Evaluates a command item across title, subtitle, and keywords.
 * @param {string} query
 * @param {{ title: string, subtitle?: string, keywords?: string[] }} item
 */
export function matchCommandItem(query, item) {
  const trimmed = (query || '').trim();
  if (!trimmed) {
    return {
      matched: true,
      score: 0,
      titleIndices: [],
      subtitleIndices: [],
    };
  }

  const titleMatch = fuzzyMatch(trimmed, item.title || '');
  const subtitleMatch = fuzzyMatch(trimmed, item.subtitle || '');

  let bestKeywordScore = -Infinity;
  if (Array.isArray(item.keywords)) {
    for (const kw of item.keywords) {
      const kwRes = fuzzyMatch(trimmed, kw);
      if (kwRes.matched && kwRes.score > bestKeywordScore) {
        bestKeywordScore = kwRes.score;
      }
    }
  }

  const matched =
    titleMatch.matched || subtitleMatch.matched || bestKeywordScore > -Infinity;

  if (!matched) {
    return {
      matched: false,
      score: -Infinity,
      titleIndices: [],
      subtitleIndices: [],
    };
  }

  // Tiered field weights ensure visible title matches always outrank subtitle or keyword-only hits
  const titleTier = titleMatch.matched ? titleMatch.score + 1000 : -Infinity;
  const subtitleTier = subtitleMatch.matched
    ? Math.min(subtitleMatch.score, 600) * 0.6 + 200
    : -Infinity;
  const keywordTier =
    bestKeywordScore > -Infinity ? Math.min(bestKeywordScore, 500) * 0.4 : -Infinity;

  const score = Math.max(titleTier, subtitleTier, keywordTier);

  return {
    matched: true,
    score,
    titleIndices: titleMatch.matched ? titleMatch.indices : [],
    subtitleIndices: subtitleMatch.matched ? subtitleMatch.indices : [],
  };
}

/**
 * Safely renders `text` into `container` wrapping matched character positions in `<mark>`.
 * Uses DOM TextNodes exclusively (XSS-safe).
 * @param {HTMLElement} container
 * @param {string} text
 * @param {number[]} indices
 */
export function renderHighlightedText(container, text, indices) {
  container.textContent = '';
  if (!text) return;

  if (!Array.isArray(indices) || indices.length === 0) {
    container.appendChild(document.createTextNode(text));
    return;
  }

  const indexSet = new Set(indices);
  let i = 0;

  while (i < text.length) {
    const isHit = indexSet.has(i);
    let j = i + 1;
    while (j < text.length && indexSet.has(j) === isHit) {
      j++;
    }
    const slice = text.slice(i, j);
    if (isHit) {
      const mark = document.createElement('mark');
      mark.className = 'cmd-match';
      mark.textContent = slice;
      container.appendChild(mark);
    } else {
      container.appendChild(document.createTextNode(slice));
    }
    i = j;
  }
}
