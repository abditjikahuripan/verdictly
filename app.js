/* Verdictly — site operations (App.page).
 *
 * ES module. The page script is loaded once as a module (index.html loads
 * main.js, which imports this file; site-actions.js imports the same URL),
 * so there is exactly one page object and one state — see the
 * agentify-website skill (references/site_actions.md).
 *
 * The page works WITHOUT any LLM and WITHOUT the assistant: the deterministic
 * check path (seed match -> verifier -> critic -> scoring engine) runs fully
 * in the browser. Live Wikipedia retrieval is available as a demo; a live
 * VERDICT for an arbitrary claim needs the agent network + an LLM key
 * (the assistant, BYOK) and is honestly refused until then — no fake verdicts.
 *
 * All business rules (scoring formula, thresholds) live here, in the site's
 * own functions — never in agent instructions (skill rule).
 *
 * scoring.js is imported for its side effect: it sets
 * globalThis.VerdictlyScoring (browser) or module.exports (Node).
 */
import "./scoring.js";

const root = globalThis;

const SEEDS_URL = 'data/claims_examples.json';
const HISTORY_KEY = 'verdictly.history.v1';
const HISTORY_MAX = 20;

let seeds = null; // loaded lazily from SEEDS_URL
let currentResult = null;
const listeners = [];

function onUpdate(fn) { listeners.push(fn); }
function emit(state) { listeners.forEach(function (fn) { try { fn(state); } catch (e) { console.error(e); } }); }

function normalizeClaim(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[""]/g, '"')
    .replace(/['']/g, "'")
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ID_WORDS = ['adalah', 'yang', 'dan', 'di', 'dari', 'pada', 'dengan', 'tidak', 'bisa', 'candi', 'gunung', 'pulau', 'indonesia', 'sungai', 'danau'];
function detectLang(text) {
  // Simple heuristic, labelled as such in the UI. Seed language wins when matched.
  const words = normalizeClaim(text).split(' ');
  const hits = words.filter(function (w) { return ID_WORDS.indexOf(w) !== -1; }).length;
  return hits >= 2 ? 'id' : 'en';
}

function loadSeeds() {
  if (seeds) return Promise.resolve(seeds);
  return fetch(SEEDS_URL).then(function (r) {
    if (!r.ok) throw new Error('Could not load example claims (' + r.status + ')');
    return r.json();
  }).then(function (data) { seeds = data; return seeds; });
}

/* Exact normalised match, or a dataset id such as EN-03 / ID-14. */
function findSeed(text) {
  const norm = normalizeClaim(text);
  if (!seeds) return null;
  for (let i = 0; i < seeds.claims.length; i++) {
    const c = seeds.claims[i];
    if (normalizeClaim(c.claim) === norm) return c;
    if (c.id.toLowerCase() === norm) return c;
  }
  return null;
}

function langLabel(lang) { return lang === 'id' ? 'Indonesian' : 'English'; }

/* ---- Live Wikipedia retrieval (read-only demo, no verdict) ---- */
function searchWikipediaLive(query, lang) {
  const api = 'https://' + (lang === 'id' ? 'id' : 'en') + '.wikipedia.org/w/api.php';
  const url = api + '?action=query&list=search&srsearch=' + encodeURIComponent(query) +
    '&srlimit=5&format=json&origin=*';
  return fetch(url).then(function (r) {
    if (!r.ok) throw new Error('Wikipedia search failed (' + r.status + ')');
    return r.json();
  }).then(function (d) {
    return (d.query.search || []).map(function (s, i) {
      return {
        rank: i,
        title: s.title,
        url: 'https://' + (lang === 'id' ? 'id' : 'en') + '.wikipedia.org/wiki/' + encodeURIComponent(s.title.replace(/ /g, '_')),
        snippet: s.snippet.replace(/<[^>]+>/g, '')
      };
    });
  });
}

function fetchArticleLive(title, lang) {
  const url = 'https://' + (lang === 'id' ? 'id' : 'en') + '.wikipedia.org/api/rest_v1/page/summary/' +
    encodeURIComponent(title.replace(/ /g, '_'));
  return fetch(url).then(function (r) {
    if (!r.ok) throw new Error('Wikipedia article fetch failed (' + r.status + ')');
    return r.json();
  }).then(function (d) {
    return { title: d.title, url: (d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page) || '', extract: d.extract || '' };
  });
}

/* Full article text (Action API extracts, REST summary as fallback).
 * Used by the live verifier: seed quotes can live in a section beyond the
 * lead (e.g. EN-02's Great Wall quote), so the summary alone cannot verify
 * them. `origin=*` makes the Action API callable from the browser. */
