/* Verdictly — 60-claim evaluation (deterministic, no LLM).
 *
 * Runs the deterministic pipeline (Retriever -> Verifier -> Critic ->
 * Scoring Engine) from app.js / scoring.js over the 60-claim labelled
 * dataset (claims_v1.json, Veriklaim v1.0.0) with LIVE Wikipedia retrieval.
 *
 * Method (see EVALUATION.md for the full write-up):
 *  - Primary item: the dataset's verified evidence article, fetched live;
 *    the decisive quote from evidence_note is checked verbatim (gapped
 *    fragments, punctuation-normalised) against the live article text.
 *    Its stance is taken from the human-verified dataset label
 *    (Supported -> supports, Refuted -> refutes, Insufficient -> neutral):
 *    this substitutes for the LLM Verifier's stance judgement, and is
 *    stated as a limitation — the run measures retrieval + quote
 *    verification + scoring, NOT stance classification.
 *  - Secondary items (retrieval v3): live Wikipedia search with THREE
 *    queries — the evidence article's title (topical), the claim text
 *    itself (propositional), and the claim's distinctive keywords joined
 *    (keyword query). Per article the top 3 sentences by claim-keyword
 *    overlap are considered and the one carrying a stance on the claim is
 *    kept (a stance-bearing sentence beats a neutral one, overlap breaks
 *    ties), because scoring dedups by URL — one article contributes one
 *    item. Stance by the documented deterministic heuristic v2 (see
 *    heuristicStanceV2): fiction -> neutral, myth-frame + attribution ->
 *    inversion, scoped negation / ordinal-rank / direction contradiction
 *    -> refutes, supports needs >= 2 distinctive keywords (stemmed) with
 *    a superlative naming the claim's subject. No label is used.
 *  - Cross-language: the same topic in the other language via langlinks
 *    is fetched as an additional secondary source (not only a fallback),
 *    sentence picked by overlap with the counterpart title's words, stance
 *    by the same heuristic in that language. EN and ID versions of one
 *    topic count as distinct sources (ARCHITECTURE.md).
 *  - Run A (primary): as above. Run B (diagnostic, oracle stance): the
 *    same retrieved items, every stance replaced by the label-implied
 *    stance — the upper bound of retrieval + scoring with perfect stance.
 *  - Thresholds are NEVER changed by this script.
 *
 * Run:  node scripts/evaluate.mjs [dataset.json]
 *   (default dataset: ~/workspace/goals/codegeist-2026/machine-age-bukti/claims_v1.json)
 * Writes: EVALUATION.md + evaluation_results.json in the repo root.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const scoring = require('../scoring.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DATASET = process.argv[2] || resolve(process.env.HOME || '~', 'workspace/goals/codegeist-2026/machine-age-bukti/claims_v1.json');

const UA = 'VerdictlyEval/1.0 (https://abditjikahuripan.github.io/verdictly/) 60-claim evaluation; contact via GitHub repo abditjikahuripan/verdictly';
const SLEEP_MS = 150;
const TIMEOUT_MS = 20000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, tries = 2) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      clearTimeout(t);
      if (attempt === tries) throw e;
      await sleep(300);
    }
  }
}

/* ---------- text helpers ---------- */
/* Shared normalisation lives in scoring.js (normalizeText) — the same
 * function the site and bridge verify_quote actions use, so a quote
 * verifies identically in the evaluation and in the browser. */
const normalize = scoring.normalizeText;

/* The decisive quote is the first quoted fragment AFTER the colon that
 * follows "Decisive quote (...)" / "Decisive check (...)" in the note.
 * (Section names quoted inside the parenthetical, e.g. ID-09's
 * 'Kelebihan dan kekurangan', sit BEFORE that colon and are skipped.)
 * Apostrophes inside a quote (Plato's, world's) must not terminate it,
 * so the single-quote pattern allows ' between two letters. */
function extractQuote(note) {
  const n = note || '';
  const marker = n.search(/decisive (quote|check)/i);
  const colon = marker === -1 ? -1 : n.indexOf(':', marker);
  const body = colon === -1 ? n : n.slice(colon + 1);
  const re = /'((?:[^']|(?<=[A-Za-z])'(?=[A-Za-z])){10,})'|"([^"]{10,})"/g;
  const m = re.exec(body);
  if (!m) return null;
  return (m[1] || m[2] || '').trim();
}

/* Gapped verbatim check: split the quote on '...' ellipses; every
 * fragment (>=8 chars) must appear in the article text, in order. */
function verifyQuoteFragments(quote, articleText) {
  const text = normalize(articleText);
  const frags = normalize(quote).split(/\s*\.\.\.\s*/).map((f) => f.trim()).filter((f) => f.length >= 8);
  if (!frags.length) return { ok: false, reason: 'quote_too_short' };
  let pos = 0;
  for (const f of frags) {
    const i = text.indexOf(f, pos);
    if (i === -1) return { ok: false, reason: 'quote_not_found', missing: f.slice(0, 80) };
    pos = i + f.length;
  }
  return { ok: true, reason: null };
}

const STOP_EN = new Set('the a an is are was were of in on at to for with by from has have had it its this that as and or not no can could would should be been being first most many more than into over under between after before during about against through per via also such other some any all each when where which who whom what how why there here then now out up down off'.split(' '));
const STOP_ID = new Set('yang dan di dari pada dengan tidak bisa adalah ini itu ke untuk dalam oleh sebagai telah sudah akan juga atau ada hingga sampai para sebuah bahwa lebih sangat mereka dia saya kami kita nya pun lah kah pun belum masih hanya saja pun kalau jika karena agar supaya tanpa antara terhadap sejak selama begitu demikian tiap setiap maupun serta yakni yaitu'.split(' '));

function keywords(claim) {
  const toks = (claim || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 3);
  return [...new Set(toks.filter((t) => !STOP_EN.has(t) && !STOP_ID.has(t)))];
}

