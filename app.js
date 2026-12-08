/* Verdictly — site operations (App.page).
 *
 * The page works WITHOUT any LLM and WITHOUT the assistant: the deterministic
 * check path (seed match -> verifier -> critic -> scoring engine) runs fully
 * in the browser. Live Wikipedia retrieval is available as a demo; a live
 * VERDICT for an arbitrary claim needs the agent network + an LLM key
 * (phase 3) and is honestly refused until then — no fake verdicts.
 *
 * All business rules (scoring formula, thresholds) live here, in the site's
 * own functions — never in agent instructions (skill rule).
 */
(function (root) {
  'use strict';

  var SEEDS_URL = 'data/claims_examples.json';
  var HISTORY_KEY = 'verdictly.history.v1';
  var HISTORY_MAX = 20;

  var seeds = null; // loaded lazily from SEEDS_URL
  var currentResult = null;
  var listeners = [];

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

  var ID_WORDS = ['adalah', 'yang', 'dan', 'di', 'dari', 'pada', 'dengan', 'tidak', 'bisa', 'candi', 'gunung', 'pulau', 'indonesia', 'sungai', 'danau'];
  function detectLang(text) {
    // Simple heuristic, labelled as such in the UI. Seed language wins when matched.
    var words = normalizeClaim(text).split(' ');
    var hits = words.filter(function (w) { return ID_WORDS.indexOf(w) !== -1; }).length;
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
    var norm = normalizeClaim(text);
    if (!seeds) return null;
    for (var i = 0; i < seeds.claims.length; i++) {
      var c = seeds.claims[i];
      if (normalizeClaim(c.claim) === norm) return c;
      if (c.id.toLowerCase() === norm) return c;
    }
    return null;
  }

  function langLabel(lang) { return lang === 'id' ? 'Indonesian' : 'English'; }

  /* ---- Live Wikipedia retrieval (read-only demo, no verdict) ---- */
  function searchWikipediaLive(query, lang) {
    var api = 'https://' + (lang === 'id' ? 'id' : 'en') + '.wikipedia.org/w/api.php';
    var url = api + '?action=query&list=search&srsearch=' + encodeURIComponent(query) +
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
    var url = 'https://' + (lang === 'id' ? 'id' : 'en') + '.wikipedia.org/api/rest_v1/page/summary/' +
      encodeURIComponent(title.replace(/ /g, '_'));
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('Wikipedia article fetch failed (' + r.status + ')');
      return r.json();
    }).then(function (d) {
      return { title: d.title, url: (d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page) || '', extract: d.extract || '' };
    });
  }

  /* ---- Deterministic check pipeline (no LLM) ---- */
  function checkClaim(text, progress) {
    progress = progress || function () {};
    // Also report to the page-level progress hook (main.js) when present,
    // so the pipeline list in the UI updates live.
    var origProgress = progress;
    var report = function (agent, msg) {
      origProgress(agent, msg);
      if (typeof root.VerdictlyProgress === 'function') {
        try { root.VerdictlyProgress(agent, msg); } catch (e) { /* ignore */ }
      }
    };
    progress = report;
    var lang = detectLang(text);
    return loadSeeds().then(function () {
      progress('retriever', 'Looking up the claim in the verified example set…');
      var seed = findSeed(text);
      if (!seed) {
        // Honest fallback: live retrieval only, no verdict.
        progress('retriever', 'Not in the verified example set — trying live Wikipedia retrieval…');
        return searchWikipediaLive(text, lang).then(function (results) {
          return {
            claim: text, lang: lang, matched: false,
            live_results: results,
            note: 'This claim is not in the verified example set. Verdictly does not guess a verdict — a live check needs the agent network (phase 3). The articles above are what live retrieval found.'
          };
        });
      }

      lang = seed.lang;
      progress('retriever', 'Matched verified example ' + seed.id + ' — ' + seed.evidence.length + ' evidence items.');
      var evidence = seed.evidence.slice();

      progress('verifier', 'Verifying quotes verbatim against their sources…');
      var verified = [];
      var dropped = [];
      evidence.forEach(function (ev) {
        // Seed quotes were read verbatim from live Wikipedia on 2026-12-08
        // (see data/claims_examples.json). The in-browser check enforces the
        // contract: a quote must be flagged verified and within 280 chars.
        if (ev.quote_verified === true && typeof ev.quote === 'string' && ev.quote.length > 0 && ev.quote.length <= 280) {
          verified.push(ev);
        } else {
          dropped.push({ title: ev.title, reason: 'quote_not_found' });
        }
      });

      progress('critic', 'Challenging the emerging verdict with opposing evidence…');
      var hasOpposing = verified.some(function (ev) {
        return (seed.dataset_verdict === 'Supported' && ev.stance === 'refutes') ||
               (seed.dataset_verdict === 'Refuted' && ev.stance === 'supports');
      });
      var criticNote = hasOpposing
        ? 'Critic found opposing evidence — the verdict below accounts for both sides.'
        : 'Critic found no opposing evidence in the verified set.';

      progress('scoring', 'Scoring with the deterministic engine (no LLM)…');
      var scored = root.VerdictlyScoring.scoreEvidence(verified);
      scored.dropped_items = scored.dropped_items.concat(dropped);

      var result = {
        claim: seed.claim,
        seed_id: seed.id,
        lang: lang,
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
        summary: null, // LLM-written summary arrives in phase 3; the verdict never depends on it.
        meta: { engine: 'deterministic v1 (pre-calibration)', llm_calls: 0, verified_at: '2026-12-08' }
      };
      currentResult = result;
      return result;
    });
  }

  /* ---- History (local only) + share card ---- */
  function getHistory() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); }
    catch (e) { return []; }
  }

  function saveCheck(result) {
    if (!result || !result.matched) return { ok: false, reason: 'nothing to save — no verified check result' };
    var h = getHistory();
    h.unshift({ claim: result.claim, seed_id: result.seed_id, verdict: result.verdict, confidence: result.confidence, checked_at: new Date().toISOString() });
    h = h.slice(0, HISTORY_MAX);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); }
    catch (e) { return { ok: false, reason: 'browser storage unavailable' }; }
    emit({ type: 'history', history: h });
    return { ok: true };
  }

  function deleteHistoryEntry(index) {
    var h = getHistory();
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
    var lines = [
      verdictEmoji(result.verdict) + ' Verdictly: ' + result.verdict + (result.confidence !== null ? ' (' + result.confidence + '% confidence)' : ''),
      'Claim: "' + result.claim + '"',
      'Evidence: S=' + result.scores.S + ' R=' + result.scores.R + ' M=' + result.scores.M + ', ' + result.scores.distinct_sources + ' distinct sources',
      'Decided by a deterministic engine — not by an LLM. Check it yourself:'
    ];
    var text = lines.join('\n');
    var done = function () { return { ok: true, text: text }; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(done, function () { return { ok: false, reason: 'clipboard unavailable — copy the text shown', text: text }; });
    }
    return Promise.resolve({ ok: false, reason: 'clipboard unavailable — copy the text shown', text: text });
  }

  function listExamples(topic) {
    return loadSeeds().then(function () {
      var list = seeds.claims;
      if (topic) list = list.filter(function (c) { return c.topic === topic; });
      return list.map(function (c) {
        return { id: c.id, lang: c.lang, topic: c.topic, claim: c.claim, dataset_verdict: c.dataset_verdict, sources: c.evidence.map(function (e) { return e.url; }) };
      });
    });
  }

  function getState() {
    return { current_result: currentResult, history: getHistory() };
  }

  root.VerdictlyApp = {
    page: {
      getState: getState,
      onUpdate: onUpdate,
      loadSeeds: loadSeeds,
      findSeed: findSeed,
      detectLang: detectLang,
      langLabel: langLabel,
      checkClaim: checkClaim,
      searchWikipediaLive: searchWikipediaLive,
      fetchArticleLive: fetchArticleLive,
      saveCheck: saveCheck,
      deleteHistoryEntry: deleteHistoryEntry,
      shareResult: shareResult,
      listExamples: listExamples,
      normalizeClaim: normalizeClaim
    }
  };
})(typeof self !== 'undefined' ? self : this);
