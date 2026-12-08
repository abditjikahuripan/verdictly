/* Verdictly scoring engine tests.
 * Run: node --test tests/scoring.test.mjs   (from the verdictly/ folder)
 * The worked examples come from Veriklaim ARCHITECTURE.md §3.3 — they are
 * the ground truth for this port, not invented numbers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const scoring = require('../scoring.js');
const here = dirname(fileURLToPath(import.meta.url));
const seeds = JSON.parse(readFileSync(join(here, '..', 'data', 'claims_examples.json'), 'utf8'));

const approx = (a, b, eps = 0.011) => Math.abs(a - b) < eps;

test('worked example 2 (ARCHITECTURE.md §3.3): EN-02 Great Wall -> Refuted, confidence 71', () => {
  const items = [
    { title: 'Great Wall of China', url: 'https://en.wikipedia.org/wiki/Great_Wall_of_China', source_tier: 'wikipedia', rank: 0, stance: 'refutes', quote: 'x' },
    { title: 'Great Wall of China (2)', url: 'https://en.wikipedia.org/wiki/History_of_the_Great_Wall_of_China', source_tier: 'wikipedia', rank: 2, stance: 'refutes', quote: 'x' },
    { title: 'News allowlist', url: 'https://example-news.test/great-wall', source_tier: 'trusted_media', rank: 4, stance: 'supports', quote: 'x' }
  ];
  const r = scoring.scoreEvidence(items);
  assert.ok(approx(r.scores.S, 0.50), `S=${r.scores.S}`);
  assert.ok(approx(r.scores.R, 1.77), `R=${r.scores.R}`);
  assert.ok(approx(r.scores.M, 2.27), `M=${r.scores.M}`);
  assert.ok(approx(r.scores.ratio, 0.22), `ratio=${r.scores.ratio}`);
  assert.equal(r.scores.distinct_sources, 3);
  assert.equal(r.verdict, 'Refuted');
  assert.equal(r.verdict_id, 'Diragukan');
  assert.equal(r.confidence, 71);
  assert.equal(r.contested, false);
});

test('worked example 1 (ARCHITECTURE.md §3.3): ratio 0.67 -> Insufficient evidence', () => {
  const items = [
    { title: 'A', url: 'https://en.wikipedia.org/wiki/A', source_tier: 'wikipedia', rank: 0, stance: 'supports', quote: 'x' },
    { title: 'B', url: 'https://en.wikipedia.org/wiki/B', source_tier: 'wikipedia', rank: 2, stance: 'supports', quote: 'x' },
    { title: 'C', url: 'https://en.wikipedia.org/wiki/C', source_tier: 'wikipedia', rank: 1, stance: 'refutes', quote: 'x' }
  ];
  const r = scoring.scoreEvidence(items);
  assert.ok(approx(r.scores.S, 1.77), `S=${r.scores.S}`);
  assert.ok(approx(r.scores.R, 0.87), `R=${r.scores.R}`);
  assert.ok(approx(r.scores.ratio, 0.67), `ratio=${r.scores.ratio}`);
  assert.equal(r.verdict, 'Insufficient evidence');
  assert.equal(r.confidence, null); // no confidence number for abstentions
});

test('empty evidence -> Insufficient evidence, M=0, no confidence', () => {
  const r = scoring.scoreEvidence([]);
  assert.equal(r.verdict, 'Insufficient evidence');
  assert.equal(r.scores.M, 0);
  assert.equal(r.scores.ratio, null);
  assert.equal(r.confidence, null);
});

test('distinct-source rule: strong evidence from ONE source only -> Insufficient', () => {
  const items = [
    { title: 'A', url: 'https://en.wikipedia.org/wiki/A', source_tier: 'wikipedia', rank: 0, stance: 'supports', quote: 'x' },
    { title: 'A section 2', url: 'https://en.wikipedia.org/wiki/A', source_tier: 'wikipedia', rank: 1, stance: 'supports', quote: 'x' }
  ];
  const r = scoring.scoreEvidence(items);
  assert.equal(r.scores.distinct_sources, 1);
  assert.equal(r.verdict, 'Insufficient evidence');
});

test('dedupe: same URL twice keeps the highest weight only', () => {
  const items = [
    { title: 'A', url: 'https://en.wikipedia.org/wiki/A', source_tier: 'wikipedia', rank: 5, stance: 'supports', quote: 'x' },
    { title: 'A', url: 'https://en.wikipedia.org/wiki/A', source_tier: 'wikipedia', rank: 0, stance: 'supports', quote: 'x' }
  ];
  const r = scoring.scoreEvidence(items);
  assert.equal(r.evidence.length, 1);
  assert.equal(r.evidence[0].weight, 1.0);
});

test('contested flag: both sides substantial -> contested, verdict stays Insufficient', () => {
  const items = [
    { title: 'A', url: 'https://en.wikipedia.org/wiki/A', source_tier: 'wikipedia', rank: 0, stance: 'supports', quote: 'x' },
    { title: 'B', url: 'https://en.wikipedia.org/wiki/B', source_tier: 'wikipedia', rank: 1, stance: 'supports', quote: 'x' },
    { title: 'C', url: 'https://en.wikipedia.org/wiki/C', source_tier: 'wikipedia', rank: 0, stance: 'refutes', quote: 'x' },
    { title: 'D', url: 'https://en.wikipedia.org/wiki/D', source_tier: 'wikipedia', rank: 1, stance: 'refutes', quote: 'x' }
  ];
  const r = scoring.scoreEvidence(items);
  assert.equal(r.contested, true);
  assert.equal(r.verdict, 'Insufficient evidence'); // ratio 0.50 is between the thresholds
});

test('determinism: same input -> identical output', () => {
  const items = [
    { title: 'A', url: 'https://en.wikipedia.org/wiki/A', source_tier: 'wikipedia', rank: 0, stance: 'supports', quote: 'x' },
    { title: 'B', url: 'https://en.wikipedia.org/wiki/B', source_tier: 'wikipedia', rank: 1, stance: 'refutes', quote: 'x' }
  ];
  assert.equal(JSON.stringify(scoring.scoreEvidence(items)), JSON.stringify(scoring.scoreEvidence(items)));
});

test('cap: more than 8 items keeps the 8 highest-weight', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({
    title: `S${i}`, url: `https://example.test/${i}`, source_tier: 'other', rank: i, stance: 'supports', quote: 'x'
  }));
  const r = scoring.scoreEvidence(items);
  assert.equal(r.evidence.length, 8);
  assert.equal(r.dropped_items.length, 2);
});

/* verifyQuote (F5): one shared verifier — curly vs straight quotes,
 * dashes, case and whitespace are folded the same everywhere (site
 * actions, bridge actions, in-browser verifier, evaluation script). */