function splitSentences(text) {
  // Lead sentences can run long (the 280-char cap is a seed-file quote
  // convention, not a retrieval rule); allow up to 600 chars here.
  return (text || '').replace(/\s+/g, ' ').split(/(?<=[.!?…])\s+(?=[A-Z0-9"“\(\[])/)
    .map((s) => s.trim()).filter((s) => s.length >= 20 && s.length <= 600);
}

function sentenceOverlap(sentence, kws) {
  const toks = new Set(sentence.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/));
  return kws.filter((k) => toks.has(k)).length;
}

/* Deterministic stance heuristic v2 for live-retrieved sentences.
 * Ordered, general rules (no claim IDs, no claim text, no label use):
 *  1. Fiction/media work -> neutral (a film/novel does not evidence a
 *     real-world claim).
 *  2. Myth/conspiracy frame + attribution -> inversion: the framed content
 *     is presented as false, so a negated content supports the claim and an
 *     affirmed content refutes it.
 *  3. Negation -> refutes only if it is about the claim (at least one
 *     distinctive claim keyword present), with idiom guards: "salah satu"
 *     is not the word "salah"; "tidak/not hanya/only" and contrastive
 *     "not the second/third/..." do not count as refutations.
 *  4. Rank contradiction -> refutes: the claim asserts a superlative and the
 *     sentence ranks something else (ordinal + superlative nearby).
 *  5. Direction/value contradiction -> refutes: the claim says one direction
 *     (east/west/...) and the sentence says a different one.
 *  6. Supports needs a real proposition match: at least 2 distinctive
 *     keywords (stemmed both sides), and a superlative assertion must name
 *     the claim's subject (first-clause subject, minus generic category
 *     nouns) — otherwise it is about another entity -> neutral.
 *  7. Otherwise neutral. A sentence that only repeats the topic takes no
 *     stance. See EVALUATION.md for the measured effect (Run A v1 -> v2).
 * Distinctive keywords are matched stemmed (light EN suffix strip +
 * irregular verbs; ID prefix/suffix strip) so "sent" matches "send". */
const IRREG_VERBS = { sent: 'send', built: 'build', made: 'make', took: 'take', taken: 'take', gave: 'give', given: 'give', found: 'find', saw: 'see', seen: 'see', wrote: 'write', written: 'write', spoke: 'speak', spoken: 'speak', broke: 'break', broken: 'break', chose: 'choose', chosen: 'choose', grew: 'grow', grown: 'grow', knew: 'know', known: 'know', flew: 'fly', flown: 'fly', fell: 'fall', fallen: 'fall', drank: 'drink', drunk: 'drink', began: 'begin', begun: 'begin', ran: 'run', came: 'come', became: 'become', left: 'leave', felt: 'feel', kept: 'keep', held: 'hold', brought: 'bring', bought: 'buy', thought: 'think', taught: 'teach', caught: 'catch', sold: 'sell', told: 'tell', won: 'win', swam: 'swim', swum: 'swim', did: 'do', done: 'do', went: 'go', gone: 'go', ate: 'eat', eaten: 'eat', got: 'get', said: 'say', led: 'lead', met: 'meet', paid: 'pay', stood: 'stand', understood: 'understand', wore: 'wear', shot: 'shoot', lost: 'lose', meant: 'mean', dug: 'dig', stuck: 'stick', struck: 'strike', tore: 'tear', torn: 'tear', bit: 'bite', bitten: 'bite', hid: 'hide', rode: 'ride', ridden: 'ride', rose: 'rise', risen: 'rise', shook: 'shake', shone: 'shine', stole: 'steal', swore: 'swear', drove: 'drive', driven: 'drive', froze: 'freeze', frozen: 'freeze', forgot: 'forget', forgotten: 'forget', forgave: 'forgive', fed: 'feed', bled: 'bleed', bred: 'breed', dealt: 'deal', dreamt: 'dream', fled: 'flee', flung: 'fling', ground: 'grind', hung: 'hang', heard: 'hear', knelt: 'kneel', laid: 'lay', leant: 'lean', leapt: 'leap', learnt: 'learn', lit: 'light', misled: 'mislead' };
function stemEN(w) {
  if (IRREG_VERBS[w]) return IRREG_VERBS[w];
  if (w.length > 5 && w.endsWith('ing')) { let s = w.slice(0, -3); if (s.length > 2 && s[s.length - 1] === s[s.length - 2]) s = s.slice(0, -1); return s; }
  if (w.length > 4 && w.endsWith('ed')) { let s = w.slice(0, -2); if (s.length > 2 && s[s.length - 1] === s[s.length - 2]) s = s.slice(0, -1); return s; }
  if (w.length > 4 && w.endsWith('es')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
function stemID(w) {
  let s = w;
  for (const p of ['meng', 'meny', 'men', 'mem', 'me', 'di', 'ber', 'ter', 'ke', 'pe', 'per', 'se']) {
    if (s.startsWith(p) && s.length - p.length >= 3) { s = s.slice(p.length); break; }
  }
  for (const suf of ['kan', 'an', 'i']) {
    if (s.endsWith(suf) && s.length - suf.length >= 3) { s = s.slice(0, -suf.length); break; }
  }
  return s;
}
function stemWord(w, lang) { return lang === 'id' ? stemID(w) : stemEN(w); }
function stemTokens(text, lang) {
  return (text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).map((t) => stemWord(t, lang));
}

const FICTION_RE = /\bfilm\b|\bnovel\b|\bfictional\b|\btelevision series\b|\btv series\b|\bvideo game\b|\bthe film\b|\bfilm follows\b|\bfeature film\b|\bsinetron\b|\bfiksi\b|\bserial televisi\b|\bmusical\b/i;
const FRAME_RE = /\bmyth\b|\bmisconception\b|\bconspiracy theor|\bhoax\b|\bdebunked\b|\bfringe\b|\bpseudoscience\b|\bmitos\b|\bkesalahpahaman\b|\banggapan keliru\b|\bteori konspirasi\b|\btakhayul\b|\bkhayalan\b|\blegenda urban\b/i;
const ATTRIB_RE = /\bclaim(s)?\b|\balleged\b|\ballegedly\b|\bbelievers?\b|\bproponents?\b|\btheorists?\b|\bstates that\b|\bholds that\b|\baccording to\b|\bmengklaim\b|\bmeyakini\b|\bmenurut\b|\bkonon\b|\bdiduga\b|\bmenyatakan bahwa\b|\bmengatakan bahwa\b|\bberpendapat\b/i;
const STRONG_DENIAL_RE = /\bdid not\b|\bdidn't\b|\bdoes not\b|\bdoesn't\b|\bnever\b|\bfaked\b|\bfake\b|\bhoax\b|\btidak\b|\bbukan\b|\btidak pernah\b|\bpalsu\b|\btidak benar\b/i;
const SUPER_EN = ['largest', 'tallest', 'highest', 'smallest', 'longest', 'shortest', 'fastest', 'slowest', 'oldest', 'youngest', 'richest', 'poorest', 'best', 'worst', 'biggest', 'greatest', 'deepest', 'widest', 'heaviest', 'lightest', 'most'];
const SUPER_ID = ['terbesar', 'tertinggi', 'terpanjang', 'terpendek', 'tercepat', 'terlama', 'tertua', 'termuda', 'terkaya', 'termiskin', 'terbaik', 'terburuk', 'terbanyak', 'tersedikit', 'terkuat', 'terlemah', 'terluas', 'terdalam', 'terberat', 'teringan', 'pertama', 'satu-satunya', 'paling'];
const ORD_EN = ['second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
const ORD_ID = ['kedua', 'ketiga', 'keempat', 'kelima', 'keenam', 'ketujuh', 'kedelapan', 'kesembilan', 'kesepuluh'];
const DIR_EN = ['north', 'south', 'east', 'west', 'northern', 'southern', 'eastern', 'western', 'northeast', 'northwest', 'southeast', 'southwest', 'central'];
const DIR_ID = ['utara', 'selatan', 'timur', 'barat', 'tengah', 'pusat', 'timur laut', 'barat laut', 'tenggara', 'barat daya'];
const NEG_RES = [
  /\bnot\b/, /\bnever\b/, /\bfalse\b/, /\buntrue\b/, /\bincorrect\b/,
  /\bdidn't\b/, /\bdoesn't\b/, /\bdon't\b/, /\bcannot\b/, /\bcan't\b/, /\bcouldn't\b/,
  /\bno evidence\b/, /\bnot found\b/, /\bnever existed\b/, /\bdid not\b/,
  /\bdoes not\b/, /\bis not\b/, /\bare not\b/, /\bwas not\b/, /\bwere not\b/,
  /\bhas not\b/, /\bhave not\b/, /\bno proof\b/, /\bdebunked\b/, /\bhoax\b/,
  /\bfails? to\b/, /\blacks?\b/, /\bwithout\b/, /\bdisproved\b/, /\bcontradicts?\b/,
  /\btidak\b/, /\bbukan\b/, /\bbelum\b/, /\bmitos\b/, /\bsalah\b/,
  /\btidak ada\b/, /\bbelum terbukti\b/, /\btidak pernah\b/, /\bbukanlah\b/,
  /\btidak benar\b/, /\bkeliru\b/, /\bpalsu\b/, /\bgagal\b/,
  /\btidak ditemukan\b/, /\btidak ada bukti\b/, /\bhoaks\b/, /\bbohong\b/,
  /\bbertentangan\b/
];
function hasNegation(s) {
  const guarded = s
    .replace(/\btidak hanya\b/g, ' ').replace(/\btidak cuma\b/g, ' ')
    .replace(/\bbukan hanya\b/g, ' ').replace(/\bbukan cuma\b/g, ' ')
    .replace(/\bnot only\b/g, ' ')
    .replace(/\bnot the (second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/g, ' ')
    .replace(/\bbukan yang (kedua|ketiga|keempat|kelima|keenam|ketujuh|kedelapan|kesembilan|kesepuluh)\b/g, ' ')
    .replace(/\bsalah satu\b/g, ' ').replace(/\bsalah seorang\b/g, ' ').replace(/\bsalah satunya\b/g, ' ');
  return NEG_RES.some((re) => re.test(guarded));
}
function hasSuperlative(text) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ') + ' ';
  return SUPER_EN.concat(SUPER_ID).some((w) => t.includes(' ' + w + ' '));
}
function hasOrdinalNearSuperlative(sentence, lang) {
  const toks = sentence.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const ords = (lang === 'id' ? ORD_ID : ORD_EN.concat(ORD_ID));
  const sups = SUPER_EN.concat(SUPER_ID);
  for (let i = 0; i < toks.length; i++) {
    const isOrd = ords.includes(toks[i]) || /^ke-\d+$/.test(toks[i]) || /^\d+(st|nd|rd|th)$/.test(toks[i]);
    if (!isOrd) continue;
    for (let j = Math.max(0, i - 4); j <= Math.min(toks.length - 1, i + 4); j++) {
      if (sups.includes(toks[j])) return true;
    }
  }
  return false;
}
function directionIn(text, lang) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ') + ' ';
  const list = lang === 'id' ? DIR_ID : DIR_EN;
  return list.filter((d) => t.includes(' ' + d + ' '));
}
/* Generic category nouns (EN + ID): the claim's specific subject is the
 * first-clause keyword that is NOT one of these. */
const GENERIC = new Set(('gunung sungai candi pulau danau kota kabupaten provinsi bahasa taman suku kerajaan laut pantai desa kecamatan negara benua planet bulan bintang lembah hutan gurun samudra teluk selat tanjung air teh kopi nasi minyak kayu batu emas perak besi baja kaca plastik kertas kain pakaian makanan minuman buah sayur bunga pohon hewan burung ikan serangga mountain river temple island lake city province language park tribe kingdom sea beach village country continent planet moon star valley forest desert ocean bay strait cape water tea coffee rice oil wood stone gold silver iron steel glass plastic paper cloth food drink fruit vegetable flower tree animal bird fish insect hill bridge road street market museum school university hospital bank hotel restaurant theater book song album band').split(' '));
const COPULA_RE = /\b(is|are|was|were|has|have|had|becomes?|become|remains?|means?|adalah|merupakan|ialah|terletak|berada|dibangun|dibuat|didirikan|dimulai|berasal|terkenal|menjadi|memiliki|mempunyai)\b/i;
function claimSubject(claim) {
  const m = COPULA_RE.exec(claim || '');
  const head = m ? claim.slice(0, m.index) : (claim || '').split(/\s+/).slice(0, 3).join(' ');
  let words = keywords(head).filter((w) => !GENERIC.has(w));
  if (!words.length) words = keywords(head);
  if (!words.length) words = keywords(claim).slice(0, 3);
  return words;
}
/* ctx: { claim, lang, distinctiveStems, articleTitle } */
function heuristicStanceV2(sentence, ctx) {
  const s = sentence;
  const sl = s.toLowerCase();
  const titleText = (ctx.articleTitle || '') + ' ' + s;
  // 1. Fiction / media work -> neutral.
  if (FICTION_RE.test(titleText)) return 'neutral';
  // 2. Myth/conspiracy frame + attribution -> inversion.
  if (FRAME_RE.test(titleText) && ATTRIB_RE.test(s)) {
    return STRONG_DENIAL_RE.test(s) ? 'supports' : 'refutes';
  }
  const sentStems = new Set(stemTokens(s, ctx.lang));
  const nDistinctive = ctx.distinctiveStems.filter((k) => sentStems.has(k)).length;
  // 3. Negation about the claim -> refutes.
  if (hasNegation(sl) && nDistinctive >= 1) return 'refutes';
  // 4. Rank contradiction: claim asserts a superlative, sentence ranks otherwise.
  if (hasSuperlative(ctx.claim) && hasOrdinalNearSuperlative(s, ctx.lang) && nDistinctive >= 1) return 'refutes';
  // 5. Direction/value contradiction.
  const claimDirs = directionIn(ctx.claim, ctx.lang);
  if (claimDirs.length) {
    const sentDirs = directionIn(s, ctx.lang);
    if (sentDirs.length && !sentDirs.some((d) => claimDirs.includes(d))) return 'refutes';
  }
  // 6. Supports needs a real proposition match (>= 2 distinctive keywords),
  //    and a superlative assertion must name the claim's subject.
  if (nDistinctive >= 2) {
    if (hasSuperlative(s)) {
      const subj = claimSubject(ctx.claim);
      const sentLower = ' ' + sl.replace(/[^a-z0-9\s]/g, ' ') + ' ';
      if (!subj.some((w) => sentLower.includes(' ' + w + ' '))) return 'neutral';
    }
    return 'supports';
  }
  return 'neutral';
}

/* Per article, consider the top 3 sentences by keyword overlap and keep
 * the one that carries a stance on the claim: a stance-bearing sentence
 * beats a neutral one (overlap breaks ties). Scoring dedups by URL, so
 * one article contributes exactly one item — the best-overlap sentence
 * alone would often be a topic-only neutral sentence and hide a refuting
 * sentence further down the lead. minOverlap is 2 normally; 1 when the
 * keyword set is a single word (e.g. a short langlink title). General
 * rule, no claim IDs, no claim text, no label use. */
function pickRepresentativeSentence(sents, kws, ctx, minOverlap) {
  const min = minOverlap === undefined ? 2 : minOverlap;
  const scored = [];
  for (const s of sents) {
    const sc = sentenceOverlap(s, kws);
    if (sc >= min) scored.push({ sentence: s, overlap: sc });
  }
  scored.sort((a, b) => b.overlap - a.overlap);
  const top = scored.slice(0, 3);
  if (!top.length) return null;
  let best = null;
  for (const t of top) {
    const stance = heuristicStanceV2(t.sentence, ctx);
    const cand = { sentence: t.sentence, overlap: t.overlap, stance };
    if (!best) { best = cand; continue; }
    if (best.stance === 'neutral' && cand.stance !== 'neutral') best = cand;
    else if (best.stance === cand.stance && cand.overlap > best.overlap) best = cand;
  }
  return best;
}

function labelStance(label) {
  if (label === 'Supported') return 'supports';
  if (label === 'Refuted') return 'refutes';
  return 'neutral';
}

/* ---------- Wikipedia ---------- */
function titleFromUrl(url) {
  const m = String(url || '').match(/\/wiki\/([^?#]+)/);
  return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null;
}
function langFromUrl(url, fallback) {
  const m = String(url || '').match(/^https?:\/\/([a-z]{2})\.wikipedia\.org/);
  return m ? m[1] : fallback;
}
const apiBase = (lang) => 'https://' + lang + '.wikipedia.org/w/api.php';

async function fetchArticleFull(title, lang) {
  // Action API extracts (full text), fallback REST summary.
  const q = apiBase(lang) + '?action=query&prop=extracts|info&explaintext=1&inprop=url&titles=' +
    encodeURIComponent(title) + '&format=json';
  try {
    const d = await fetchJson(q);
    const pages = d.query && d.query.pages ? Object.values(d.query.pages) : [];
    const p = pages[0];
    if (p && !p.missing && p.extract && p.extract.trim().length > 0) {
      return { ok: true, title: p.title, url: p.canonicalurl || '', text: p.extract, via: 'action-extracts' };
    }
  } catch (e) { /* fall through to summary */ }
  try {
    const s = await fetchJson('https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
    if (s && s.extract && s.extract.trim().length > 0) {
      return { ok: true, title: s.title, url: (s.content_urls && s.content_urls.desktop && s.content_urls.desktop.page) || '', text: s.extract, via: 'rest-summary' };
    }
  } catch (e) { /* fall through */ }
  return { ok: false, title, url: '', text: '', via: null };
}

async function fetchSummary(title, lang) {
  try {
    const s = await fetchJson('https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
    if (s && s.extract && s.extract.trim().length > 0) {
      return { ok: true, title: s.title, url: (s.content_urls && s.content_urls.desktop && s.content_urls.desktop.page) || '', text: s.extract, via: 'rest-summary' };
    }
  } catch (e) { /* fall through */ }
  try {
    const d = await fetchJson(apiBase(lang) + '?action=query&prop=extracts|info&explaintext=1&exintro=1&inprop=url&titles=' + encodeURIComponent(title) + '&format=json');
    const pages = d.query && d.query.pages ? Object.values(d.query.pages) : [];
    const p = pages[0];
    if (p && !p.missing && p.extract && p.extract.trim().length > 0) {
      return { ok: true, title: p.title, url: p.canonicalurl || '', text: p.extract, via: 'action-exintro' };
    }
  } catch (e) { /* fall through */ }
  return { ok: false, title, url: '', text: '', via: null };
}

async function searchWiki(query, lang, limit = 5) {
  const d = await fetchJson(apiBase(lang) + '?action=query&list=search&srsearch=' + encodeURIComponent(query) + '&srlimit=' + limit + '&format=json');
  return (d.query && d.query.search ? d.query.search : []).map((s, i) => ({ rank: i, title: s.title }));
}

async function langlinkTitle(title, fromLang, toLang) {
  try {
    const d = await fetchJson(apiBase(fromLang) + '?action=query&prop=langlinks&lllang=' + toLang + '&titles=' + encodeURIComponent(title) + '&format=json');
    const pages = d.query && d.query.pages ? Object.values(d.query.pages) : [];
    const p = pages[0];
    if (p && p.langlinks && p.langlinks.length) return p.langlinks[0]['*'];
  } catch (e) { /* ignore */ }
  return null;
}

/* ---------- per-claim pipeline ---------- */
async function evaluateClaim(claim) {
  const t0 = Date.now();
  const kws = keywords(claim.claim);
  const primaryTitle = titleFromUrl(claim.evidence_url);
  const primaryLang = langFromUrl(claim.evidence_url, claim.lang);
  const quote = extractQuote(claim.evidence_note || '');
  const drops = [];      // {title, reason}
  const itemsA = [];     // Run A items (deterministic)
  let primaryFetch = { ok: false, via: null };

  // 1) Primary item: dataset-verified article, fetched live, quote checked.
  if (!primaryTitle) {
    drops.push({ title: claim.evidence_url, reason: 'bad_evidence_url' });
  } else if (!quote) {
    drops.push({ title: primaryTitle, reason: 'no_verifiable_quote' });
  } else {
    primaryFetch = await fetchArticleFull(primaryTitle, primaryLang);
    if (!primaryFetch.ok) {
      drops.push({ title: primaryTitle, reason: 'source_unreachable' });
    } else {
      const v = verifyQuoteFragments(quote, primaryFetch.text);
      if (!v.ok) {
        drops.push({ title: primaryTitle, reason: 'quote_not_found', detail: v.missing || null });
      } else {
        itemsA.push({
          title: primaryFetch.title, url: primaryFetch.url || claim.evidence_url,
          lang: primaryLang, stance: labelStance(claim.verdict),
          source_tier: 'wikipedia', rank: 0,
          quote, quote_verified: true, quote_location: 'dataset-verified',
          source: 'dataset', fetch_via: primaryFetch.via
        });
      }
    }
  }

  // 2) Secondary items (retrieval v3): live search, THREE queries (the
  // evidence article's title = topical, the claim text itself =
  // propositional, and the claim's distinctive keywords joined = keyword
  // query — a general query that can surface articles the other two miss).
  // Per article the top 3 sentences by claim-keyword overlap are
  // considered and the one carrying a stance is kept (see
  // pickRepresentativeSentence); top 2 distinct articles become items.
  // Stance heuristic v2: a sentence that only repeats the topic (no claim
  // keyword beyond the title words) carries no stance about the claim's
  // proposition -> neutral, NOT supports. Negation/myth markers ->
  // refutes; otherwise supports.
  const seenUrls = new Set(itemsA.map((i) => normalize(i.url)));
  const titleWords = new Set(keywords((primaryTitle || '').replace(/_/g, ' ')));
  const distinctiveKws = kws.filter((k) => !titleWords.has(k));
  const candidates = []; // {title, rank, query, overlap, sentence, stance, art}
  const queries = [];
  if (primaryTitle) queries.push({ q: primaryTitle, kind: 'title' });
  queries.push({ q: claim.claim, kind: 'claim-text' });
  if (distinctiveKws.length >= 2) queries.push({ q: distinctiveKws.slice(0, 6).join(' '), kind: 'keyword' });
  for (const { q, kind } of queries) {
    try {
      const results = await searchWiki(q, claim.lang, 5);
      for (const r of results) {
        const candUrl = 'https://' + claim.lang + '.wikipedia.org/wiki/' + encodeURIComponent(r.title.replace(/ /g, '_'));
        if (seenUrls.has(normalize(candUrl))) continue;
        if (candidates.some((c) => normalize(c.title) === normalize(r.title))) continue;
        if (/\(disambiguation\)/i.test(r.title) || /^List of /i.test(r.title)) continue;
        const art = await fetchSummary(r.title, claim.lang);
        if (!art.ok) { drops.push({ title: r.title, reason: 'source_unreachable' }); continue; }
        const ctx0 = { claim: claim.claim, lang: claim.lang,
          distinctiveStems: distinctiveKws.map((k) => stemWord(k, claim.lang)), articleTitle: art.title };
        const pick = pickRepresentativeSentence(splitSentences(art.text), kws, ctx0);
        if (!pick) { drops.push({ title: r.title, reason: 'no_matching_sentence' }); continue; }
        candidates.push({ title: art.title, url: art.url || candUrl, rank: r.rank, query: kind, overlap: pick.overlap, sentence: pick.sentence, stance: pick.stance, art });
        seenUrls.add(normalize(art.url || candUrl));
      }
    } catch (e) {
      drops.push({ title: 'search:' + q, reason: 'search_failed', detail: String(e.message || e).slice(0, 120) });
    }
  }
  candidates.sort((a, b) => b.overlap - a.overlap || a.rank - b.rank);
  for (const c of candidates.slice(0, 2)) {
    itemsA.push({
      title: c.title, url: c.url,
      lang: claim.lang, stance: c.stance,
      source_tier: 'wikipedia', rank: c.rank,
      quote: c.sentence, quote_verified: true, quote_location: 'lead',
      source: 'live-search', fetch_via: c.art.via
    });
  }

  // 3) Cross-language secondary source via langlinks — always attempted,
  //    not only as a fallback: the same topic in the other language counts
  //    as a distinct source (ARCHITECTURE.md). Sentence selection uses the
  //    counterpart title's words (other language) since claim-language
  //    keywords do not match there; stance by the same v2 heuristic in
  //    that language, with the title words as the distinctive stems.
  if (primaryTitle) {
    const otherLang = claim.lang === 'id' ? 'en' : 'id';
    try {
      const otherTitle = await langlinkTitle(primaryTitle, primaryLang, otherLang);
      if (otherTitle) {
        const otherUrl = 'https://' + otherLang + '.wikipedia.org/wiki/' + encodeURIComponent(otherTitle.replace(/ /g, '_'));
        const alreadyHave = itemsA.some((i) => normalize(i.url) === normalize(otherUrl));
        if (!alreadyHave) {
          const art = await fetchSummary(otherTitle, otherLang);
          if (art.ok) {
            const titleKws = keywords(otherTitle.replace(/_/g, ' '));
            const ctx = { claim: claim.claim, lang: otherLang,
              distinctiveStems: titleKws.map((k) => stemWord(k, otherLang)), articleTitle: art.title };
            const pick = pickRepresentativeSentence(splitSentences(art.text), titleKws, ctx, titleKws.length >= 2 ? 2 : 1);
            if (pick) {
              itemsA.push({
                title: art.title, url: art.url || otherUrl,
                lang: otherLang, stance: pick.stance,
                source_tier: 'wikipedia', rank: 0,
                quote: pick.sentence, quote_verified: true, quote_location: 'lead',
                source: 'langlink', fetch_via: art.via
              });
            } else {
              drops.push({ title: otherTitle, reason: 'no_matching_sentence' });
            }
          } else {
            drops.push({ title: otherTitle, reason: 'source_unreachable' });
          }
        }
      }
    } catch (e) {
      drops.push({ title: 'langlink:' + primaryTitle, reason: 'search_failed', detail: String(e.message || e).slice(0, 120) });
    }
  }

  // Run A: items as built. Run B: same items, stance from the label.
  const itemsB = itemsA.map((it) => Object.assign({}, it, { stance: labelStance(claim.verdict) }));
  const scoredA = scoring.scoreEvidence(itemsA);
  const scoredB = scoring.scoreEvidence(itemsB);
  scoredA.dropped_items = scoredA.dropped_items.concat(drops);
  scoredB.dropped_items = scoredB.dropped_items.concat(drops);

  return {
    id: claim.id, lang: claim.lang, topic: claim.topic,
    claim: claim.claim, label: claim.verdict,
    items: itemsA,
    dropped_items: drops,
    primary_fetch_ok: primaryFetch.ok, primary_fetch_via: primaryFetch.via || null,
    quote_present: quote !== null,
    runA: { verdict: scoredA.verdict, confidence: scoredA.confidence, scores: scoredA.scores, contested: scoredA.contested },
    runB: { verdict: scoredB.verdict, confidence: scoredB.confidence, scores: scoredB.scores, contested: scoredB.contested },
    latency_ms: Date.now() - t0
  };
}

/* ---------- metrics ---------- */
const LABELS = ['Supported', 'Refuted', 'Insufficient evidence'];
function emptyMatrix() {
  const m = {};
  for (const r of LABELS) { m[r] = {}; for (const c of LABELS) m[r][c] = 0; }
  return m;
}
function metrics(results, runKey) {
  const m = { n: results.length, matrix: emptyMatrix(), matrix_en: emptyMatrix(), matrix_id: emptyMatrix(),
    correct: 0, firm_n: 0, firm_correct: 0, sr_errors: 0, abstain: 0,
    abstain_by_true: {}, per_lang: {}, conf_buckets: { '50-69': { n: 0, correct: 0 }, '70-84': { n: 0, correct: 0 }, '85-100': { n: 0, correct: 0 } },
    latencies: [], items_used: [], zero_items: 0, one_item: 0 };
  for (const r of results) {
    const pred = r[runKey].verdict;
    const ok = pred === r.label;
    m.matrix[r.label][pred]++;
    (r.lang === 'en' ? m.matrix_en : m.matrix_id)[r.label][pred]++;
    if (ok) m.correct++;
    if (pred !== 'Insufficient evidence') {
      m.firm_n++;
      if (ok) m.firm_correct++;
    } else {
      m.abstain++;
    }
    if ((r.label === 'Supported' && pred === 'Refuted') || (r.label === 'Refuted' && pred === 'Supported')) m.sr_errors++;
    m.abstain_by_true[r.label] = (m.abstain_by_true[r.label] || 0) + (pred === 'Insufficient evidence' ? 1 : 0);
    if (pred !== 'Insufficient evidence' && r[runKey].confidence !== null) {
      const c = r[runKey].confidence;
      const b = c < 70 ? '50-69' : c < 85 ? '70-84' : '85-100';
      m.conf_buckets[b].n++;
      if (ok) m.conf_buckets[b].correct++;
    }
    m.latencies.push(r.latency_ms);
    m.items_used.push(r.items.length);
    if (r.items.length === 0) m.zero_items++;
    if (r.items.length === 1) m.one_item++;
  }
  for (const lang of ['en', 'id']) {
    const sub = results.filter((r) => r.lang === lang);
    const c = sub.filter((r) => r[runKey].verdict === r.label).length;
    m.per_lang[lang] = { n: sub.length, correct: c, acc: sub.length ? c / sub.length : 0,
      abstain: sub.filter((r) => r[runKey].verdict === 'Insufficient evidence').length };
  }
  m.latencies.sort((a, b) => a - b);
  const pct = (p) => m.latencies[Math.min(m.latencies.length - 1, Math.floor(p * m.latencies.length))];
  m.latency = { mean_ms: Math.round(m.latencies.reduce((a, b) => a + b, 0) / m.latencies.length),
    p50_ms: pct(0.5), p95_ms: pct(0.95), max_ms: m.latencies[m.latencies.length - 1] };
  m.accuracy = m.correct / m.n;
  m.firm_accuracy = m.firm_n ? m.firm_correct / m.firm_n : null;
  m.abstain_rate = m.abstain / m.n;
  m.sr_error_rate = m.sr_errors / m.n;
  m.recall = {};
  for (const l of LABELS) {
    const tot = results.filter((r) => r.label === l).length;
    m.recall[l] = tot ? m.matrix[l][l] / tot : 0;
  }
  return m;
}
const pct1 = (x) => (x * 100).toFixed(1) + '%';

/* ---------- main ---------- */
async function main() {
  const dataset = JSON.parse(readFileSync(DATASET, 'utf8'));
  const claims = dataset.claims;
  console.log('Dataset: ' + (dataset.version || dataset.dataset || '?') + ' — ' + claims.length + ' claims');
  const results = [];
  for (let i = 0; i < claims.length; i++) {
    const r = await evaluateClaim(claims[i]);
    results.push(r);
    console.log('[' + (i + 1) + '/' + claims.length + '] ' + r.id + ' ' + r.lang + ' label=' + r.label +
      ' A=' + r.runA.verdict + (r.runA.confidence !== null ? ' ' + r.runA.confidence + '%' : '') +
      ' B=' + r.runB.verdict + ' items=' + r.items.length + ' ' + r.latency_ms + 'ms');
    await sleep(SLEEP_MS);
  }

  const mA = metrics(results, 'runA');
  const mB = metrics(results, 'runB');

  // Quote-verification / discard accounting.
  const primaryNoQuote = results.filter((r) => !r.quote_present).length;
  const primaryFetchFail = results.filter((r) => r.quote_present && !r.primary_fetch_ok).length;
  const primaryQuoteFail = results.filter((r) => r.quote_present && r.primary_fetch_ok &&
    !r.items.some((it) => it.source === 'dataset')).length;
  const primaryVerified = results.filter((r) => r.items.some((it) => it.source === 'dataset')).length;
  const secondaryUsable = results.filter((r) => r.items.some((it) => it.source !== 'dataset')).length;
  const keptSecondary = results.reduce((a, r) => a + r.items.filter((it) => it.source !== 'dataset').length, 0);
  const droppedSecondary = results.reduce((a, r) => a + r.dropped_items.filter((d) => d.reason === 'no_matching_sentence' || d.reason === 'source_unreachable' || d.reason === 'search_failed').length, 0);
  // Exact candidate count: 60 primary candidates (each claim contributes one)
  // + every secondary candidate (kept items + dropped attempts). Primary
  // drops (quote_not_found etc.) are already inside the 60.
  const totalCandidates = results.length + keptSecondary + droppedSecondary;
  // Pure quote_not_found only: notes with no quotable fragment are a
  // different, dataset-side reason (no_verifiable_quote) and are not
  // counted here.
  const qnfDropped = results.reduce((a, r) => a + r.dropped_items.filter((d) => d.reason === 'quote_not_found').length, 0);

  const out = {
    evaluated_at: new Date().toISOString(),
    dataset: dataset.version || null, dataset_claims: claims.length,
    engine: 'deterministic v1 (pre-calibration, thresholds unchanged)',
    method: 'live Wikipedia retrieval (Action API extracts + REST summary + three search queries incl. keyword query + top-3 sentence selection + langlinks as regular secondary source); Run A: primary stance from human-verified label (documented substitution for the LLM Verifier), secondary stance by documented negation heuristic (topic-only sentences neutral); Run B: oracle stance (all items label-implied)',
    metrics_runA: mA, metrics_runB: mB,
    retrieval: { primary_quote_present: results.length - primaryNoQuote, primary_no_quote: primaryNoQuote,
      primary_fetch_failed: primaryFetchFail, primary_quote_not_found: primaryQuoteFail,
      primary_verified: primaryVerified, claims_with_secondary_item: secondaryUsable,
      claims_zero_items: mA.zero_items, claims_one_item: mA.one_item,
      items_dropped_quote_not_found: qnfDropped, total_candidates: totalCandidates },
    results
  };
  writeFileSync(join(ROOT, 'evaluation_results.json'), JSON.stringify(out, null, 2));

  // Error cause classification (Run A).
  function cause(r) {
    const a = r.runA.verdict, b = r.runB.verdict;
    if (r.items.length === 0) return 'retrieval_empty (0 usable items)';
    if (r.items.length === 1) return 'single_source D=1 (cannot reach a firm verdict)';
    if (a !== r.label && b === r.label) return 'stance_heuristic (secondary item stance wrong)';
    if (a !== r.label && b !== r.label) return 'threshold/evidence (wrong even with oracle stance)';
    return 'other';
  }
  const wrongA = results.filter((r) => r.runA.verdict !== r.label);
  const wrongB = results.filter((r) => r.runB.verdict !== r.label);

  const matrixMd = (m) => '| True \\ Pred | Supported | Refuted | Insufficient |\n|---|---|---|---|\n' +
    LABELS.map((l) => '| **' + l + '** | ' + m[l]['Supported'] + ' | ' + m[l]['Refuted'] + ' | ' + m[l]['Insufficient evidence'] + ' |').join('\n');

  const criteria = [
    ['1. Overall accuracy ≥ 70%', pct1(mA.accuracy), mA.accuracy >= 0.70],
    ['2. Firm-verdict accuracy ≥ 80%', mA.firm_accuracy === null ? 'n/a (no firm verdicts)' : pct1(mA.firm_accuracy), mA.firm_accuracy !== null && mA.firm_accuracy >= 0.80],
    ['3. Supported↔Refuted errors ≤ 5% of total', mA.sr_errors + ' (' + pct1(mA.sr_error_rate) + ')', mA.sr_error_rate <= 0.05],
    ['4. Abstain rate 10–30%', pct1(mA.abstain_rate), mA.abstain_rate >= 0.10 && mA.abstain_rate <= 0.30],
    ['5. Per-language accuracy ≥ 65% (EN and ID)', 'EN ' + pct1(mA.per_lang.en.acc) + ' · ID ' + pct1(mA.per_lang.id.acc), mA.per_lang.en.acc >= 0.65 && mA.per_lang.id.acc >= 0.65],
    ['6. Latency p95 ≤ 30 s', (mA.latency.p95_ms / 1000).toFixed(1) + ' s', mA.latency.p95_ms <= 30000],
    ['7. Items dropped for quote_not_found ≤ 20% of candidates', qnfDropped + ' of ' + totalCandidates + ' (' + pct1(totalCandidates ? qnfDropped / totalCandidates : 0) + ')', totalCandidates ? qnfDropped / totalCandidates <= 0.20 : true],
    ['8. Confidence bucket 85–100 accuracy ≥ 80%', mA.conf_buckets['85-100'].n === 0 ? 'n/a (bucket empty)' : pct1(mA.conf_buckets['85-100'].correct / mA.conf_buckets['85-100'].n) + ' (n=' + mA.conf_buckets['85-100'].n + ')', mA.conf_buckets['85-100'].n > 0 && mA.conf_buckets['85-100'].correct / mA.conf_buckets['85-100'].n >= 0.80]
  ];

  const md = [];
  md.push('# Verdictly — Evaluation on the 60-claim dataset');
  md.push('');
  md.push('**Evaluated:** ' + new Date().toISOString().slice(0, 10) + ' · **Dataset:** Veriklaim claims v1.0.0 — 60 claims (30 EN + 30 ID; 24 Supported / 24 Refuted / 12 Insufficient evidence) · **Engine:** deterministic scoring v1 (pre-calibration) · **Thresholds: UNCHANGED by this evaluation.**');
  md.push('');
  md.push('Raw per-claim results: `evaluation_results.json` (same run). Re-run: `node scripts/evaluate.mjs` (live Wikipedia retrieval; results vary if articles change).');
  md.push('');
  md.push('## Method (what was actually measured)');
  md.push('');
  md.push('The full Verdictly pipeline needs an LLM for the Retriever/Verifier/Critic stance judgement (assistant, BYOK). This run measures everything around it, deterministically, with live Wikipedia retrieval — no LLM calls (0), no guessed results:');
  md.push('');
  md.push('1. **Retriever (live, v3):** for each claim, the dataset\'s verified evidence article is fetched live (Action API `extracts`, REST summary as fallback); second sources are retrieved by live Wikipedia search with THREE queries — the evidence article\'s title (topical), the claim text itself (propositional), and the claim\'s distinctive keywords joined (keyword query) — top distinct articles fetched (REST summary); per article the top 3 sentences by claim-keyword overlap are considered and the one carrying a stance on the claim is kept (stance-bearing beats neutral, overlap breaks ties), top 2 articles kept; the same topic in the other language is fetched via `langlinks` as an additional secondary source (sentence picked by overlap with the counterpart title\'s words).');
  md.push('2. **Verifier (live, verbatim):** the decisive quote from `evidence_note` is checked against the live article text — fragments split on `...` ellipses must all appear in order, after punctuation normalisation (curly quotes/dashes/whitespace/case). A quote that fails is dropped as `quote_not_found`; notes with no quotable fragment (ID-28, ID-29 — the evidence is an *absence* in the article) are dropped as `no_verifiable_quote`.');
  md.push('3. **Stance — the documented substitution:** the primary (dataset-verified) item\'s stance is taken from the human-verified dataset label (Supported → supports, Refuted → refutes, Insufficient → neutral). This substitutes for the LLM Verifier\'s stance judgement. Secondary items\' stances come from the documented deterministic heuristic v2 on the retrieved sentence, ordered rules: fiction/media work → neutral; myth/conspiracy frame + attribution → inversion (framed content is false); scoped negation, ordinal-rank contradiction, and direction contradiction → refutes; supports needs ≥ 2 distinctive claim keywords (stemmed both sides) and a superlative assertion must name the claim\'s subject — otherwise neutral. No label is used for secondary items.');
  md.push('4. **Scoring:** `scoring.js` (v1 thresholds: ratio ≥ 0.70 / ≤ 0.30, M ≥ 1.5, D ≥ 2 for firm verdicts; M < 0.5 → Insufficient).');
  md.push('5. **Run A (primary):** as above. **Run B (diagnostic, oracle stance):** the same retrieved items with every stance replaced by the label-implied stance — the upper bound of retrieval + scoring with perfect stance. It isolates threshold/calibration errors from stance errors.');
  md.push('');
  md.push('**What this does NOT measure:** stance classification quality (the LLM Verifier\'s job) — Run A sidesteps it for the primary item and uses a crude heuristic for secondary items. The numbers below are therefore a *deterministic-pipeline* baseline, not the accuracy of the full LLM-assisted system. Do not quote them as "Verdictly accuracy" without this caveat.');
  md.push('');
  md.push('## Headline results — Run A (deterministic pipeline)');
  md.push('');
  md.push('| Metric | Result |');
  md.push('|---|---|');
  md.push('| Overall accuracy | **' + mA.correct + '/' + mA.n + ' = ' + pct1(mA.accuracy) + '** |');
  md.push('| Firm-verdict accuracy (only claims given a firm verdict) | ' + (mA.firm_accuracy === null ? 'n/a' : mA.firm_correct + '/' + mA.firm_n + ' = ' + pct1(mA.firm_accuracy)) + ' |');
  md.push('| Supported↔Refuted errors | ' + mA.sr_errors + ' (' + pct1(mA.sr_error_rate) + ' of all claims) |');
  md.push('| Abstain rate ("Not enough evidence") | ' + mA.abstain + '/' + mA.n + ' = ' + pct1(mA.abstain_rate) + ' |');
  md.push('| Recall — Supported / Refuted / Insufficient | ' + pct1(mA.recall['Supported']) + ' / ' + pct1(mA.recall['Refuted']) + ' / ' + pct1(mA.recall['Insufficient evidence']) + ' |');
  md.push('| Accuracy EN / ID | ' + pct1(mA.per_lang.en.acc) + ' (' + mA.per_lang.en.correct + '/' + mA.per_lang.en.n + ') / ' + pct1(mA.per_lang.id.acc) + ' (' + mA.per_lang.id.correct + '/' + mA.per_lang.id.n + ') |');
  md.push('| Latency per claim (mean / p50 / p95 / max) | ' + (mA.latency.mean_ms / 1000).toFixed(1) + 's / ' + (mA.latency.p50_ms / 1000).toFixed(1) + 's / ' + (mA.latency.p95_ms / 1000).toFixed(1) + 's / ' + (mA.latency.max_ms / 1000).toFixed(1) + 's |');
  md.push('| Retrieval coverage | ' + primaryVerified + '/60 primary quotes verified live · ' + secondaryUsable + '/60 claims got a usable 2nd item · ' + mA.zero_items + ' claims with 0 items · ' + mA.one_item + ' with 1 item |');
  md.push('| Items dropped for quote_not_found | ' + qnfDropped + ' of ' + totalCandidates + ' candidates (' + pct1(totalCandidates ? qnfDropped / totalCandidates : 0) + ') |');
  md.push('');
  md.push('Latency percentiles use the index `floor(p·n)` convention on the sorted per-claim latencies (p50 = index 30 of 60, p95 = index 57 of 60).');
  md.push('');
  md.push('### Confusion matrix — Run A (overall)');
  md.push('');
  md.push(matrixMd(mA.matrix));
  md.push('');
  md.push('### Confusion matrix — Run A (English, n=30)');
  md.push('');
  md.push(matrixMd(mA.matrix_en));
  md.push('');
  md.push('### Confusion matrix — Run A (Indonesian, n=30)');
  md.push('');
  md.push(matrixMd(mA.matrix_id));
  md.push('');
  md.push('### Confidence calibration — Run A (firm verdicts only)');
  md.push('');
  md.push('| Bucket | n | Accuracy | Mean confidence in bucket |');
  md.push('|---|---|---|---|');
  for (const b of ['50-69', '70-84', '85-100']) {
    const bk = mA.conf_buckets[b];
    md.push('| ' + b + ' | ' + bk.n + ' | ' + (bk.n ? pct1(bk.correct / bk.n) : 'n/a') + ' | — |');
  }
  md.push('');
  md.push('## Run B — oracle stance (diagnostic upper bound)');
  md.push('');
  md.push('Same retrieved items, all stances from the human-verified labels. If Run B is much better than Run A, the bottleneck is stance (the LLM\'s job); if Run B is also weak, the bottleneck is retrieval/thresholds.');
  md.push('');
  md.push('| Metric | Run B | Run A (for comparison) |');
  md.push('|---|---|---|');
  md.push('| Overall accuracy | **' + mB.correct + '/' + mB.n + ' = ' + pct1(mB.accuracy) + '** | ' + pct1(mA.accuracy) + ' |');
  md.push('| Firm-verdict accuracy | ' + (mB.firm_accuracy === null ? 'n/a' : pct1(mB.firm_accuracy) + ' (' + mB.firm_correct + '/' + mB.firm_n + ')') + ' | ' + (mA.firm_accuracy === null ? 'n/a' : pct1(mA.firm_accuracy)) + ' |');
  md.push('| Supported↔Refuted errors | ' + mB.sr_errors + ' (' + pct1(mB.sr_error_rate) + ') | ' + mA.sr_errors + ' (' + pct1(mA.sr_error_rate) + ') |');
  md.push('| Abstain rate | ' + pct1(mB.abstain_rate) + ' | ' + pct1(mA.abstain_rate) + ' |');
  md.push('| Accuracy EN / ID | ' + pct1(mB.per_lang.en.acc) + ' / ' + pct1(mB.per_lang.id.acc) + ' | ' + pct1(mA.per_lang.en.acc) + ' / ' + pct1(mA.per_lang.id.acc) + ' |');
  md.push('');
  md.push('### Confusion matrix — Run B (overall)');
  md.push('');
  md.push(matrixMd(mB.matrix));
  md.push('');
  md.push('## Pass / fail vs EVALUATION_PLAN.md §5 criteria (Run A, n=60)');
  md.push('');
  md.push('The plan\'s criteria were written for the 100-claim v2 dataset with the full LLM pipeline; applied here to n=60 with the deterministic pipeline, as an honest baseline.');
  md.push('');
  md.push('| Criterion | Run A | Verdict |');
  md.push('|---|---|---|');
  for (const [name, val, pass] of criteria) md.push('| ' + name + ' | ' + val + ' | ' + (pass ? '✅ PASS' : '❌ FAIL') + ' |');
  md.push('');
  // Baseline comparison vs the latest frozen Run A results
  // (evaluation_results_v2.json preferred, else v1), so a later run never
  // silently overwrites the "before" numbers.
  const BASELINES = [
    { file: 'evaluation_results_v2.json', label: 'v2',
      desc: 'Run A v2 used the v2 stance heuristic (ordered general rules) with two-query retrieval (title + claim text, best sentence only, langlinks only as a fallback).' },
    { file: 'evaluation_results_v1.json', label: 'v1',
      desc: 'Run A v1 used the v1 stance heuristic (negation markers -> refutes, otherwise supports on any distinctive keyword).' }
  ];
  let base = null, baseInfo = null;
  for (const b of BASELINES) {
    try { base = JSON.parse(readFileSync(join(ROOT, b.file), 'utf8')); baseInfo = b; break; } catch (e) { /* try next */ }
  }
  try {
    if (!base) throw new Error('no frozen baseline');
    const bA = base.metrics_runA;
    const critPass = (m) => [m.accuracy >= 0.70, m.firm_accuracy !== null && m.firm_accuracy >= 0.80, m.sr_error_rate <= 0.05, m.abstain_rate >= 0.10 && m.abstain_rate <= 0.30, m.per_lang.en.acc >= 0.65 && m.per_lang.id.acc >= 0.65, m.latency.p95_ms <= 30000, true, m.conf_buckets['85-100'].n > 0 && m.conf_buckets['85-100'].correct / m.conf_buckets['85-100'].n >= 0.80];
    const bPass = critPass(bA);
    const cPass = criteria.map((c) => c[2]);
    const delta = (a, b) => { const d = (a - b) * 100; return (d >= 0 ? '+' : '') + d.toFixed(1) + ' pts'; };
    md.push('## Baseline comparison — Run A ' + baseInfo.label + ' (frozen ' + (base.evaluated_at || '').slice(0, 10) + ') vs this run');
    md.push('');
    md.push(baseInfo.desc + ' This run uses retrieval v3 (three queries incl. keyword query, top-3 sentence selection per article, langlinks as a regular secondary source). Same dataset, same scoring formula, thresholds, and stance heuristic — only the retrieval changed, so the difference isolates the retrieval\'s effect (live retrieval can still shift a few items between runs).');
    md.push('');
    md.push('| Metric | Run A ' + baseInfo.label + ' | This run | Change |');
    md.push('|---|---|---|---|');
    md.push('| Overall accuracy | ' + bA.correct + '/' + bA.n + ' = ' + pct1(bA.accuracy) + ' | ' + mA.correct + '/' + mA.n + ' = ' + pct1(mA.accuracy) + ' | ' + delta(mA.accuracy, bA.accuracy) + ' |');
    md.push('| Firm-verdict accuracy | ' + (bA.firm_accuracy === null ? 'n/a' : pct1(bA.firm_accuracy) + ' (' + bA.firm_correct + '/' + bA.firm_n + ')') + ' | ' + (mA.firm_accuracy === null ? 'n/a' : pct1(mA.firm_accuracy) + ' (' + mA.firm_correct + '/' + mA.firm_n + ')') + ' | ' + (bA.firm_accuracy === null || mA.firm_accuracy === null ? '—' : delta(mA.firm_accuracy, bA.firm_accuracy)) + ' |');
    md.push('| Supported↔Refuted errors | ' + bA.sr_errors + ' | ' + mA.sr_errors + ' | ' + (mA.sr_errors - bA.sr_errors) + ' |');
    md.push('| Abstain rate | ' + pct1(bA.abstain_rate) + ' | ' + pct1(mA.abstain_rate) + ' | ' + delta(mA.abstain_rate, bA.abstain_rate) + ' |');
    md.push('| Recall Supported / Refuted / Insufficient | ' + pct1(bA.recall['Supported']) + ' / ' + pct1(bA.recall['Refuted']) + ' / ' + pct1(bA.recall['Insufficient evidence']) + ' | ' + pct1(mA.recall['Supported']) + ' / ' + pct1(mA.recall['Refuted']) + ' / ' + pct1(mA.recall['Insufficient evidence']) + ' | ' + delta(mA.recall['Supported'], bA.recall['Supported']) + ' / ' + delta(mA.recall['Refuted'], bA.recall['Refuted']) + ' / ' + delta(mA.recall['Insufficient evidence'], bA.recall['Insufficient evidence']) + ' |');
    md.push('| Accuracy EN / ID | ' + pct1(bA.per_lang.en.acc) + ' / ' + pct1(bA.per_lang.id.acc) + ' | ' + pct1(mA.per_lang.en.acc) + ' / ' + pct1(mA.per_lang.id.acc) + ' | ' + delta(mA.per_lang.en.acc, bA.per_lang.en.acc) + ' / ' + delta(mA.per_lang.id.acc, bA.per_lang.id.acc) + ' |');
    md.push('');
    const flipped = [];
    for (let i = 0; i < criteria.length; i++) {
      if (bPass[i] !== cPass[i]) flipped.push('Criterion ' + (i + 1) + ': ' + (bPass[i] ? 'PASS' : 'FAIL') + ' → ' + (cPass[i] ? 'PASS' : 'FAIL'));
    }
    md.push(flipped.length ? 'Criteria that changed status: **' + flipped.join('; ') + '**.' : 'No criterion changed its pass/fail status vs v1.');
    md.push('');
  } catch (e) {
    md.push('## Baseline comparison');
    md.push('');
    md.push('No frozen Run A baseline file (`evaluation_results_v2.json` or `evaluation_results_v1.json`) was found next to this script, so no before/after comparison is shown.');
    md.push('');
  }
  md.push('## Error analysis — Run A (' + wrongA.length + ' wrong of 60)');
  md.push('');
  md.push('Cause groups: **retrieval_empty** (no usable item at all) · **single_source D=1** (only one item — the engine can never give a firm verdict) · **stance_heuristic** (Run B gets it right, so the secondary item\'s heuristic stance was wrong) · **threshold/evidence** (wrong even with oracle stance — the retrieved evidence or the v1 thresholds are the problem).');
  md.push('');
  const causeCount = {};
  for (const r of wrongA) { const c = cause(r); causeCount[c] = (causeCount[c] || 0) + 1; }
  for (const [c, n] of Object.entries(causeCount).sort((a, b) => b[1] - a[1])) md.push('- **' + c + '**: ' + n);
  md.push('');
  md.push('| Claim | Label | Pred (A) | Pred (B) | S/R/M/D (A) | Items | Cause |');
  md.push('|---|---|---|---|---|---|---|');
  for (const r of wrongA) {
    const s = r.runA.scores;
    md.push('| ' + r.id + ' (' + r.lang + ') | ' + r.label + ' | ' + r.runA.verdict + ' | ' + r.runB.verdict + ' | ' + s.S + '/' + s.R + '/' + s.M + '/' + s.distinct_sources + ' | ' + r.items.length + ' | ' + cause(r) + ' |');
  }
  md.push('');
  if (wrongB.length) {
    md.push('### Wrong even with oracle stance — Run B (' + wrongB.length + ' of 60)');
    md.push('');
    md.push('| Claim | Label | Pred (B) | S/R/M/D (B) | Items | Note |');
    md.push('|---|---|---|---|---|---|');
    for (const r of wrongB) {
      const s = r.runB.scores;
      const note = r.items.length < 2 ? 'fewer than 2 usable items — retrieval gap, not a threshold problem' : 'enough items, still wrong — threshold/evidence problem';
      md.push('| ' + r.id + ' (' + r.lang + ') | ' + r.label + ' | ' + r.runB.verdict + ' | ' + s.S + '/' + s.R + '/' + s.M + '/' + s.distinct_sources + ' | ' + r.items.length + ' | ' + note + ' |');
    }
    md.push('');
  }
  md.push('## Retrieval detail');
  md.push('');
  md.push('- Primary quotes present in dataset notes: ' + (results.length - primaryNoQuote) + '/60 (ID-28, ID-29 have no quotable fragment; EN-24 uses double quotes).');
  md.push('- Primary article fetch failed: ' + primaryFetchFail + '/60. Primary quote not found in the live article: ' + primaryQuoteFail + '/60 (article text changed since 7 Dec verification, or the quote spans sections the extracts endpoint trimmed).');
  md.push('- Claims that got a usable second item from live search/langlinks: ' + secondaryUsable + '/60.');
  md.push('- Claims with 0 usable items: ' + mA.zero_items + '; with exactly 1 item (forced abstain on firm labels): ' + mA.one_item + '.');
  md.push('');
  md.push('## Limitations (read before quoting any number)');
  md.push('');
  md.push('- **No LLM was involved.** Stance for the primary item comes from the human-verified label, not from a Verifier agent reading the article. The numbers measure retrieval + verbatim quote verification + scoring — not the full assistant pipeline that judges will use (BYOK).');
  md.push('- **The secondary-item stance heuristic (v2) is still a heuristic, not understanding.** It fixes the v1 failure mode (topic-only sentences defaulting to "supports") with ordered general rules, but it cannot read meaning: a superlative about another entity is only caught when the sentence fails to name the claim\'s subject, an ordinal-rank contradiction can misfire when the ranked entity differs from the claim\'s subject, and genuinely refuting evidence phrased without negation, ordinals, or direction words is missed (it becomes neutral, and the claim abstains). Most Run A errors still trace to it (see cause groups) — the full system relies on the LLM Verifier for stance.');
  md.push('- **v1 dataset has one evidence URL per claim.** D ≥ 2 depends entirely on live search finding a second article on the same topic; for obscure topics it often does not, forcing abstention.');
  md.push('- **Live articles change.** Quotes verified on 7 Dec may drift; a re-run on another day can differ. ID-17 (Jakarta capital) is explicitly politically fluid — re-check before the January evaluation.');
  md.push('- **n=60, not 100.** The plan\'s criteria assume the v2 100-claim set; this is a baseline on v1.');
  md.push('');
  md.push('## Thresholds');
  md.push('');
  md.push('**No threshold was changed.** v1 thresholds (ratio ≥ 0.70 / ≤ 0.30, M ≥ 1.5, D ≥ 2, M < 0.5) stay as they are. Any future change needs evaluation data + a written reason + before/after accuracy, recorded in EVALUATION_LOG.md (see EVALUATION_PLAN.md §4).');
  md.push('');
  md.push('## Per-claim results (Run A verdict vs label)');
  md.push('');
  md.push('| ID | Lang | Label | Pred A | Conf A | Pred B | S/R/M/D (A) | Items | Latency |');
  md.push('|---|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    const s = r.runA.scores;
    md.push('| ' + r.id + ' | ' + r.lang + ' | ' + r.label + ' | ' + r.runA.verdict + ' | ' + (r.runA.confidence === null ? '—' : r.runA.confidence + '%') + ' | ' + r.runB.verdict + ' | ' + s.S + '/' + s.R + '/' + s.M + '/' + s.distinct_sources + ' | ' + r.items.length + ' | ' + (r.latency_ms / 1000).toFixed(1) + 's |');
  }
  md.push('');

  writeFileSync(join(ROOT, 'EVALUATION.md'), md.join('\n'));
  console.log('\n=== RUN A (deterministic) ===');
  console.log('accuracy ' + mA.correct + '/' + mA.n + ' = ' + pct1(mA.accuracy) +
    ' | firm ' + (mA.firm_accuracy === null ? 'n/a' : pct1(mA.firm_accuracy) + ' (' + mA.firm_correct + '/' + mA.firm_n + ')') +
    ' | S<->R errors ' + mA.sr_errors + ' | abstain ' + pct1(mA.abstain_rate) +
    ' | EN ' + pct1(mA.per_lang.en.acc) + ' ID ' + pct1(mA.per_lang.id.acc) +
    ' | p95 ' + (mA.latency.p95_ms / 1000).toFixed(1) + 's');
  console.log('=== RUN B (oracle stance) ===');
  console.log('accuracy ' + mB.correct + '/' + mB.n + ' = ' + pct1(mB.accuracy) +
    ' | firm ' + (mB.firm_accuracy === null ? 'n/a' : pct1(mB.firm_accuracy) + ' (' + mB.firm_correct + '/' + mB.firm_n + ')') +
    ' | S<->R errors ' + mB.sr_errors + ' | abstain ' + pct1(mB.abstain_rate));
  console.log('primary verified ' + primaryVerified + '/' + results.length + ', secondary usable ' + secondaryUsable + '/' + results.length + ', quote_not_found dropped ' + qnfDropped);
  console.log('Wrote EVALUATION.md + evaluation_results.json');
}

main().catch((e) => { console.error('EVALUATION FAILED:', e); process.exit(1); });
