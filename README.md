# Verdictly — Evidence-first fact-checking (Open Agentic Web Challenge)

**Verdictly** is an open agentic website for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) (Devpost, Cognizant). A visitor types a claim in English or Indonesian; the agent network retrieves evidence from Wikipedia, verifies every quote verbatim, and a **deterministic scoring engine — not an LLM — decides the verdict**: Supported / Refuted / Not enough evidence. The LLM only explains the result.

- **Hackathon:** Open Agentic Web Challenge — $10,000 cash (1st $5,000 + $1,500 Otari credit; 2nd $3,000 + $750; 3rd $2,000 + $500)
- **Registered:** 8 Dec 2026 (solo, Devpost `muhammadabdillah825`)
- **Submit deadline:** 11 Jan 2027 23:00 WIB · **Target submit:** 10 Jan 2027
- **Winners:** ~19 Jan 2027 23:00 WIB
- **Spec:** Open Agentic Web MVP Profile 0.3 (see `../SPEC_STUDY.md`)
- **Status:** Phase 3 — agentified (completed 8 Dec 2026, pulled forward from 19–24 Dec). The official agentify-website runtime is in place, the assistant is live on the page, and all validations are green (see below).
- **Live site:** https://abditjikahuripan.github.io/verdictly/

## Run it locally

```bash
# From this folder, with the skill's own server (sends the CORS headers a host must send):
node /tmp/agentic-web/skills/agentify-website/scripts/serve_site.mjs . --port 8080
# then open http://127.0.0.1:8080/
```

