# Verdictly — Evidence-first fact-checking (Open Agentic Web Challenge)

**Verdictly** is an open agentic website for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) (Devpost, Cognizant). A visitor types a claim in English or Indonesian; the agent network retrieves evidence from Wikipedia, verifies every quote verbatim, and a **deterministic scoring engine — not an LLM — decides the verdict**: Supported / Refuted / Not enough evidence. The LLM only explains the result.

- **Hackathon:** Open Agentic Web Challenge — $10,000 cash (1st $5,000 + $1,500 Otari credit; 2nd $3,000 + $750; 3rd $2,000 + $500)
- **Registered:** 8 Dec 2026 (solo, Devpost `muhammadabdillah825`)
- **Submit deadline:** 11 Jan 2027 23:00 WIB · **Target submit:** 10 Jan 2027
- **Winners:** ~19 Jan 2027 23:00 WIB
- **Spec:** Open Agentic Web MVP Profile 0.3 (see `../SPEC_STUDY.md`)
- **Status:** Phase 2 — base site (deterministic path, no LLM yet). Phase 3 (19–24 Dec) adds the official agentify-website runtime + assistant.

## Run it locally

```bash
# Any static server works. Example:
python3 -m http.server 8000
# then open http://127.0.0.1:8000/
```

No build step, no backend, no key. To run the tests:

```bash
node --test tests/scoring.test.mjs tests/e2e.test.mjs
node tests/validate_manifest.mjs
```

## What works now (phase 2)

- **Deterministic check:** type one of the 6 verified example claims (or its dataset id, e.g. `EN-03`) and the page runs Retriever → Verifier → Critic → Scoring Engine, then shows the verdict, confidence (firm verdicts only), the raw scores (S/R/M/ratio/D), evidence cards with verbatim quotes + source links, folded neutral evidence, and what is still unknown.
- **Honest refusal:** a claim that is not in the verified example set gets **no verdict** — the page shows what live Wikipedia retrieval found and explains that a live verdict needs the agent network (phase 3). Verdictly never guesses.
- **Live Wikipedia retrieval demo:** search any topic against the real Wikipedia API (no key) — results only, no verdict.
- **History + share card:** save checks to browser localStorage (undoable by deleting), copy a text result card.
- **BYOK settings:** router base URL, model, and key stored in this browser only (localStorage, origin-scoped). The key is never put in a URL, manifest, network definition, prompt, or peer request, and never sent to a peer site. **In this phase no LLM call is made at all.**
- **Public spec files:** `agent-manifest.json` (2 networks), `fact_check.network.json` (4 agents), `source_library.network.json` (peer network on the same site), `links.json` (peer link map).
- **Minimal runtime stub** (`runtime.js`): loads + validates the manifest and networks before any model call, runs the agent loop locally with bounded steps, resolves peer calls through `links.json` with exact-name matching, requires consent for third-party origins (denied by default), and logs every step to the on-page runtime log. LLM calls fail closed with a clear setup error until phase 3.

## The scoring engine (deterministic v1)

Ported from the Veriklaim scoring v1 design (`../machine-age-bukti/ARCHITECTURE.md` §3 — different project, same math, shared here as the engine for this site):

- `weight = tier × 1/(1 + 0.15 × rank)` — Wikipedia 1.0, trusted media 0.8, other 0.5
- `S` supporting, `R` refuting, `N` neutral (shown, never decides), `M = S + R`, `ratio = S/M`, `D` = distinct sources
- `M < 0.5` → Not enough evidence · `ratio ≥ 0.70, M ≥ 1.5, D ≥ 2` → Supported · `ratio ≤ 0.30, M ≥ 1.5, D ≥ 2` → Refuted · otherwise → Not enough evidence
- Confidence 50–100 only for firm verdicts. Thresholds are pre-calibration defaults — they change only after labelled evaluation.

**Verified by tests:** both worked examples from the architecture doc reproduce exactly (Great Wall: S=0.50, R=1.77, M=2.27, ratio=0.22 → Refuted, confidence 71), and the engine reproduces the dataset label for all 6 seed examples (20/20 tests pass).

## Seed examples

`data/claims_examples.json` — 6 claims (3 EN + 3 ID; 2 Supported, 2 Refuted, 2 Insufficient evidence), each with 2 distinct-source evidence items. **Every quote was read verbatim from the live Wikipedia article on 2026-12-08** (Action API extracts / REST summary); quotes are exact substrings, max 280 chars. Nothing was invented or paraphrased. The full 60-claim labelled dataset lives in the separate Veriklaim (MACHINE AGE) preparation folder — this site only ships these 6 as seed examples.

## What is NOT done yet

- LLM assistant + official agentify-website runtime copy (phase 3, 19–24 Dec — includes `build_network.mjs` rebuild of the manifest/network files, `agent-mcp.json`, `.well-known/`, `bridge/`)
- Live verdicts for arbitrary claims (needs the agent network + a visitor key)
- GitHub Pages deploy + CORS header verification (planned 25–27 Dec)
- Evaluation numbers on the 60-claim dataset (5–7 Jan)
- Demo video <2 min with human narration (Abdi, 5–8 Jan) + screenshots
- Final name check: **Verdictly** was chosen 8 Dec 2026 after search showed TruthLens, ClaimCheck, FactLens, and ClaimScope are all taken by other fact-check products; Verdictly is clean. Planned repo: `verdictly`.

## Separation from Veriklaim (MACHINE AGE)

Verdictly is a **separate project** from Veriklaim (the MACHINE AGE entry, built Jan–Mar 2027): separate codebase, separate repo, separate name. Only the scoring math and the seed-example data are shared; Veriklaim's core product code has not been written yet.

## License

MIT — see `LICENSE`.
