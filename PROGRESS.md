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
- [x] **Real-browser render + click-through** — CLOSED 8 Dec 2026 17:10–17:12 WIB (see section below).
- [x] Phase 3 agentify — DONE 8 Dec 2026 (pulled forward from 19–24 Dec; see "Phase 3" section below).
- [x] GitHub Pages deploy + `Access-Control-Allow-Origin` header verification — DONE 8 Dec 2026 (both sites serve `Access-Control-Allow-Origin: *`; Verdictly manifest `application/json`).
- [x] GitHub repo `verdictly` (public) — created 8 Dec 2026, Pages live at https://abditjikahuripan.github.io/verdictly/.
- [x] Evaluation on the 60-claim dataset (5–7 Jan) — DONE 8 Dec 2026 (pulled forward; see "Evaluation" section below). Honest numbers in `EVALUATION.md`; thresholds unchanged.
- [ ] Demo video <2 min, human narration by Abdi (5–8 Jan, one session with the Cloud9 video) + screenshots.
- [ ] Re-check the official spec repo before submit (validation script may have appeared; spec may have changed since 8 Dec).
- [ ] Final licence decision at repo creation (MIT in scaffold vs Apache-2.0 suggested in BUILD_PLAN.md).
- [ ] Otari free credits: **already gone** (4,245 registrants at registration; limit was the first 100). BYOK is the only inference path — do not promise Otari credits anywhere.

## Real-browser verification — 2026-12-08 17:10–17:12 WIB (CLOSED)
Live site https://abditjikahuripan.github.io/verdictly/ playtested end-to-end in cloud browser. Example chip EN-03 (Apollo 11) → verdict card "Supported — 81% confidence" with 2 Wikipedia evidence items, both "quote verified ✓". Live Wikipedia search "Borobudur" returned 5 real results. Save/delete history works; test entry deleted afterwards. No visual or functional bugs. By design: Assistant section disabled until phase 3 (19–24 Dec); live search is demo — no verdict.

## Phase 3 — agentify: DONE 8 Dec 2026 (pulled forward from 19–24 Dec)

