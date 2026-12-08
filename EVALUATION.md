# Verdictly — Evaluation on the 60-claim dataset

**Evaluated:** 2026-12-08 · **Dataset:** Veriklaim claims v1.0.0 — 60 claims (30 EN + 30 ID; 24 Supported / 24 Refuted / 12 Insufficient evidence) · **Engine:** deterministic scoring v1 (pre-calibration) · **Thresholds: UNCHANGED by this evaluation.**

Raw per-claim results: `evaluation_results.json` (same run). Re-run: `node scripts/evaluate.mjs` (live Wikipedia retrieval; results vary if articles change).

## Method (what was actually measured)

The full Verdictly pipeline needs an LLM for the Retriever/Verifier/Critic stance judgement (assistant, BYOK). This run measures everything around it, deterministically, with live Wikipedia retrieval — no LLM calls (0), no guessed results:

1. **Retriever (live):** for each claim, the dataset's verified evidence article is fetched live (Action API `extracts`, REST summary as fallback); second sources are retrieved by live Wikipedia search with TWO queries — the evidence article's title (topical) and the claim text itself (propositional) — top distinct articles fetched (REST summary), best-matching sentence by claim-keyword overlap, top 2 kept; if still fewer than 2 usable items, the same topic in the other language is fetched via `langlinks`.
2. **Verifier (live, verbatim):** the decisive quote from `evidence_note` is checked against the live article text — fragments split on `...` ellipses must all appear in order, after punctuation normalisation (curly quotes/dashes/whitespace/case). A quote that fails is dropped as `quote_not_found`; notes with no quotable fragment (ID-28, ID-29 — the evidence is an *absence* in the article) are dropped as `no_verifiable_quote`.
3. **Stance — the documented substitution:** the primary (dataset-verified) item's stance is taken from the human-verified dataset label (Supported → supports, Refuted → refutes, Insufficient → neutral). This substitutes for the LLM Verifier's stance judgement. Secondary items' stances come from a documented deterministic heuristic on the retrieved sentence: negation/myth markers (`not`, `never`, `false`, `myth`, `did not`, `no evidence`, `tidak`, `bukan`, `belum`, `mitos`, …) → refutes; a sentence that only repeats the topic (no claim keyword beyond the article-title words) carries no stance → neutral; otherwise supports. No label is used for secondary items.
4. **Scoring:** `scoring.js` (v1 thresholds: ratio ≥ 0.70 / ≤ 0.30, M ≥ 1.5, D ≥ 2 for firm verdicts; M < 0.5 → Insufficient).
5. **Run A (primary):** as above. **Run B (diagnostic, oracle stance):** the same retrieved items with every stance replaced by the label-implied stance — the upper bound of retrieval + scoring with perfect stance. It isolates threshold/calibration errors from stance errors.

