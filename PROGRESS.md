# PROGRESS — Verdictly (Open Agentic Web Challenge)

**Site name (FINAL, decided by Abdi 8 Dec 2026 ~10:28 WIB): Verdictly.** Planned repo: `verdictly`. The working name "Veriklaim Web" is retired — TruthLens, ClaimCheck, FactLens, and ClaimScope were all found taken by other fact-check products; Verdictly is clean. Kept separate from Veriklaim (MACHINE AGE): separate codebase, repo, and name.

## Phase 2 — base site: DONE 8 Dec 2026

### What was built (`verdictly/`)
- `index.html` + `styles.css` + `main.js` — claim check UI, live retrieval demo, history, BYOK settings, assistant placeholder (phase 3), how-it-works, runtime log.
- `app.js` — `App.page`: state reader + operations (claim match, live Wikipedia search/fetch, save/share, history). Deterministic pipeline: Retriever → Verifier → Critic → Scoring Engine. Unmatched claims honestly get **no verdict**.
- `scoring.js` — deterministic scoring engine v1 (port of Veriklaim ARCHITECTURE.md §3). Pure functions, no LLM, works in browser + Node.
- `site-actions.js` — 6 registered actions (`search_wikipedia`, `fetch_article`, `verify_quote`, `score_claim`, `save_check`, `share_result`) with JSON Schema validation, fail-closed dispatch.
- `runtime.js` — minimal runtime stub: manifest/network validation before any model call, bounded local agent loop, peer calls via `links.json` (exact-name match, same-site logged, third-party consent required + denied by default), BYOK profile in localStorage, `callLLM()` fails closed with a clear setup error (no LLM path in this phase), observable execution log.
- `agent-manifest.json` — 2 networks (`fact_check`, `source_library`), LLM router hint (Otari + `alibaba/qwen3.8-flash`, no key), peer policy (consent required for third-party), actions list.
- `fact_check.network.json` — 4 agents: `factcheck_front`, `retriever`, `verifier`, `critic` (each: description, JSON Schema parameters, instructions, tools).
- `source_library.network.json` — peer network on the same site (front agent + `list_examples`).
- `links.json` — peer map `verdictly.source_library -> ./source_library` (relative; replaced with the absolute public URL at deploy).
- `data/claims_examples.json` — 6 seed claims (EN-03, ID-01, EN-02, ID-02, EN-13, ID-14; 2 Supported / 2 Refuted / 2 Insufficient). Every quote read **verbatim from live Wikipedia on 2026-12-08** (Action API extracts / REST summary); exact substrings, ≤280 chars, nothing invented. Note: ID-01/ID-02 share the same two source articles with different quotes/stance — legitimate, both quotes verified.
- `tests/scoring.test.mjs`, `tests/e2e.test.mjs`, `tests/validate_manifest.mjs`.
- `README.md`, `LICENSE` (MIT — BUILD_PLAN.md suggested Apache-2.0; final licence decided at repo creation, MIT used in the scaffold).

### Verification results (8 Dec 2026, VM)
- `node --test tests/scoring.test.mjs tests/e2e.test.mjs` — **20/20 pass**, including both worked examples from ARCHITECTURE.md §3.3 reproduced exactly (Great Wall: S=0.50, R=1.77, M=2.27, ratio=0.22 → Refuted, confidence 71) and all 6 seeds reproducing their dataset labels. Two bugs found + fixed during testing: (1) `report()` wrapper in app.js recursed infinitely (progress variable reassigned to itself); (2) e2e test set `global.navigator` directly — Node 24 exposes it getter-only, fixed with `Object.defineProperty`.
- `node tests/validate_manifest.mjs` — **0 errors, 0 warnings** (manifest/network/links cross-references, front agents, actions, no secret-looking values).
- `node --check` on all 5 JS files — syntax OK. All 5 JSON files parse OK.
- Static serve (`python3 -m http.server`): **all 12 files return HTTP 200**; `<title>Verdictly — Evidence-first fact-checking</title>`; manifest served as `application/json`.
- Wikipedia API live from the VM: Action API + REST summary both work (EN + ID); 12 articles fetched for seed verification. Note: `prop=extracts` returned empty text for 3 pages (List of common misconceptions, Location hypotheses of Atlantis, Demam berdarah) — REST summary was used for those instead. Do not rely on one endpoint only.
- Live Wikipedia calls from the *browser* (CORS with `origin=*`) are **not yet verified** — needs a real browser check (parent agent).

### What is NOT done / not verified
- [ ] **Real-browser render + click-through** (page load, example chip → verdict card, live search, BYOK save/delete, history save/delete). Logic is tested in Node; the DOM wiring is not yet verified in a browser. Needs a parent-agent browser task.
- [ ] Live Wikipedia fetch from the browser (CORS) — code uses `origin=*`; unverified in a browser.
- [ ] Phase 3 agentify (19–24 Dec): copy official `agentify-website/runtime/`, write `.hocon` sources, rebuild with `build_network.mjs` (generates `agent-mcp.json`, `.well-known/`, `bridge/`), mount the assistant, read `references/network_design.md`, `site_actions.md`, `bundle_and_hosting.md`, `linking.md` + full HOCON reference first. The phase-2 manifest/network JSON files are **drafts** and will be replaced by the build output — do not hand-edit generated files.
- [ ] GitHub Pages deploy + `Access-Control-Allow-Origin` header verification with curl (25–27 Dec). `python3 -m http.server` sends **no** CORS headers — do not use it as the deploy check.
- [ ] GitHub repo `verdictly` (public) — parent agent via browser; needs Abdi's GitHub login (the draft-duel repo task hit a rejected saved login on 8 Dec — same care needed here).
- [ ] Evaluation on the 60-claim dataset (5–7 Jan) — honest numbers in README; thresholds change only with data.
- [ ] Demo video <2 min, human narration by Abdi (5–8 Jan, one session with the Cloud9 video) + screenshots.
- [ ] Re-check the official spec repo before submit (validation script may have appeared; spec may have changed since 8 Dec).
- [ ] Final licence decision at repo creation (MIT in scaffold vs Apache-2.0 suggested in BUILD_PLAN.md).
- [ ] Otari free credits: **already gone** (4,245 registrants at registration; limit was the first 100). BYOK is the only inference path — do not promise Otari credits anywhere.