function fetchArticleFullLive(title, lang) {
  const api = 'https://' + (lang === 'id' ? 'id' : 'en') + '.wikipedia.org/w/api.php';
  const url = api + '?action=query&prop=extracts|info&explaintext=1&inprop=url&titles=' +
    encodeURIComponent(title) + '&format=json&origin=*';
  return fetch(url).then(function (r) {
    if (!r.ok) throw new Error('Wikipedia article fetch failed (' + r.status + ')');
    return r.json();
  }).then(function (d) {
    const pages = d.query && d.query.pages ? Object.values(d.query.pages) : [];
    const p = pages[0];
    if (p && !p.missing && p.extract && p.extract.trim().length > 0) {
      return { title: p.title, url: p.canonicalurl || '', text: p.extract, via: 'action-extracts' };
    }
    throw new Error('Wikipedia article has no extract text');
  }).catch(function () {
    return fetchArticleLive(title, lang).then(function (s) {
      return { title: s.title, url: s.url, text: s.extract, via: 'rest-summary' };
    });
  });
}

/* ---- Deterministic check pipeline (no LLM) ---- */
function checkClaim(text, progress) {
  progress = progress || function () {};
  // Also report to the page-level progress hook (main.js) when present,
  // so the pipeline list in the UI updates live.
  const origProgress = progress;
  const report = function (agent, msg) {
    origProgress(agent, msg);
    if (typeof root.VerdictlyProgress === 'function') {
      try { root.VerdictlyProgress(agent, msg); } catch (e) { /* ignore */ }
    }
  };
  progress = report;
  const lang = detectLang(text);
  return loadSeeds().then(function () {
    progress('retriever', 'Looking up the claim in the verified example set…');
    const seed = findSeed(text);
    if (!seed) {
      // Honest fallback: live retrieval only, no verdict.
      progress('retriever', 'Not in the verified example set — trying live Wikipedia retrieval…');
      return searchWikipediaLive(text, lang).then(function (results) {
        return {
          claim: text, lang: lang, matched: false,
          live_results: results,
          note: 'This claim is not in the verified example set. Verdictly does not guess a verdict — a live check needs the assistant and your own LLM key (BYOK). The articles above are what live retrieval found.'
        };
      });
    }

    const seedLang = seed.lang;
    progress('retriever', 'Matched verified example ' + seed.id + ' — ' + seed.evidence.length + ' evidence items.');
    const evidence = seed.evidence.slice();

    progress('verifier', 'Verifying quotes verbatim against live Wikipedia…');
    // LIVE verification, not the static flag: each seed quote is fetched
    // from its article as it stands now and checked as a substring with
    // the shared verifier (scoring.js). A quote that is no longer verbatim
    // is dropped as quote_not_found. A fetch that fails (offline) falls
    // back to the quote as pre-verified on 2026-12-08 — the seed file's
    // flag is true for that date (re-verified by the independent audit) —
    // and the result says so honestly instead of claiming a live check.
    const checks = evidence.map(function (ev) {
      if (typeof ev.quote !== 'string' || ev.quote.length === 0) {
        return Promise.resolve({ ev: ev, status: 'dropped', reason: 'quote_empty' });
      }
      if (ev.quote.length > 280) {
        return Promise.resolve({ ev: ev, status: 'dropped', reason: 'quote_too_long' });
      }
      return fetchArticleFullLive(ev.title, ev.lang || seedLang).then(function (art) {
        const v = root.VerdictlyScoring.verifyQuote(ev.quote, art.text);
        return v.verified
          ? { ev: ev, status: 'live' }
          : { ev: ev, status: 'dropped', reason: 'quote_not_found' };
      }).catch(function () {
        return ev.quote_verified === true
          ? { ev: ev, status: 'pre-verified' }
          : { ev: ev, status: 'dropped', reason: 'source_unreachable' };
      });
    });
    return Promise.all(checks).then(function (checked) {
      const verified = [];
      const dropped = [];
      checked.forEach(function (c) {
        if (c.status === 'dropped') {
          dropped.push({ title: c.ev.title, reason: c.reason });
        } else {
          verified.push(Object.assign({}, c.ev, { verification: c.status }));
        }
      });
      const liveCount = checked.filter(function (c) { return c.status === 'live'; }).length;

      progress('critic', 'Challenging the emerging verdict with opposing evidence…');
      const hasOpposing = verified.some(function (ev) {
        return (seed.dataset_verdict === 'Supported' && ev.stance === 'refutes') ||
               (seed.dataset_verdict === 'Refuted' && ev.stance === 'supports');
      });
      const criticNote = hasOpposing
        ? 'Critic found opposing evidence — the verdict below accounts for both sides.'
        : 'Critic found no opposing evidence in the verified set.';

      progress('scoring', 'Scoring with the deterministic engine (no LLM)…');
      const scored = root.VerdictlyScoring.scoreEvidence(verified);
      scored.dropped_items = scored.dropped_items.concat(dropped);

      const result = {
        claim: seed.claim,
        seed_id: seed.id,
        lang: seedLang,
        matched: true,
        dataset_verdict: seed.dataset_verdict,
        verdict: scored.verdict,
        verdict_id: scored.verdict_id,
        confidence: scored.confidence,
        contested: scored.contested,
        scores: scored.scores,
        evidence: scored.evidence,
        neutral_evidence: scored.neutral_evidence,
        dropped_items: scored.dropped_items,
        gaps: seed.gaps || [],
        critic_note: criticNote,
        summary: null, // LLM-written summary arrives with the assistant; the verdict never depends on it.
        meta: { engine: 'deterministic v1 (pre-calibration)', llm_calls: 0,
          verified_at: liveCount === verified.length ? new Date().toISOString().slice(0, 10) : '2026-12-08',
          verification: verified.length === 0 ? 'none — all items dropped'
            : liveCount === verified.length ? 'live'
            : 'pre-verified 2026-12-08 (live check unavailable for ' + (verified.length - liveCount) + ' item(s))' }
      };
      currentResult = result;
      return result;
    });
  });
}

