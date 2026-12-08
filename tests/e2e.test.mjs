/* Verdictly end-to-end flow test (logic level, no browser).
 * Exercises the real app pipeline: claim text -> seed match -> verifier ->
 * critic -> scoring engine -> verdict, for all 6 seed claims plus one
 * unmatched claim (which must honestly refuse a verdict).
 *
 * Stubs: fetch serves the local seed file plus stub Wikipedia article text
 * built from the seed quotes (Action API extracts + REST summary), so the
 * live-verification wiring is tested deterministically. The real browser
 * render is NOT covered here — it needs a live browser check (see
 * PROGRESS.md).
 *
 * Run: node --test tests/e2e.test.mjs   (from the verdictly/ folder)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const seedJson = JSON.parse(readFileSync(join(here, '..', 'data', 'claims_examples.json'), 'utf8'));

// ---- Browser globals faked for Node ----
global.self = globalThis;
global.localStorage = {
  _s: {},
  getItem(k) { return Object.prototype.hasOwnProperty.call(this._s, k) ? this._s[k] : null; },
  setItem(k, v) { this._s[k] = String(v); },
  removeItem(k) { delete this._s[k]; }
};
// Node 24 exposes navigator as a getter-only global; define it instead.
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
// Wikipedia article text served by the fetch stub: for each seed article
// title, the text is the seed quotes for that title joined together —
// enough to exercise the live-verification wiring deterministically (the
// real live run against Wikipedia is a separate script, see PROGRESS.md).
const wikiText = new Map();
for (const seed of seedJson.claims) {
  for (const ev of seed.evidence) {
    const key = ev.lang + ':' + ev.title;
    wikiText.set(key, (wikiText.get(key) || '') + ' ' + ev.quote);
  }
}
// Tests may override the served text per title (drop a quote / fail the
// fetch) to exercise the verifier's drop and fallback paths.
const wikiOverrides = new Map(); // key -> { text } | { error: true }
function wikiArticle(title, lang) {
  const key = lang + ':' + title;
  if (wikiOverrides.has(key)) {
    const o = wikiOverrides.get(key);
    if (o.error) throw new Error('Wikipedia article fetch failed (503)');
    return o.text;
  }
  return (wikiText.get(key) || '').trim();
}
global.fetch = async (url) => {
  const u = String(url);
  if (u.includes('claims_examples.json')) {
    return { ok: true, json: async () => seedJson };
  }
  if (u.includes('wikipedia.org/w/api.php') && u.includes('prop=extracts')) {
    const lang = u.includes('id.wikipedia.org') ? 'id' : 'en';
    const title = decodeURIComponent(new URL(u).searchParams.get('titles') || '').replace(/_/g, ' ');
    const text = wikiArticle(title, lang);
    return { ok: true, json: async () => ({ query: { pages: { 1: { title, extract: text, canonicalurl: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')) } } } }) };
  }
  if (u.includes('wikipedia.org/api/rest_v1/page/summary/')) {
    const lang = u.includes('id.wikipedia.org') ? 'id' : 'en';
    const title = decodeURIComponent(u.split('/page/summary/')[1] || '').replace(/_/g, ' ');
    const text = wikiArticle(title, lang);
    return { ok: true, json: async () => ({ title, extract: text, content_urls: { desktop: { page: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')) } } }) };
  }
  throw new Error('unexpected fetch in e2e test: ' + url);
};

// app.js is an ES module since phase 3 (it imports scoring.js for its side
// effect, which sets globalThis.VerdictlyScoring; app.js sets
// globalThis.VerdictlyApp). scoring.js is UMD: under Node's module-syntax
// detection it loads as CommonJS (module.exports), so the global app.js reads
// stays unset unless assigned here first. Load it with a dynamic import,
// after the browser globals are faked above.
globalThis.VerdictlyScoring = require('../scoring.js');
await import('../app.js');
const page = globalThis.VerdictlyApp.page;

test('e2e: every seed claim text produces its dataset verdict', async () => {
  for (const seed of seedJson.claims) {
    const r = await page.checkClaim(seed.claim);
    assert.equal(r.matched, true, seed.id + ' should match');
    assert.equal(r.seed_id, seed.id);
    assert.equal(r.verdict, seed.dataset_verdict, seed.id + ': engine vs dataset label');
    assert.equal(r.lang, seed.lang);
    assert.equal(r.evidence.length, 2, seed.id + ': 2 evidence items');
    assert.ok(r.meta.llm_calls === 0, 'no LLM calls on the deterministic path');
    // The verifier really fetched the article live (not the static flag):
    // both items carry the live verification mark.
    assert.ok(r.evidence.every((ev) => ev.verification === 'live'), seed.id + ': quotes verified live');
    assert.equal(r.meta.verification, 'live', seed.id + ': meta says live');
  }
});

test('e2e: verifier drops a quote that is no longer in the live article', async () => {
  // Serve the Apollo 11 article without its seed quote.
  wikiOverrides.set('en:Apollo 11', { text: 'Apollo 11 was a spaceflight. Nothing else here.' });
  try {
    const r = await page.checkClaim(seedJson.claims.find((c) => c.id === 'EN-03').claim);
    assert.equal(r.matched, true);
    assert.equal(r.evidence.length, 1, 'only the Apollo program item survives');
    assert.equal(r.dropped_items.some((d) => d.title === 'Apollo 11' && d.reason === 'quote_not_found'), true);
    // One supporting item (D=1, M=1.0) cannot reach a firm verdict.
    assert.equal(r.verdict, 'Insufficient evidence');
  } finally {
    wikiOverrides.delete('en:Apollo 11');
  }
});

test('e2e: verifier falls back honestly when the live fetch fails', async () => {
  wikiOverrides.set('en:Apollo 11', { error: true });
  wikiOverrides.set('en:Apollo program', { error: true });
  try {
    const r = await page.checkClaim(seedJson.claims.find((c) => c.id === 'EN-03').claim);
    assert.equal(r.matched, true);
    assert.equal(r.verdict, 'Supported', 'pre-verified fallback keeps the verdict');
    assert.ok(r.evidence.every((ev) => ev.verification === 'pre-verified'));
    assert.match(r.meta.verification, /pre-verified 2026-12-08/);
  } finally {
    wikiOverrides.delete('en:Apollo 11');
    wikiOverrides.delete('en:Apollo program');
  }
});

test('e2e: corrupted history storage (non-array) is treated as empty, not a crash', async () => {
  global.localStorage.setItem('verdictly.history.v1', '"tampered"');
  assert.deepEqual(page.getState().history, []);
  const r = await page.checkClaim(seedJson.claims[0].claim);
  assert.equal(page.saveCheck(r).ok, true);
  assert.equal(page.getState().history.length, 1);
  global.localStorage.setItem('verdictly.history.v1', '{"not":"an array"}');
  assert.equal(page.deleteHistoryEntry(0).ok, false);
  assert.deepEqual(page.getState().history, []);
  global.localStorage.removeItem('verdictly.history.v1');
});

test('e2e: dataset id lookup works (e.g. "EN-03")', async () => {
  const r = await page.checkClaim('EN-03');
  assert.equal(r.matched, true);
  assert.equal(r.seed_id, 'EN-03');
  assert.equal(r.verdict, 'Supported');
});

test('e2e: unmatched claim honestly refuses a verdict (no guessing)', async () => {
  // fetch stub only serves the seed file; live search would hit the network,
  // so this test pins the matcher: an unknown claim must not match a seed.
  assert.equal(page.findSeed('The Moon is made of green cheese.'), null);
  assert.equal(page.findSeed('Some random claim nobody verified'), null);
});

test('e2e: language heuristic labels Indonesian claims as id', () => {
  assert.equal(page.detectLang('Candi Borobudur dibangun pada abad ke-9'), 'id');
  assert.equal(page.detectLang('Apollo 11 landed on the Moon'), 'en');
});

test('e2e: save + history round-trip stays in local storage', async () => {
  const r = await page.checkClaim(seedJson.claims[0].claim);
  const saved = page.saveCheck(r);
  assert.equal(saved.ok, true);
  const h = page.getState().history;
  assert.equal(h.length, 1);
  assert.equal(h[0].seed_id, seedJson.claims[0].id);
  assert.equal(page.deleteHistoryEntry(0).ok, true);
  assert.equal(page.getState().history.length, 0);
});

test('e2e: save refuses a result with no verified check', () => {
  assert.equal(page.saveCheck(null).ok, false);
  assert.equal(page.saveCheck({ matched: false }).ok, false);
});
