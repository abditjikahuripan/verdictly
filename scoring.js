/* Verdictly — deterministic scoring engine (port of Veriklaim scoring v1).
 *
 * Source of truth: ~/workspace/goals/codegeist-2026/machine-age-bukti/ARCHITECTURE.md §3.
 * Rules (pre-calibration defaults — change only after labelled evaluation):
 *   w = tier x rank_decay,  rank_decay = 1 / (1 + 0.15 x rank)
 *   tiers: wikipedia 1.0, trusted_media 0.8, other 0.5
 *   dedup: same URL counts once (highest weight wins); max 8 items per verdict
 *   S = sum supports, R = sum refutes, N = sum neutrals (shown, never decides)
 *   M = S + R, ratio = S / (S + R), D = distinct URLs behind S or R
 *   M < 0.5                                  -> Insufficient evidence
 *   ratio >= 0.70 and M >= 1.5 and D >= 2    -> Supported
 *   ratio <= 0.30 and M >= 1.5 and D >= 2    -> Refuted
 *   otherwise                                -> Insufficient evidence
 *   contested flag: min(S, R) >= 0.8
 *   confidence (firm verdicts only): round(50 + 50 x margin x mass_factor),
 *     margin = |S - R| / (S + R), mass_factor = min(1, M / 3). Range 50-100.
 *   No confidence number is shown for Insufficient evidence.
 *
 * Pure functions: no LLM, no I/O, no network. Works in the browser and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VerdictlyScoring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TIERS = { wikipedia: 1.0, trusted_media: 0.8, other: 0.5 };
  var MAX_ITEMS = 8;

  function round2(x) { return Math.round(x * 100) / 100; }

  /* One shared quote normalisation, used by the site actions, the bridge
   * actions, the in-browser verifier (app.js) and the evaluation script:
   * NFKC, curly quotes/dashes folded to straight ones, whitespace
   * collapsed, case folded. A quote copied with curly quotes therefore
   * verifies against article text with straight quotes, and vice versa. */
  function normalizeText(s) {
    return (s || '').normalize('NFKC')
      .replace(/[‘’‚‛]/g, "'").replace(/[“”„]/g, '"')
      .replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  /* Verbatim quote check on the shared normalisation: the normalised quote
   * must appear as a substring of the normalised article text. Pure
   * function; the 280-char contract is enforced by the callers. */
  function verifyQuote(quote, articleText) {
    if (typeof quote !== 'string' || quote.length === 0) return { verified: false, reason: 'quote_empty' };
    var found = normalizeText(articleText).indexOf(normalizeText(quote)) !== -1;
    return found ? { verified: true } : { verified: false, reason: 'quote_not_found' };
  }

  function rankDecay(rank) {
    return 1 / (1 + 0.15 * rank);
  }

  function tierWeight(sourceTier) {
    return Object.prototype.hasOwnProperty.call(TIERS, sourceTier)
      ? TIERS[sourceTier]
      : TIERS.other;
  }

  function itemWeight(item) {
    return tierWeight(item.source_tier) * rankDecay(item.rank || 0);
  }

  /* Deduplicate by URL (keep highest weight), then keep the top 8 by weight. */
  function dedupeAndCap(items) {
    var byUrl = new Map();
    items.forEach(function (item) {
      var w = itemWeight(item);
      var prev = byUrl.get(item.url);
      if (!prev || w > prev._w) byUrl.set(item.url, Object.assign({}, item, { _w: w }));
    });
    return Array.from(byUrl.values())
      .sort(function (a, b) { return b._w - a._w; })
      .slice(0, MAX_ITEMS);
  }

  function scoreEvidence(rawItems) {
    var items = dedupeAndCap(rawItems || []);
    var S = 0, R = 0, N = 0;
    var sources = new Set();
    var dropped = [];
    var evidence = items.map(function (item) {
      var w = round2(item._w);
      var out = Object.assign({}, item, { weight: w });
      delete out._w;
      return out;
    });
    // Items dropped by the cap are reported, not hidden.
    var keptUrls = new Set(evidence.map(function (e) { return e.url; }));
    (rawItems || []).forEach(function (item) {
      if (!keptUrls.has(item.url)) {
        dropped.push({ title: item.title || item.url, reason: 'cap_exceeded' });
      }
    });

    evidence.forEach(function (item) {
      if (item.stance === 'supports') { S += item.weight; sources.add(item.url); }
      else if (item.stance === 'refutes') { R += item.weight; sources.add(item.url); }
      else if (item.stance === 'neutral') { N += item.weight; }
    });
    S = round2(S); R = round2(R); N = round2(N);
    var M = round2(S + R);
    var ratio = M > 0 ? round2(S / M) : null;
    var D = sources.size;

    var verdict, verdictId;
    if (M < 0.5) { verdict = 'Insufficient evidence'; verdictId = 'Tidak cukup bukti'; }
    else if (ratio >= 0.70 && M >= 1.5 && D >= 2) { verdict = 'Supported'; verdictId = 'Didukung'; }
    else if (ratio <= 0.30 && M >= 1.5 && D >= 2) { verdict = 'Refuted'; verdictId = 'Diragukan'; }
    else { verdict = 'Insufficient evidence'; verdictId = 'Tidak cukup bukti'; }

    var confidence = null;
    if (verdict !== 'Insufficient evidence' && M > 0) {
      var margin = Math.abs(S - R) / (S + R);
      var massFactor = Math.min(1, M / 3);
      confidence = Math.round(50 + 50 * margin * massFactor);
    }

    var contested = Math.min(S, R) >= 0.8;

    return {
      verdict: verdict,
      verdict_id: verdictId,
      confidence: confidence,
      contested: contested,
      scores: { S: S, R: R, N: N, M: M, ratio: ratio, distinct_sources: D },
      evidence: evidence,
      neutral_evidence: evidence.filter(function (e) { return e.stance === 'neutral'; }),
      dropped_items: dropped
    };
  }

  return {
    TIERS: TIERS,
    MAX_ITEMS: MAX_ITEMS,
    rankDecay: rankDecay,
    tierWeight: tierWeight,
    itemWeight: itemWeight,
    normalizeText: normalizeText,
    verifyQuote: verifyQuote,
    scoreEvidence: scoreEvidence
  };
});