test('verifyQuote: curly quotes verify against straight quotes (and vice versa)', () => {
  const article = 'The cat sat on the mat. "Hello," she said.';
  assert.equal(scoring.verifyQuote('“Hello,” she said', article).verified, true);
  assert.equal(scoring.verifyQuote('"Hello," she said', 'The cat sat. “Hello,” she said.').verified, true);
  assert.equal(scoring.verifyQuote('Plato’s works', 'PLATO’S WORKS are old.').verified, true);
  assert.equal(scoring.verifyQuote("Plato's works", 'Plato’s works are old.').verified, true);
});

test('verifyQuote: dashes, case and whitespace are normalised; a missing quote fails', () => {
  const article = 'Apollo 11 (July 16–24, 1969) was the flight that first landed humans.';
  assert.equal(scoring.verifyQuote('Apollo 11 (July 16-24, 1969) was the flight', article).verified, true);
  assert.equal(scoring.verifyQuote('  apollo   11 (july 16–24, 1969)  ', article).verified, true);
  const missing = scoring.verifyQuote('The Moon is made of green cheese.', article);
  assert.equal(missing.verified, false);
  assert.equal(missing.reason, 'quote_not_found');
  assert.equal(scoring.verifyQuote('', article).verified, false);
});

test('normalizeText: NFKC + quote/dash folding is the shared normalisation', () => {
  assert.equal(scoring.normalizeText('“Hello” — world'), '"hello" - world');
});

/* Seed examples: the engine must reproduce the labelled dataset verdict
 * for every seed claim in data/claims_examples.json. */
for (const seed of seeds.claims) {
  test(`seed ${seed.id} (${seed.lang}): engine verdict matches dataset label "${seed.dataset_verdict}"`, () => {
    const r = scoring.scoreEvidence(seed.evidence);
    assert.equal(r.verdict, seed.dataset_verdict);
    if (seed.dataset_verdict === 'Insufficient evidence') {
      assert.equal(r.confidence, null);
    } else {
      assert.ok(r.confidence >= 50 && r.confidence <= 100, `confidence=${r.confidence}`);
      assert.equal(r.scores.distinct_sources >= 2, true);
    }
    // every seed quote is within the 280-char contract and verified
    for (const ev of seed.evidence) {
      assert.ok(ev.quote.length <= 280, `quote too long (${ev.quote.length}) in ${seed.id}`);
      assert.equal(ev.quote_verified, true);
    }
  });
}
