/* Verdictly end-to-end flow test (logic level, no browser).
 * Exercises the real app pipeline: claim text -> seed match -> verifier ->
 * critic -> scoring engine -> verdict, for all 6 seed claims plus one
 * unmatched claim (which must honestly refuse a verdict).
 *
 * Stubs: fetch serves the local seed file; localStorage + navigator are
 * minimal in-memory fakes. The real browser render is NOT covered here —
 * it needs a live browser check (see PROGRESS.md).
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
global.fetch = async (url) => {
  if (String(url).includes('claims_examples.json')) {
    return { ok: true, json: async () => seedJson };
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
  }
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