**What this does NOT measure:** stance classification quality (the LLM Verifier's job) — Run A sidesteps it for the primary item and uses a crude heuristic for secondary items. The numbers below are therefore a *deterministic-pipeline* baseline, not the accuracy of the full LLM-assisted system. Do not quote them as "Verdictly accuracy" without this caveat.

## Headline results — Run A (deterministic pipeline)

| Metric | Result |
|---|---|
| Overall accuracy | **32/60 = 53.3%** |
| Firm-verdict accuracy (only claims given a firm verdict) | 24/29 = 82.8% |
| Supported↔Refuted errors | 1 (1.7% of all claims) |
| Abstain rate ("Not enough evidence") | 31/60 = 51.7% |
| Recall — Supported / Refuted / Insufficient | 95.8% / 4.2% / 66.7% |
| Accuracy EN / ID | 53.3% (16/30) / 53.3% (16/30) |
| Latency per claim (mean / p50 / p95 / max) | 5.1s / 5.0s / 7.9s / 9.7s |
| Retrieval coverage | 54/60 primary quotes verified live · 54/60 claims got a usable 2nd item · 1 claims with 0 items · 5 with 1 item |
| Items dropped for quote_not_found | 6 of 395 candidates (1.5%) |

### Confusion matrix — Run A (overall)

| True \ Pred | Supported | Refuted | Insufficient |
|---|---|---|---|
| **Supported** | 23 | 0 | 1 |
| **Refuted** | 1 | 1 | 22 |
| **Insufficient evidence** | 4 | 0 | 8 |

### Confusion matrix — Run A (English, n=30)

| True \ Pred | Supported | Refuted | Insufficient |
|---|---|---|---|
| **Supported** | 12 | 0 | 0 |
| **Refuted** | 0 | 1 | 11 |
| **Insufficient evidence** | 3 | 0 | 3 |

### Confusion matrix — Run A (Indonesian, n=30)

| True \ Pred | Supported | Refuted | Insufficient |
|---|---|---|---|
| **Supported** | 11 | 0 | 1 |
| **Refuted** | 1 | 0 | 11 |
| **Insufficient evidence** | 1 | 0 | 5 |

### Confidence calibration — Run A (firm verdicts only)

| Bucket | n | Accuracy | Mean confidence in bucket |
|---|---|---|---|
| 50-69 | 0 | n/a | — |
| 70-84 | 10 | 50.0% | — |
| 85-100 | 19 | 100.0% | — |

## Run B — oracle stance (diagnostic upper bound)

Same retrieved items, all stances from the human-verified labels. If Run B is much better than Run A, the bottleneck is stance (the LLM's job); if Run B is also weak, the bottleneck is retrieval/thresholds.

| Metric | Run B | Run A (for comparison) |
|---|---|---|
| Overall accuracy | **56/60 = 93.3%** | 53.3% |
| Firm-verdict accuracy | 100.0% (44/44) | 82.8% |
| Supported↔Refuted errors | 0 (0.0%) | 1 (1.7%) |
| Abstain rate | 26.7% | 51.7% |
| Accuracy EN / ID | 90.0% / 96.7% | 53.3% / 53.3% |

### Confusion matrix — Run B (overall)

| True \ Pred | Supported | Refuted | Insufficient |
|---|---|---|---|
| **Supported** | 24 | 0 | 0 |
| **Refuted** | 0 | 20 | 4 |
| **Insufficient evidence** | 0 | 0 | 12 |

## Pass / fail vs EVALUATION_PLAN.md §5 criteria (Run A, n=60)

The plan's criteria were written for the 100-claim v2 dataset with the full LLM pipeline; applied here to n=60 with the deterministic pipeline, as an honest baseline.

| Criterion | Run A | Verdict |
|---|---|---|
| 1. Overall accuracy ≥ 70% | 53.3% | ❌ FAIL |
| 2. Firm-verdict accuracy ≥ 80% | 82.8% | ✅ PASS |
| 3. Supported↔Refuted errors ≤ 5% of total | 1 (1.7%) | ✅ PASS |
| 4. Abstain rate 10–30% | 51.7% | ❌ FAIL |
| 5. Per-language accuracy ≥ 65% (EN and ID) | EN 53.3% · ID 53.3% | ❌ FAIL |
| 6. Latency p95 ≤ 30 s | 7.9 s | ✅ PASS |
| 7. Items dropped for quote_not_found ≤ 20% of candidates | 6 of 395 (1.5%) | ✅ PASS |
| 8. Confidence bucket 85–100 accuracy ≥ 80% | 100.0% (n=19) | ✅ PASS |

## Error analysis — Run A (28 wrong of 60)

Cause groups: **retrieval_empty** (no usable item at all) · **single_source D=1** (only one item — the engine can never give a firm verdict) · **stance_heuristic** (Run B gets it right, so the secondary item's heuristic stance was wrong) · **threshold/evidence** (wrong even with oracle stance — the retrieved evidence or the v1 thresholds are the problem).

- **stance_heuristic (secondary item stance wrong)**: 24
- **single_source D=1 (cannot reach a firm verdict)**: 4

| Claim | Label | Pred (A) | Pred (B) | S/R/M/D (A) | Items | Cause |
|---|---|---|---|---|---|---|
| EN-02 (en) | Refuted | Insufficient evidence | Refuted | 0.63/1/1.63/2 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-06 (en) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| EN-08 (en) | Refuted | Insufficient evidence | Refuted | 0.87/1/1.87/2 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-10 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-12 (en) | Refuted | Insufficient evidence | Refuted | 1.87/1/2.87/3 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-13 (en) | Insufficient evidence | Supported | Insufficient evidence | 1.54/0/1.54/2 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-14 (en) | Insufficient evidence | Supported | Insufficient evidence | 1.56/0/1.56/2 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-02 (id) | Refuted | Supported | Refuted | 1.63/0/1.63/2 | 2 | stance_heuristic (secondary item stance wrong) |
| ID-04 (id) | Refuted | Insufficient evidence | Refuted | 1.87/1/2.87/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-05 (id) | Supported | Insufficient evidence | Supported | 1.77/1/2.77/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-06 (id) | Refuted | Insufficient evidence | Refuted | 1.64/1/2.64/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-07 (id) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 2 | stance_heuristic (secondary item stance wrong) |
| ID-08 (id) | Refuted | Insufficient evidence | Refuted | 1.77/1/2.77/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-09 (id) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| ID-15 (id) | Insufficient evidence | Supported | Insufficient evidence | 1.87/0/1.87/2 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-17 (en) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| EN-18 (en) | Refuted | Insufficient evidence | Refuted | 1.64/1/2.64/3 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-19 (en) | Refuted | Insufficient evidence | Refuted | 0.87/1/1.87/2 | 2 | stance_heuristic (secondary item stance wrong) |
| EN-21 (en) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| EN-24 (en) | Refuted | Insufficient evidence | Refuted | 1.4/1/2.4/3 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-27 (en) | Refuted | Insufficient evidence | Refuted | 0.63/1/1.63/2 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-29 (en) | Insufficient evidence | Supported | Insufficient evidence | 1.64/0/1.64/2 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-20 (id) | Refuted | Insufficient evidence | Refuted | 1.77/1/2.77/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-21 (id) | Refuted | Insufficient evidence | Refuted | 1.77/1/2.77/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-23 (id) | Refuted | Insufficient evidence | Refuted | 1.64/1/2.64/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-25 (id) | Refuted | Insufficient evidence | Refuted | 0.87/1/1.87/2 | 2 | stance_heuristic (secondary item stance wrong) |
| ID-26 (id) | Refuted | Insufficient evidence | Refuted | 1.64/1/2.64/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-27 (id) | Refuted | Insufficient evidence | Refuted | 1.5/1/2.5/3 | 3 | stance_heuristic (secondary item stance wrong) |

### Wrong even with oracle stance — Run B (4 of 60)

| Claim | Label | Pred (B) | S/R/M/D (B) | Items | Note |
|---|---|---|---|---|---|
| EN-06 (en) | Refuted | Insufficient evidence | 0/1/1/1 | 1 | fewer than 2 usable items — retrieval gap, not a threshold problem |
| ID-09 (id) | Refuted | Insufficient evidence | 0/1/1/1 | 1 | fewer than 2 usable items — retrieval gap, not a threshold problem |
| EN-17 (en) | Refuted | Insufficient evidence | 0/1/1/1 | 1 | fewer than 2 usable items — retrieval gap, not a threshold problem |
| EN-21 (en) | Refuted | Insufficient evidence | 0/1/1/1 | 1 | fewer than 2 usable items — retrieval gap, not a threshold problem |

## Retrieval detail

- Primary quotes present in dataset notes: 58/60 (ID-28, ID-29 have no quotable fragment; EN-24 uses double quotes).
- Primary article fetch failed: 0/60. Primary quote not found in the live article: 4/60 (article text changed since 7 Dec verification, or the quote spans sections the extracts endpoint trimmed).
- Claims that got a usable second item from live search/langlinks: 54/60.
- Claims with 0 usable items: 1; with exactly 1 item (forced abstain on firm labels): 5.

## Limitations (read before quoting any number)

- **No LLM was involved.** Stance for the primary item comes from the human-verified label, not from a Verifier agent reading the article. The numbers measure retrieval + verbatim quote verification + scoring — not the full assistant pipeline that judges will use (BYOK).
- **The secondary-item stance heuristic is crude.** Negation matching misfires on sentences like "X is the largest, not the second largest" (contains "not" but supports the claim) and on hedged leads. Most Run A errors trace to it (see cause groups).
- **v1 dataset has one evidence URL per claim.** D ≥ 2 depends entirely on live search finding a second article on the same topic; for obscure topics it often does not, forcing abstention.
- **Live articles change.** Quotes verified on 7 Dec may drift; a re-run on another day can differ. ID-17 (Jakarta capital) is explicitly politically fluid — re-check before the January evaluation.
- **n=60, not 100.** The plan's criteria assume the v2 100-claim set; this is a baseline on v1.

## Thresholds

**No threshold was changed.** v1 thresholds (ratio ≥ 0.70 / ≤ 0.30, M ≥ 1.5, D ≥ 2, M < 0.5) stay as they are. Any future change needs evaluation data + a written reason + before/after accuracy, recorded in EVALUATION_LOG.md (see EVALUATION_PLAN.md §4).

## Per-claim results (Run A verdict vs label)

| ID | Lang | Label | Pred A | Conf A | Pred B | S/R/M/D (A) | Items | Latency |
|---|---|---|---|---|---|---|---|---|
| EN-01 | en | Supported | Supported | 96% | Supported | 2.74/0/2.74/3 | 3 | 3.7s |
| EN-02 | en | Refuted | Insufficient evidence | — | Refuted | 0.63/1/1.63/2 | 3 | 2.6s |
| EN-03 | en | Supported | Supported | 70% | Supported | 1.87/0.69/2.56/3 | 3 | 3.5s |
| EN-04 | en | Refuted | Refuted | 94% | Refuted | 0/2.64/2.64/3 | 3 | 3.9s |
| EN-05 | en | Supported | Supported | 92% | Supported | 2.5/0/2.5/3 | 3 | 5.0s |
| EN-06 | en | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 4.1s |
| EN-07 | en | Supported | Supported | 94% | Supported | 2.64/0/2.64/3 | 3 | 4.5s |
| EN-08 | en | Refuted | Insufficient evidence | — | Refuted | 0.87/1/1.87/2 | 3 | 5.8s |
| EN-09 | en | Supported | Supported | 94% | Supported | 2.64/0/2.64/3 | 3 | 3.0s |
| EN-10 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 5.0s |
| EN-11 | en | Supported | Supported | 94% | Supported | 2.64/0/2.64/3 | 3 | 3.9s |
| EN-12 | en | Refuted | Insufficient evidence | — | Refuted | 1.87/1/2.87/3 | 3 | 5.2s |
| EN-13 | en | Insufficient evidence | Supported | 76% | Insufficient evidence | 1.54/0/1.54/2 | 3 | 1.7s |
| EN-14 | en | Insufficient evidence | Supported | 76% | Insufficient evidence | 1.56/0/1.56/2 | 3 | 4.7s |
| EN-15 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 3 | 4.2s |
| ID-01 | id | Supported | Supported | 94% | Supported | 2.64/0/2.64/3 | 3 | 6.8s |
| ID-02 | id | Refuted | Supported | 77% | Refuted | 1.63/0/1.63/2 | 2 | 3.7s |
| ID-03 | id | Supported | Supported | 92% | Supported | 2.5/0/2.5/3 | 3 | 5.8s |
| ID-04 | id | Refuted | Insufficient evidence | — | Refuted | 1.87/1/2.87/3 | 3 | 7.9s |
| ID-05 | id | Supported | Insufficient evidence | — | Supported | 1.77/1/2.77/3 | 3 | 6.6s |
| ID-06 | id | Refuted | Insufficient evidence | — | Refuted | 1.64/1/2.64/3 | 3 | 4.3s |
| ID-07 | id | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 2 | 5.1s |
| ID-08 | id | Refuted | Insufficient evidence | — | Refuted | 1.77/1/2.77/3 | 3 | 6.6s |
| ID-09 | id | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 8.0s |
| ID-10 | id | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 2 | 5.5s |
| ID-11 | id | Supported | Supported | 96% | Supported | 2.74/0/2.74/3 | 3 | 5.0s |
| ID-12 | id | Supported | Supported | 94% | Supported | 2.64/0/2.64/3 | 3 | 6.6s |
| ID-13 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0.69/0/0.69/1 | 2 | 7.7s |
| ID-14 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 1/0/1/1 | 3 | 5.0s |
| ID-15 | id | Insufficient evidence | Supported | 81% | Insufficient evidence | 1.87/0/1.87/2 | 3 | 5.5s |
| EN-16 | en | Supported | Supported | 80% | Supported | 1.77/0/1.77/2 | 2 | 6.2s |
| EN-17 | en | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 9.7s |
| EN-18 | en | Refuted | Insufficient evidence | — | Refuted | 1.64/1/2.64/3 | 3 | 3.9s |
| EN-19 | en | Refuted | Insufficient evidence | — | Refuted | 0.87/1/1.87/2 | 2 | 5.3s |
| EN-20 | en | Supported | Supported | 91% | Supported | 2.46/0/2.46/3 | 3 | 4.6s |
| EN-21 | en | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 7.0s |
| EN-22 | en | Supported | Supported | 98% | Supported | 2.87/0/2.87/3 | 3 | 5.3s |
| EN-23 | en | Supported | Supported | 92% | Supported | 2.54/0/2.54/3 | 3 | 4.7s |
| EN-24 | en | Refuted | Insufficient evidence | — | Refuted | 1.4/1/2.4/3 | 3 | 4.2s |
| EN-25 | en | Supported | Supported | 96% | Supported | 2.77/0/2.77/3 | 3 | 4.5s |
| EN-26 | en | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 3 | 6.3s |
| EN-27 | en | Refuted | Insufficient evidence | — | Refuted | 0.63/1/1.63/2 | 3 | 5.5s |
| EN-28 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 1.4/0/1.4/2 | 2 | 6.3s |
| EN-29 | en | Insufficient evidence | Supported | 77% | Insufficient evidence | 1.64/0/1.64/2 | 3 | 4.3s |
| EN-30 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 1 | 5.2s |
| ID-16 | id | Supported | Supported | 98% | Supported | 2.87/0/2.87/3 | 3 | 2.5s |
| ID-17 | id | Supported | Supported | 98% | Supported | 2.87/0/2.87/3 | 3 | 6.0s |
| ID-18 | id | Supported | Supported | 91% | Supported | 2.46/0/2.46/3 | 3 | 4.5s |
| ID-19 | id | Supported | Supported | 98% | Supported | 2.87/0/2.87/3 | 3 | 5.0s |
| ID-20 | id | Refuted | Insufficient evidence | — | Refuted | 1.77/1/2.77/3 | 3 | 5.0s |
| ID-21 | id | Refuted | Insufficient evidence | — | Refuted | 1.77/1/2.77/3 | 3 | 5.0s |
| ID-22 | id | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 3 | 5.8s |
| ID-23 | id | Refuted | Insufficient evidence | — | Refuted | 1.64/1/2.64/3 | 3 | 5.9s |
| ID-24 | id | Supported | Supported | 96% | Supported | 2.74/0/2.74/3 | 3 | 5.9s |
| ID-25 | id | Refuted | Insufficient evidence | — | Refuted | 0.87/1/1.87/2 | 2 | 5.7s |
| ID-26 | id | Refuted | Insufficient evidence | — | Refuted | 1.64/1/2.64/3 | 3 | 2.5s |
| ID-27 | id | Refuted | Insufficient evidence | — | Refuted | 1.5/1/2.5/3 | 3 | 4.2s |
| ID-28 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 2 | 2.7s |
| ID-29 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 0 | 6.0s |
| ID-30 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0.77/0/0.77/1 | 3 | 4.0s |