### Official spec repo re-check (8 Dec 2026 evening)
- Correct repo is `cognizant-ai-labs/agentic-web` (with an "s"); `cognizant-ai-lab/agentic-web` does not exist.
- Latest commit `7fe6586` (2026-12-08 01:04 -0800 = 16:04 WIB), after the study snapshot `e56bedd`. Changes since `e56bedd`: runtime `engine.js`/`runner.js` (consent-limits PR #154, cycle-check subpath PR #159), `references/linking.md`, `SKILL.md` minus one line, new tests `consent-limits.test.mjs` + `cycle-check.test.mjs`, docs/directory additions.
- The MVP spec file `docs/worldwide_agentic_web_mvp_spec.md` is UNCHANGED since `e56bedd` (518 lines — the study's "923 lines" figure was wrong; likewise "500 lines" for SKILL.md was wrong, current SKILL.md is 268 lines).
- **No official submission validation script exists yet** — README still says "A validation script will be in this repo before the challenge deadline." Re-checked via `git ls-remote` on 8 Dec evening: HEAD still `7fe6586`. Recheck before submit.
- References read in full this phase: `references/network_design.md`, `site_actions.md`, `bundle_and_hosting.md`, `linking.md`, `runtime/README.md` (protocol name is `nsdeploy`; runtime is nsdeploy at commit `53a787c` 2026-11-11 plus skill edits), templates `network.hocon`, `agent-manifest.json`, `links.json`, `site-actions.js`, `site.js`, `assistant-section.html`, `assistant.css`, `bridge/bridge-actions.js`, `bridge/action-bridge.html`, `bridge/write-window.js`, `templates/tests/agentified.test.mjs` (942 lines).

### Key decisions
- **Bridge reads use `callerOrigins: ["*"]`** for the 5 shared reads only (`search_wikipedia`, `fetch_article`, `verify_quote`, `score_claim`, `list_examples`): each returns only facts the public page already shows (Wikipedia articles, deterministic scores from public evidence, public example claims) — the skill's suggested `*` case. `save_check` (personal history) and `share_result` (clipboard) are NOT shared. Writes never use `*`. If the owner later prefers exact origins, change `EVERY_SITE` in `bridge/bridge-actions.js` and rebuild.
- **Two-network build procedure** (the build script is single-network: `checkManifest` requires `manifest.networks[0]` to be the network being built, `agent_mcp.network` to equal it, and `linking.exports` to contain it): (1) build `fact_check` with the real manifest → writes `fact_check.network.json`, discovery files, `bridge/`; (2) build `source_library` with a temporary manifest copy `agent-manifest.source_library.json` (networks reordered `[source_library, fact_check]`, `agent_mcp.network/front_man=source_library`), then delete the temp manifest; (3) rebuild `fact_check` to restore discovery files + bridge to `fact_check`. A `--check` for `source_library` needs the temp manifest again — a build-tool limitation, not a site problem.
- **Partner named by full network URL, never a link slot** (`verdictly_source_library` tool name, derived from the URL path). `links.json` has no link slots (empty per-network maps).
- **No irreversible actions**: `save_check` is `write` (undoable by deleting the history entry), so `site.js` has `DIALOGS = {}` and `reviewDetails()` returns `{}`; the irreversible tests from the template were removed.
- **Action schemas are slim by necessity**: the runtime rejects any argument key not listed in the schema, and every tool definition counts toward the 16,000-char per-model-call budget. `save_check`/`share_result` take only the result fields their page functions actually consume (`matched`, `claim`, `seed_id`, `lang`, `verdict`, `confidence`, `scores{S,R,M,distinct_sources}`); nullable `confidence` is omitted when null. Per-field descriptions inside schemas were dropped (field names + enums carry the meaning); action-level descriptions stay.
- **Tests stub the same browser globals as e2e** (`localStorage`, `navigator`, `fetch` serving only the seed file) and set `globalThis.VerdictlyScoring` via `require('../scoring.js')` before importing `app.js` — scoring.js is UMD and loads as CommonJS under Node's module-syntax detection, so its side-effect import does NOT set the global in Node (in the browser it does, via `self`).

### What changed
- `runtime/` copied unchanged from the skill; old phase-2 stub `runtime.js` **deleted**.
- `app.js` + `main.js` rewritten as ES modules (logic unchanged, except the unmatched-claim note now says a live check needs the assistant + the visitor's own key, and `shareResult` guards `navigator` existence).
- `site-actions.js` rewritten from the template: 8 actions (`get_site_state`, `search_wikipedia`, `fetch_article`, `verify_quote`, `score_claim`, `list_examples`, `save_check`, `share_result`).
- `bridge/bridge-actions.js` created: 5 shared reads, `callerOrigins: ["*"]`.
- `fact_check.hocon` (4 agents) + `source_library.hocon` (2 agents) written from `templates/network.hocon`; template grounding/partner/cruse rules copied verbatim (only the TODO cannot-do line replaced, and `website_<read_action>` → `website_list_examples`).
- `agent-manifest.json` rewritten from the template (2 networks, `llm_router` Otari, closed peer policy with `allowed_peers: ["https://abditjikahuripan.github.io"]`, `agent_mcp` → `fact_check`/`factcheck_front`, theme `#1d4ed8`); `links.json` rewritten (no link slots).
- `index.html`: assistant placeholder + own BYOK settings + stub runtime-log sections replaced by the template mount (`#assistant-status`, `#agent-app` with header/chat/agents/settings slots); script tags are now `<script type="module" src="main.js">` + `site.js` only.
- `styles.css`: `assistant.css` appended with the Verdictly palette; unused `.assistant-placeholder` / `.runtime-log` rules removed.
- `site.js` written from the template (`GREETING` filled, `DIALOGS = {}`, no `App` import).
- Tests: `tests/agentified.test.mjs` (11 tests, adapted from the template), `tests/validate_manifest.mjs` rewritten for the phase-3 manifest shape, `tests/e2e.test.mjs` loads `app.js` via dynamic `import` now. Test stubs copied verbatim into `tests/` (`stub_document.mjs`, `stub_element.mjs`, `stub_option.mjs`, `stub_dialog.mjs`, `scripted_model.mjs`).
- `README.md` rewritten for phase 3 (run command, file list, assistant data note + delete-key steps, peer-network section, exact test commands + results, limits).

### Bugs found + fixed during phase 3
1. `index.html` mangled by two overlapping edits (duplicated "How it works" opening, footer lost) — rewrote the whole file cleanly from the known-good content.
2. Runtime `checkSchema` rejects object schemas without `properties` — `save_check`/`share_result` result schemas were bare `{type: "object"}`; fixed by writing the full (then slimmed) result schema.
3. `e2e.test.mjs` lost its `require('../scoring.js')` global assignment when switching to dynamic import — restored it (see the UMD note above).
4. Runtime `validateData` rejects any key not in the schema — `score_claim` evidence items needed all seed fields (`lang`, `quote_location`, `quote_verified`, `verified_at`, `weight`), not just the 6 first written; fixed in page + bridge schemas.
5. Per-call budget blown (25,403 chars vs 16,000) by the duplicated full result schema — fixed by slimming the result schema to consumed fields + dropping per-field descriptions (now 6,784 prompt + 8,036 tools = 14,820).
6. `validate_manifest.mjs` looked for `name + ':'` in `site-actions.js`, but actions are declared as `name: "<name>"` strings — fixed to match the quoted name.

### Verification results (8 Dec 2026, VM — all green)
- `node --test tests/scoring.test.mjs tests/e2e.test.mjs tests/agentified.test.mjs` — **31/31 pass** (14 scoring + 6 e2e + 11 agentified; phase-2 baseline was 20/20, still passing).
- `node tests/validate_manifest.mjs` — **0 errors, 0 warnings**.
- `node --check` on all 10 JS files — pass. All JSON files parse.
- `build_network.mjs fact_check.hocon --manifest agent-manifest.json --check` — generated files up to date, no warnings. Instruction sizes: factcheck_front 4,735; retriever 2,487; verifier 2,523; critic 2,558; source_library_front 3,458; list_examples 2,387 — all under the 5,000 budget.
- Static serve (`serve_site.mjs`, port 8901) — **78/78 public files HTTP 200**, manifest `application/json` (re-counted 8 Dec 2026 ~22:06 WIB with a plain static server — `serve_site.mjs` lives in the skill copy, see audit-fix section below; was 24/24 at phase 3, before EVALUATION*/evaluation_results*/AUDIT files were added).
- `check_partner.mjs http://127.0.0.1:8901/source_library` — **OK**: the peer network can be called from other sites.
- One warning appeared only during the temporary `source_library` build ("allowed_peers lists https://abditjikahuripan.github.io, but no agent calls a network or MCP server there") — expected: that network calls no peer; the warning is gone in the final `fact_check` build.

## Evaluation — 60-claim dataset: DONE 8 Dec 2026 (pulled forward from 5–7 Jan)

Full report: `EVALUATION.md` (+ `evaluation_results.json`, runner `scripts/evaluate.mjs`). Live Wikipedia retrieval, deterministic pipeline, 0 LLM calls, thresholds UNCHANGED.

**Run A (deterministic pipeline, no LLM): 32/60 = 53.3%** — firm accuracy 24/29 = 82.8%, S↔R errors 1 (1.7%), abstain 51.7%, EN 53.3% / ID 53.3%, p95 latency 7.9 s, quote_not_found 6/395 (1.5%). Criteria vs EVALUATION_PLAN.md §5: 5/8 PASS (firm accuracy, S↔R errors, latency, quote_not_found, bucket 85–100 at 100% n=19); 3 FAIL (overall accuracy, abstain rate, per-language accuracy).

**Run B (diagnostic, oracle stance): 56/60 = 93.3%**, firm 44/44 = 100% — bottleneck is stance (the LLM Verifier's job), not retrieval/scoring.

**Key finding — asymmetric failure:** Supported recall 95.8% (23/24) but Refuted recall 4.2% (1/24). The secondary-item stance heuristic defaults to "supports" when no negation marker is found, so refuting second sources are almost never recognised; 24 of 28 Run A errors are stance_heuristic, 4 are single_source D=1 (EN-06, ID-09, EN-17, EN-21 — also the only 4 Run B errors, i.e. pure retrieval gaps). Primary quotes verified live 54/60 (4 quote_not_found: ID-02, ID-10, EN-16, EN-28; 2 no quotable fragment: ID-28, ID-29).

**Bugs found + fixed during the run (script only, not the site):**
1. Quote extraction picked the LONGEST quoted fragment — for EN-13 it spanned a quote boundary (apostrophe in "Plato's" terminated the regex) and pulled in unquoted note text. Fixed: first fragment after the colon following "Decisive quote (...)", with an apostrophe-aware pattern.
2. Sentence splitter's 280-char cap (a seed-file quote convention) dropped long lead sentences (e.g. History of the Great Wall of China). Fixed: cap 600 chars for retrieval sentences.
3. Secondary retrieval used one query (article title) and a supports-by-default heuristic — off-topic articles (Great Green Wall, Atlantis film) counted as supporting. Fixed: two queries (title + claim text), candidates ranked by keyword overlap, and a sentence that only repeats the topic (no claim keyword beyond the title words) is neutral, not supports. Deliberately NOT tuned further per-error (that would be fitting the heuristic to the dataset).

### Still to verify in a real browser (parent agent)
- The assistant mount renders, the settings panel accepts a key, and a chat turn runs against a real provider (needs Abdi's own low-limit key — never in chat or public files).
- The peer call `fact_check` → `source_library` works end-to-end in the browser (consent card behaviour for third-party origins cannot be tested in Node).
- No live-browser re-check of the deterministic path was needed (unchanged logic, still 20/20 in Node + already playtested 17:10 WIB), but the final live site should be eyeballed once after deploy.

## Stance heuristic v2 — 2026-12-08 ~21:30 WIB
Run A v1 (53.3%) showed the bottleneck was stance: secondary items defaulted to "supports" on any distinctive keyword (40 of 50 wrong secondary stances). Heuristic v2 in `scripts/evaluate.mjs` (ordered, general rules, no claim IDs/text, no label use): fiction/media → neutral; myth/conspiracy frame + attribution → inversion; scoped negation (idiom guards: "salah satu", "tidak/not hanya", contrastive "not the second/...") → refutes; ordinal-rank contradiction and direction contradiction → refutes; supports needs ≥2 distinctive keywords (stemmed both sides) and a superlative must name the claim's first-clause subject. Scoring formula, thresholds, D≥2, and dataset labels untouched. Live re-run (Run A v2): **56.7% (34/60)**, firm accuracy 95.8% (was 82.8%), S↔R errors 0 (was 1), recall Refuted 8.3% (was 4.2%), Insufficient 91.7% (was 66.7%); honest cost: abstain 60.0% (was 51.7%), Supported recall 87.5% (was 95.8%) — precision over recall, 3 honest regressions (EN-04, ID-19, ID-22: secondaries correctly neutral, primary alone cannot reach M≥1.5). 5 claims fixed (EN-13, EN-14, EN-29, ID-08, ID-20). No criterion changed pass/fail status (still 5/8). Baseline frozen in `evaluation_results_v1.json` + `EVALUATION_v1.md`; `EVALUATION.md` now carries a before/after comparison section generated by the script. Live retrieval drifted on 7 claims between runs (ID-27 fix predicted offline did not reproduce live). Tests 31/31, manifest 0 errors.

## Independent audit fixes — 2026-12-08 ~22:00 WIB

Independent audit (`AUDIT.md`, 8 Dec 2026 ~21:52 WIB): 0 CRITICAL, 2 MODERATE, 6 MINOR. All fixed, including F2 (resolved 9 Dec 2026 ~06:10 WIB, see below). Tests **37/37** (was 31/31).

- **F1 (MODERATE) — live quote verification in the browser, code fix (not wording):** `app.js` `checkClaim` no longer trusts the static `quote_verified` flag — the verifier now fetches each seed article live (`fetchArticleFullLive`: Action API extracts with `origin=*`, REST summary fallback — section quotes live beyond the lead, so the summary alone cannot verify them) and checks the quote as a substring with the shared verifier (`scoring.js` `verifyQuote`). A quote no longer verbatim is dropped as `quote_not_found`; a failed fetch falls back to the quote as pre-verified on 2026-12-08 (the flag is true for that date, re-verified by the audit) and the result says so honestly (`meta.verification`, UI label "quote verified live ✓" vs "quote pre-verified 2026-12-08"). Verified live: all 6 seeds, 12/12 quotes verify against real Wikipedia, verdicts unchanged (see the live run below). `main.js` renders the verification label + a note when not live.
- **F2 (MODERATE) — skill restore COMPLETED 9 Dec 2026 ~06:10 WIB (Abdi's explicit go-ahead "Lanjutkan", 9 Dec ~06:03 WIB, after the execution-risk check was explained in plain words):** the official repo was re-cloned (`cognizant-ai-labs/agentic-web`) and pinned at HEAD `7fe6586` — the exact commit verified 8 Dec evening and used to generate this site (note: the repo's HEAD has since moved to `84e1350`, so the pin matters). The skill was copied to the durable location `open-agentic-web-2026/agentify-website-skill/` (SKILL.md, references/, runtime/, scripts/, templates/, 2.4 MB). `build_network.mjs --check` run from the durable copy: **fact_check CLEAN (exit 0)** — all generated files up to date (fact_check.network.json, agent-mcp.json, .well-known/*, bridge/*). The `source_library --check` run reports 7 errors, but they are a checker limitation, not a project defect: `checkManifest` only reads `manifest.networks[0]`, and this manifest lists two networks (fact_check first) — confirmed by reading the checker source. Proof the files are current: a full rebuild into a temp dir reproduced `fact_check.network.json`, `agent-mcp.json`, `.well-known/*` byte-identically, and `source_library.network.json` byte-identically when built with a temp manifest listing source_library first (the earlier bridge diff was a temp-dir artifact — the temp dir lacked `bridge-actions.js`; with it present, `bridge/agent-manifest.json` is identical too). README's skill paths updated to the durable copy. Full suite still green: tests 37/37, validate_manifest 0 errors/warnings.
- **F3 (MINOR) — quote-drop metric relabelled:** `scripts/evaluate.mjs` now counts only pure `quote_not_found` (4/590 = 0.7%, was 6/590 = 1.0% including 2 `no_verifiable_quote` dataset notes, ID-28/ID-29). `evaluation_results.json` + `EVALUATION.md` (headline row + criterion 7) + README updated consistently. Status still PASS. Frozen `EVALUATION_v1.md`/`EVALUATION_v2.md` keep the old combined count as historical records.
- **F4 (MINOR):** README now says the §6 interoperability checks are "only partially covered by the local tests above — checks 2, 4, 5, 6, and 7 still need browser demonstration; browser checks pending".
- **F5 (MINOR) — one shared verifier:** `scoring.js` now exports `normalizeText` + `verifyQuote` (NFKC, curly quotes/dashes folded, whitespace, case). `site-actions.js`, `bridge/bridge-actions.js`, the in-browser verifier, and `scripts/evaluate.mjs` (its local `normalize` replaced) all use it. Tests prove curly-vs-straight quotes verify identically in the site action, the bridge action, and the engine.
- **F6 (MINOR):** `getHistory()` returns `[]` when the parsed localStorage value is not an array (was: TypeError from `h.unshift`/`h.splice`).
- **F7 (TRIVIAL):** percentile convention documented in `EVALUATION.md` and in the `evaluate.mjs` generator: index `floor(p·n)` on sorted latencies (p50 = index 30 of 60, p95 = index 57 of 60).
- **F8 (TRIVIAL):** public-file count re-counted: **78/78 HTTP 200** (was 24/24 at phase 3, before EVALUATION*/evaluation_results*/AUDIT files) — verified 8 Dec 2026 ~22:06 WIB with a plain static server (the skill's `serve_site.mjs` was unavailable, see F2).

### Live verification run (F1) — 8 Dec 2026 ~22:05 WIB
Temp script (not in the repo) ran `checkClaim` for all 6 seeds against real Wikipedia: **6/6 seeds — verdict matches dataset label AND all 12 quotes verified live** (EN-03 Supported, ID-01 Supported, EN-02 Refuted, ID-02 Refuted, EN-13 Insufficient, ID-14 Insufficient; `meta.verification: live`, 0 dropped items).

## Retrieval v3 — 2026-12-08 ~21:47 WIB

One principled change, per EVALUATION_PLAN.md §2/§4 (one change per iteration, same dataset): EXPAND SECONDARY RETRIEVAL. Stance heuristic v2, scoring formula, thresholds, and dataset labels untouched. Changes in `scripts/evaluate.mjs`: (1) third search query — the claim's distinctive keywords joined (general, EN+ID); (2) per article, top-3 sentences by keyword overlap considered, the stance-bearing one kept (a stance-bearing sentence beats a neutral one, overlap breaks ties) — needed because scoring dedups by URL, so one article contributes exactly one item; (3) langlinks counterpart fetched as a regular secondary source, not only as fallback (sentence picked by overlap with the counterpart title's words, stance by the same heuristic in that language). Baseline v2 frozen in `evaluation_results_v2.json` + `EVALUATION_v2.md`; the script's comparison section now reads the latest frozen baseline.

Live re-run (Run A v3): **61.7% (37/60, was 56.7%)**, abstain **51.7% (was 60.0%)** — accuracy up AND abstain improved, so the change is kept per the agreed rule. Firm accuracy 93.1% (27/29, was 95.8%), S↔R errors 0, recall Supported 95.8% (was 87.5%) / Refuted 16.7% (was 8.3%) / Insufficient 83.3% (was 91.7%), EN 60.0% / ID 63.3% (was 53.3%), p95 latency 13.7 s (was 10.2 s, still ≤30 s), conf bucket 85–100 at 94.1% (16/17). **Run B (oracle stance) 98.3% (59/60, was 93.3%)** — retrieval itself is much better: secondary item on 59/60 claims (was 54/60), 0 claims with 0 items, only 2 with 1 item (was 5); only EN-17 still wrong even with oracle stance (single item). 5 claims fixed (EN-12, ID-05, ID-19, ID-22, ID-27), 2 regressions: ID-14 (Insufficient → wrongly Supported — a false firm verdict from the expanded retrieval, the cost to watch) and EN-25 (Supported → abstain). Cause groups: stance_heuristic still 22, single_source D=1 down to 1 (was 4) — the retrieval gap is nearly closed; what remains is stance, i.e. the LLM Verifier's job. No criterion changed pass/fail status (still 5/8). Note: the keyword query also surfaces off-topic articles (e.g. "Rossa", "Madonna" for a coffee claim) — all dropped by the overlap filter, but dropped articles can be re-fetched by a later query (dedup only covers kept candidates), which costs latency; a future iteration could dedup dropped titles too. Tests 31/31, manifest 0 errors.