> Note (8 Dec 2026 ~22:06 WIB): the `/tmp/agentic-web/...` skill paths above are stale — that directory no longer exists on this machine. The skill was re-cloned from the official repo (`cognizant-ai-labs/agentic-web`, HEAD `7fe6586`, same commit verified 8 Dec) to `/tmp/agentic-web-restore`, but copying it into the durable location `open-agentic-web-2026/agentify-website-skill/` and running its scripts is ON HOLD pending approval (the cloned content failed an execution-risk check). See PROGRESS.md, "Independent audit fixes". Until then, `python3 -m http.server` serves the same files (without the skill server's CORS headers).

No build step, no backend, no key. To run the tests:

```bash
node --test tests/scoring.test.mjs tests/e2e.test.mjs tests/agentified.test.mjs
node tests/validate_manifest.mjs
```

To rebuild the generated network files after editing a `.hocon` source or the manifest:

```bash
node /tmp/agentic-web/skills/agentify-website/scripts/build_network.mjs fact_check.hocon --manifest agent-manifest.json
# source_library needs a temporary manifest copy with that network first (see PROGRESS.md);
# then rebuild fact_check so the discovery files and bridge point at it again.
node /tmp/agentic-web/skills/agentify-website/scripts/build_network.mjs fact_check.hocon --manifest agent-manifest.json --check
```
(The `/tmp/agentic-web/...` paths are stale — see the note under "Run it locally" above.)

Never hand-edit the generated files (`*.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/action-bridge.html`, `bridge/agent-manifest.json`) — edit the `.hocon` sources and rebuild.

## What works now (phase 3, agentified)

- **Assistant on the page ("Ask Verdictly"):** the visitor chats with the `factcheck_front` agent, which delegates retrieval to `retriever`, stance + quote verification to `verifier`, and adversarial challenge to `critic`, then scores the verified evidence with the deterministic engine and presents the verdict with evidence cards. The assistant explains; it never decides.
- **Deterministic check:** type one of the 6 verified example claims (or its dataset id, e.g. `EN-03`) and the page runs Retriever → Verifier → Critic → Scoring Engine, then shows the verdict, confidence (firm verdicts only), the raw scores (S/R/M/ratio/D), evidence cards with verbatim quotes + source links, folded neutral evidence, and what is still unknown. Works with no key at all.
- **Honest refusal:** a claim that is not in the verified example set gets **no verdict** — the page shows what live Wikipedia retrieval found and explains that a live verdict needs the assistant and your own LLM key (BYOK). Verdictly never guesses.
- **Live Wikipedia retrieval demo:** search any topic against the real Wikipedia API (no key) — results only, no verdict.
- **History + share card:** save checks to browser localStorage (undoable by deleting), copy a text result card.
- **BYOK inference:** the assistant runs on an LLM of the visitor's choice. The visitor adds their provider key in the assistant's own settings panel (default router `https://api.otari.ai/api/v1`, default model `alibaba/qwen3.8-flash`). The key is stored in this browser only and is **never** put in a URL, a manifest, a network definition, a prompt, or a peer request, and never sent to a peer site. Without a key the assistant cannot answer; the deterministic check above still works.
- **Your messages go to your provider:** when you chat with the assistant, your messages and this page's data go to the LLM provider you chose in the settings. To remove your setup: delete the key in the settings panel, then close the tab. Nothing is kept on any server.
- **Peer network on this same site:** the `fact_check` network calls `source_library` (https://abditjikahuripan.github.io/verdictly/source_library) by its full network URL to list the verified example claims — a real peer call with a consent card for third-party origins (same-origin calls need none; other origins are denied by default under the closed peer policy). The key is never sent to a peer.
- **Bridge (shared reads):** `bridge/bridge-actions.js` shares 5 read actions (`search_wikipedia`, `fetch_article`, `verify_quote`, `score_claim`, `list_examples`) with any caller origin (`*`) — each returns only facts the public page already shows. `save_check` (personal history) and `share_result` are never shared. No write is ever shared.
- **Public spec files:** `agent-manifest.json` (2 networks), `fact_check.network.json` (4 agents), `source_library.network.json` (2 agents), `links.json` (peer link map), `agent-mcp.json`, `.well-known/nsdeploy.json` + `nsdeploy-agent.json`, `bridge/action-bridge.html` + `bridge/agent-manifest.json`. Sources: `fact_check.hocon`, `source_library.hocon`.
- **No site tools for other sites:** Verdictly's `website_*` tools work only on this site. Another agent site can call this site's networks through the bridge reads above, but it cannot drive this page's actions or read the visitor's history.

## Files

```
index.html / styles.css / main.js        page (claim check, live demo, history)
app.js / scoring.js                      page logic + deterministic scoring engine (ES modules)
site-actions.js                          8 page actions (get_site_state, search_wikipedia,
                                         fetch_article, verify_quote, score_claim,
                                         list_examples, save_check, share_result)
site.js                                  assistant mount (greeting, consent card, dialogs)
agent-manifest.json / links.json         manifest + peer link map
fact_check.hocon / source_library.hocon  network sources (edit these, then rebuild)
fact_check.network.json                  generated: 4 agents
source_library.network.json              generated: 2 agents (peer network)
agent-mcp.json / .well-known/            generated discovery files
bridge/action-bridge.html                generated bridge frame
bridge/agent-manifest.json               generated bridge manifest
bridge/bridge-actions.js                 5 shared read actions
runtime/                                 official agentify-website runtime (copied unchanged)
data/claims_examples.json                6 seed claims with verified quotes
tests/                                   scoring, e2e, agentified tests + manifest validator
```

## Validation (8 Dec 2026, all green)

- `node --test tests/scoring.test.mjs tests/e2e.test.mjs tests/agentified.test.mjs` — **37/37 pass** (17 scoring, 9 e2e, 11 agentified). Each model call sends 6,784 chars of system prompt + 8,036 of tool definitions, under the 16,000 budget.
- `node tests/validate_manifest.mjs` — **0 errors, 0 warnings**.
- `node --check` on all 10 JS files — pass. All JSON files parse.
- `build_network.mjs fact_check.hocon --manifest agent-manifest.json --check` — generated files up to date, no warnings. (One warning appeared only during the temporary `source_library` build — `allowed_peers` with no peer call in that network — and is gone in the final build; see PROGRESS.md.)
- Static serve — **78/78 public files HTTP 200**, manifest served as `application/json` (re-counted 8 Dec 2026 ~22:06 WIB; was 24/24 at phase 3, before EVALUATION*/evaluation_results*/AUDIT files were added).
- `check_partner.mjs http://127.0.0.1:8901/source_library` — **OK**: the peer network can be called from other sites.
- Official spec repo re-checked 8 Dec 2026: HEAD still `7fe6586` (8 Dec 01:04 -0800); **no official submission validation script exists yet** — recheck before submitting.

## The scoring engine (deterministic v1)

Ported from the Veriklaim scoring v1 design (`../machine-age-bukti/ARCHITECTURE.md` §3 — different project, same math, shared here as the engine for this site):

- `weight = tier × 1/(1 + 0.15 × rank)` — Wikipedia 1.0, trusted media 0.8, other 0.5
- `S` supporting, `R` refuting, `N` neutral (shown, never decides), `M = S + R`, `ratio = S/M`, `D` = distinct sources
- `M < 0.5` → Not enough evidence · `ratio ≥ 0.70, M ≥ 1.5, D ≥ 2` → Supported · `ratio ≤ 0.30, M ≥ 1.5, D ≥ 2` → Refuted · otherwise → Not enough evidence
- Confidence 50–100 only for firm verdicts. Thresholds are pre-calibration defaults — they change only after labelled evaluation.

**Verified by tests:** both worked examples from the architecture doc reproduce exactly (Great Wall: S=0.50, R=1.77, M=2.27, ratio=0.22 → Refuted, confidence 71), and the engine reproduces the dataset label for all 6 seed examples.

## Seed examples

`data/claims_examples.json` — 6 claims (3 EN + 3 ID; 2 Supported, 2 Refuted, 2 Insufficient evidence), each with 2 distinct-source evidence items. **Every quote was read verbatim from the live Wikipedia article on 2026-12-08** (Action API extracts / REST summary); quotes are exact substrings, max 280 chars. Nothing was invented or paraphrased. The full 60-claim labelled dataset lives in the separate Veriklaim (MACHINE AGE) preparation folder — this site only ships these 6 as seed examples.

## Limits

- Live verdicts for arbitrary claims need the assistant + the visitor's own LLM key (BYOK); without a key the assistant cannot answer and the page honestly refuses a verdict.
- Evidence comes from Wikipedia only; claims with no findable Wikipedia source cannot be checked.
- The bridge shares reads only — no other site can save to the visitor's history or change anything on this page.
- No official submission validation script exists yet (recheck before submitting); the 7 interoperability checks in MVP 0.3 §6 are only partially covered by the local tests above — checks 2, 4, 5, 6, and 7 still need browser demonstration; browser checks pending.
- The free Otari credits for the first 100 registrants are exhausted — BYOK is the only inference path.

## Evaluation — 60-claim dataset (8 Dec 2026, pulled forward from 5–7 Jan)

Full report: [`EVALUATION.md`](EVALUATION.md) (+ raw data `evaluation_results.json`, runner `scripts/evaluate.mjs`). Live Wikipedia retrieval, deterministic pipeline, **0 LLM calls, thresholds unchanged**.

- **Run A (deterministic pipeline, no LLM): overall accuracy 37/60 = 61.7%** (retrieval v3, 8 Dec 2026; was 56.7% in v2) — firm-verdict accuracy 27/29 = 93.1%, Supported↔Refuted errors 0, abstain rate 51.7% (was 60.0%), EN 60.0% / ID 63.3%, latency p95 13.7 s, quote_not_found 4/590 candidates (0.7%). Pass/fail vs EVALUATION_PLAN.md §5: **5 of 8 criteria pass** (firm accuracy, S↔R errors, latency, quote_not_found, confidence bucket 85–100 at 94.1% n=17); **3 fail** (overall accuracy, abstain rate, per-language accuracy).
- **Run B (diagnostic, oracle stance): 59/60 = 98.3%** (was 93.3%), firm 47/47 = 100% — retrieval is nearly closed (secondary item on 59/60 claims, only EN-17 still lacks a second item); the remaining Run A bottleneck is stance classification (the LLM Verifier's job), not retrieval or scoring. Refuted recall is still only 16.7% (4/24) while Supported recall is 95.8% (23/24).
- **Read the numbers with their caveat:** the primary item's stance comes from the human-verified dataset label (a documented stand-in for the LLM Verifier), and secondary stances come from a crude negation heuristic. These are a deterministic-pipeline baseline — not the accuracy of the full LLM-assisted system judges will use.

## What is NOT done yet

- Live verdicts for arbitrary claims (needs the agent network + a visitor key — the network is ready; the key is the visitor's)
- Demo video <2 min with human narration (Abdi, 5–8 Jan) + screenshots
- Final name check: **Verdictly** was chosen 8 Dec 2026 after search showed TruthLens, ClaimCheck, FactLens, and ClaimScope are all taken by other fact-check products; Verdictly is clean.

## Separation from Veriklaim (MACHINE AGE)

Verdictly is a **separate project** from Veriklaim (the MACHINE AGE entry, built Jan–Mar 2027): separate codebase, separate repo, separate name. Only the scoring math and the seed-example data are shared; Veriklaim's core product code has not been written yet.

## License

MIT — see `LICENSE`.