/* ---- History (local only) + share card ---- */
function getHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) { return []; }
}

function saveCheck(result) {
  if (!result || !result.matched) return { ok: false, reason: 'nothing to save — no verified check result' };
  const h = getHistory();
  h.unshift({ claim: result.claim, seed_id: result.seed_id, verdict: result.verdict, confidence: result.confidence, checked_at: new Date().toISOString() });
  const trimmed = h.slice(0, HISTORY_MAX);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed)); }
  catch (e) { return { ok: false, reason: 'browser storage unavailable' }; }
  emit({ type: 'history', history: trimmed });
  return { ok: true };
}

function deleteHistoryEntry(index) {
  const h = getHistory();
  if (index < 0 || index >= h.length) return { ok: false, reason: 'no such entry' };
  h.splice(index, 1);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); } catch (e) { return { ok: false, reason: 'browser storage unavailable' }; }
  emit({ type: 'history', history: h });
  return { ok: true };
}

function verdictEmoji(v) {
  return v === 'Supported' ? '✅' : v === 'Refuted' ? '❌' : '❔';
}

function shareResult(result) {
  if (!result || !result.matched) return { ok: false, reason: 'nothing to share — no verified check result' };
  const lines = [
    verdictEmoji(result.verdict) + ' Verdictly: ' + result.verdict + (result.confidence !== null ? ' (' + result.confidence + '% confidence)' : ''),
    'Claim: "' + result.claim + '"',
    'Evidence: S=' + result.scores.S + ' R=' + result.scores.R + ' M=' + result.scores.M + ', ' + result.scores.distinct_sources + ' distinct sources',
    'Decided by a deterministic engine — not by an LLM. Check it yourself:'
  ];
  const text = lines.join('\n');
  const done = function () { return { ok: true, text: text }; };
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(done, function () { return { ok: false, reason: 'clipboard unavailable — copy the text shown', text: text }; });
  }
  return Promise.resolve({ ok: false, reason: 'clipboard unavailable — copy the text shown', text: text });
}

function listExamples(topic) {
  return loadSeeds().then(function () {
    let list = seeds.claims;
    if (topic) list = list.filter(function (c) { return c.topic === topic; });
    return list.map(function (c) {
      return { id: c.id, lang: c.lang, topic: c.topic, claim: c.claim, dataset_verdict: c.dataset_verdict, sources: c.evidence.map(function (e) { return e.url; }) };
    });
  });
}

function getState() {
  return { current_result: currentResult, history: getHistory() };
}

export const page = {
  getState: getState,
  onUpdate: onUpdate,
  loadSeeds: loadSeeds,
  findSeed: findSeed,
  detectLang: detectLang,
  langLabel: langLabel,
  checkClaim: checkClaim,
  searchWikipediaLive: searchWikipediaLive,
  fetchArticleLive: fetchArticleLive,
  fetchArticleFullLive: fetchArticleFullLive,
  saveCheck: saveCheck,
  deleteHistoryEntry: deleteHistoryEntry,
  shareResult: shareResult,
  listExamples: listExamples,
  normalizeClaim: normalizeClaim
};

export const App = { page: page };

// Kept for the page's own wiring and the Node tests, which read the global.
root.VerdictlyApp = { page: page };
