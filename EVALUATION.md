# Verdictly — Evaluation on the 60-claim dataset

**Evaluated:** 2026-12-08 · **Dataset:** Veriklaim claims v1.0.0 — 60 claims (30 EN + 30 ID; 24 Supported / 24 Refuted / 12 Insufficient evidence) · **Engine:** deterministic scoring v1 (pre-calibration) · **Thresholds: UNCHANGED by this evaluation.**

Raw per-claim results: `evaluation_results.json` (same run). Re-run: `node scripts/evaluate.mjs` (live Wikipedia retrieval; results vary if articles change).

## Method (what was actually measured)

The full Verdictly pipeline needs an LLM for the Retriever/Verifier/Critic stance judgement (assistant, BYOK). This run measures everything around it, deterministically, with live Wikipedia retrieval — no LLM calls (0), no guessed results:

1. **Retriever (live):** for each claim, the dataset's verified evidence article is fetched live (Action API `extracts`, REST summary as fallback); second sources are retrieved by live Wikipedia search with TWO queries — the evidence article's title (topical) and the claim text itself (propositional) — top distinct articles fetched (REST summary), best-matching sentence by claim-keyword overlap, top 2 kept; if still fewer than 2 usable items, the same topic in the other language is fetched via `langlinks`.
2. **Verifier (live, verbatim):** the decisive quote from `evidence_note` is checked against the live article text — fragments split on `...` ellipses must all appear in order, after punctuation normalisation (curly quotes/dashes/whitespace/case). A quote that fails is dropped as `quote_not_found`; notes with no quotable fragment (ID-28, ID-29 — the evidence is an *absence* in the article) are dropped as `no_verifiable_quote`.
3. **Stance — the documented substitution:** the primary (dataset-verified) item's stance is taken from the human-verified dataset label (Supported → supports, Refuted → refutes, Insufficient → neutral). This substitutes for the LLM Verifier's stance judgement. Secondary items' stances come from the documented deterministic heuristic v2 on the retrieved sentence, ordered rules: fiction/media work → neutral; myth/conspiracy frame + attribution → inversion (framed content is false); scoped negation, ordinal-rank contradiction, and direction contradiction → refutes; supports needs ≥ 2 distinctive claim keywords (stemmed both sides) and a superlative assertion must name the claim's subject — otherwise neutral. No label is used for secondary items.
4. **Scoring:** `scoring.js` (v1 thresholds: ratio ≥ 0.70 / ≤ 0.30, M ≥ 1.5, D ≥ 2 for firm verdicts; M < 0.5 → Insufficient).
5. **Run A (primary):** as above. **Run B (diagnostic, oracle stance):** the same retrieved items with every stance replaced by the label-implied stance — the upper bound of retrieval + scoring with perfect stance. It isolates threshold/calibration errors from stance errors.

**What this does NOT measure:** stance classification quality (the LLM Verifier's job) — Run A sidesteps it for the primary item and uses a crude heuristic for secondary items. The numbers below are therefore a *deterministic-pipeline* baseline, not the accuracy of the full LLM-assisted system. Do not quote them as "Verdictly accuracy" without this caveat.

## Headline results — Run A (deterministic pipeline)

| Metric | Result |
|---|---|
| Overall accuracy | **34/60 = 56.7%** |
| Firm-verdict accuracy (only claims given a firm verdict) | 23/24 = 95.8% |
| Supported↔Refuted errors | 0 (0.0% of all claims) |
| Abstain rate ("Not enough evidence") | 36/60 = 60.0% |
| Recall — Supported / Refuted / Insufficient | 87.5% / 8.3% / 91.7% |
| Accuracy EN / ID | 60.0% (18/30) / 53.3% (16/30) |
| Latency per claim (mean / p50 / p95 / max) | 7.7s / 7.7s / 10.2s / 12.3s |
| Retrieval coverage | 54/60 primary quotes verified live · 54/60 claims got a usable 2nd item · 1 claims with 0 items · 5 with 1 item |
| Items dropped for quote_not_found | 6 of 387 candidates (1.6%) |

### Confusion matrix — Run A (overall)

| True \ Pred | Supported | Refuted | Insufficient |
|---|---|---|---|
| **Supported** | 21 | 0 | 3 |
| **Refuted** | 0 | 2 | 22 |
| **Insufficient evidence** | 1 | 0 | 11 |

### Confusion matrix — Run A (English, n=30)

| True \ Pred | Supported | Refuted | Insufficient |
|---|---|---|---|
| **Supported** | 12 | 0 | 0 |
| **Refuted** | 0 | 0 | 12 |
| **Insufficient evidence** | 0 | 0 | 6 |

### Confusion matrix — Run A (Indonesian, n=30)

| True \ Pred | Supported | Refuted | Insufficient |
|---|---|---|---|
| **Supported** | 9 | 0 | 3 |
| **Refuted** | 0 | 2 | 10 |
| **Insufficient evidence** | 1 | 0 | 5 |

### Confidence calibration — Run A (firm verdicts only)

| Bucket | n | Accuracy | Mean confidence in bucket |
|---|---|---|---|
| 50-69 | 0 | n/a | — |
| 70-84 | 13 | 92.3% | — |
| 85-100 | 11 | 100.0% | — |

## Run B — oracle stance (diagnostic upper bound)

Same retrieved items, all stances from the human-verified labels. If Run B is much better than Run A, the bottleneck is stance (the LLM's job); if Run B is also weak, the bottleneck is retrieval/thresholds.

| Metric | Run B | Run A (for comparison) |
|---|---|---|
| Overall accuracy | **56/60 = 93.3%** | 56.7% |
| Firm-verdict accuracy | 100.0% (44/44) | 95.8% |
| Supported↔Refuted errors | 0 (0.0%) | 0 (0.0%) |
| Abstain rate | 26.7% | 60.0% |
| Accuracy EN / ID | 90.0% / 96.7% | 60.0% / 53.3% |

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
| 1. Overall accuracy ≥ 70% | 56.7% | ❌ FAIL |
| 2. Firm-verdict accuracy ≥ 80% | 95.8% | ✅ PASS |
| 3. Supported↔Refuted errors ≤ 5% of total | 0 (0.0%) | ✅ PASS |
| 4. Abstain rate 10–30% | 60.0% | ❌ FAIL |
| 5. Per-language accuracy ≥ 65% (EN and ID) | EN 60.0% · ID 53.3% | ❌ FAIL |
| 6. Latency p95 ≤ 30 s | 10.2 s | ✅ PASS |
| 7. Items dropped for quote_not_found ≤ 20% of candidates | 6 of 387 (1.6%) | ✅ PASS |
| 8. Confidence bucket 85–100 accuracy ≥ 80% | 100.0% (n=11) | ✅ PASS |

## Baseline comparison — Run A v1 (frozen 2026-12-08) vs this run

Run A v1 used the v1 stance heuristic (negation markers -> refutes, otherwise supports on any distinctive keyword). This run uses heuristic v2. Same dataset, same scoring formula and thresholds — only the stance heuristic changed, so the difference isolates the heuristic's effect (live retrieval can still shift a few items between runs).

| Metric | Run A v1 | This run | Change |
|---|---|---|---|
| Overall accuracy | 32/60 = 53.3% | 34/60 = 56.7% | +3.3 pts |
| Firm-verdict accuracy | 82.8% (24/29) | 95.8% (23/24) | +13.1 pts |
| Supported↔Refuted errors | 1 | 0 | -1 |
| Abstain rate | 51.7% | 60.0% | +8.3 pts |
| Recall Supported / Refuted / Insufficient | 95.8% / 4.2% / 66.7% | 87.5% / 8.3% / 91.7% | -8.3 pts / +4.2 pts / +25.0 pts |
| Accuracy EN / ID | 53.3% / 53.3% | 60.0% / 53.3% | +6.7 pts / +0.0 pts |

No criterion changed its pass/fail status vs v1.

## Error analysis — Run A (26 wrong of 60)

Cause groups: **retrieval_empty** (no usable item at all) · **single_source D=1** (only one item — the engine can never give a firm verdict) · **stance_heuristic** (Run B gets it right, so the secondary item's heuristic stance was wrong) · **threshold/evidence** (wrong even with oracle stance — the retrieved evidence or the v1 thresholds are the problem).

- **stance_heuristic (secondary item stance wrong)**: 22
- **single_source D=1 (cannot reach a firm verdict)**: 4

| Claim | Label | Pred (A) | Pred (B) | S/R/M/D (A) | Items | Cause |
|---|---|---|---|---|---|---|
| EN-02 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-04 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-06 (en) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| EN-08 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-10 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-12 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-02 (id) | Refuted | Insufficient evidence | Refuted | 0.63/1/1.63/2 | 2 | stance_heuristic (secondary item stance wrong) |
| ID-04 (id) | Refuted | Insufficient evidence | Refuted | 1/1.87/2.87/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-05 (id) | Supported | Insufficient evidence | Supported | 1/0/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-06 (id) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-07 (id) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-09 (id) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| ID-15 (id) | Insufficient evidence | Supported | Insufficient evidence | 1.87/0/1.87/2 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-17 (en) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| EN-18 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-19 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 2 | stance_heuristic (secondary item stance wrong) |
| EN-21 (en) | Refuted | Insufficient evidence | Insufficient evidence | 0/1/1/1 | 1 | single_source D=1 (cannot reach a firm verdict) |
| EN-24 (en) | Refuted | Insufficient evidence | Refuted | 1.5/1/2.5/3 | 3 | stance_heuristic (secondary item stance wrong) |
| EN-27 (en) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-19 (id) | Supported | Insufficient evidence | Supported | 1/0/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-21 (id) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-22 (id) | Supported | Insufficient evidence | Supported | 1/0/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-23 (id) | Refuted | Insufficient evidence | Refuted | 1.64/1/2.64/3 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-25 (id) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 2 | stance_heuristic (secondary item stance wrong) |
| ID-26 (id) | Refuted | Insufficient evidence | Refuted | 0/1/1/1 | 3 | stance_heuristic (secondary item stance wrong) |
| ID-27 (id) | Refuted | Insufficient evidence | Refuted | 1/1.63/2.63/3 | 3 | stance_heuristic (secondary item stance wrong) |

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
- **The secondary-item stance heuristic (v2) is still a heuristic, not understanding.** It fixes the v1 failure mode (topic-only sentences defaulting to "supports") with ordered general rules, but it cannot read meaning: a superlative about another entity is only caught when the sentence fails to name the claim's subject, an ordinal-rank contradiction can misfire when the ranked entity differs from the claim's subject, and genuinely refuting evidence phrased without negation, ordinals, or direction words is missed (it becomes neutral, and the claim abstains). Most Run A errors still trace to it (see cause groups) — the full system relies on the LLM Verifier for stance.
- **v1 dataset has one evidence URL per claim.** D ≥ 2 depends entirely on live search finding a second article on the same topic; for obscure topics it often does not, forcing abstention.
- **Live articles change.** Quotes verified on 7 Dec may drift; a re-run on another day can differ. ID-17 (Jakarta capital) is explicitly politically fluid — re-check before the January evaluation.
- **n=60, not 100.** The plan's criteria assume the v2 100-claim set; this is a baseline on v1.

## Thresholds

**No threshold was changed.** v1 thresholds (ratio ≥ 0.70 / ≤ 0.30, M ≥ 1.5, D ≥ 2, M < 0.5) stay as they are. Any future change needs evaluation data + a written reason + before/after accuracy, recorded in EVALUATION_LOG.md (see EVALUATION_PLAN.md §4).

## Per-claim results (Run A verdict vs label)

| ID | Lang | Label | Pred A | Conf A | Pred B | S/R/M/D (A) | Items | Latency |
|---|---|---|---|---|---|---|---|---|
| EN-01 | en | Supported | Supported | 92% | Supported | 2.5/0/2.5/3 | 3 | 12.3s |
| EN-02 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 6.6s |
| EN-03 | en | Supported | Supported | 93% | Supported | 2.56/0/2.56/3 | 3 | 7.5s |
| EN-04 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 7.5s |
| EN-05 | en | Supported | Supported | 92% | Supported | 2.5/0/2.5/3 | 3 | 9.7s |
| EN-06 | en | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 8.4s |
| EN-07 | en | Supported | Supported | 80% | Supported | 1.77/0/1.77/2 | 3 | 9.5s |
| EN-08 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 10.9s |
| EN-09 | en | Supported | Supported | 93% | Supported | 2.56/0/2.56/3 | 3 | 7.6s |
| EN-10 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 10.2s |
| EN-11 | en | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 2 | 7.0s |
| EN-12 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 9.7s |
| EN-13 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0.77/0/0.77/1 | 3 | 7.1s |
| EN-14 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 3 | 8.3s |
| EN-15 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 3 | 8.0s |
| ID-01 | id | Supported | Supported | 93% | Supported | 2.56/0/2.56/3 | 3 | 7.3s |
| ID-02 | id | Refuted | Insufficient evidence | — | Refuted | 0.63/1/1.63/2 | 2 | 5.6s |
| ID-03 | id | Supported | Supported | 92% | Supported | 2.5/0/2.5/3 | 3 | 7.0s |
| ID-04 | id | Refuted | Insufficient evidence | — | Refuted | 1/1.87/2.87/3 | 3 | 7.5s |
| ID-05 | id | Supported | Insufficient evidence | — | Supported | 1/0/1/1 | 3 | 7.0s |
| ID-06 | id | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 4.9s |
| ID-07 | id | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 5.6s |
| ID-08 | id | Refuted | Refuted | 96% | Refuted | 0/2.77/2.77/3 | 3 | 7.7s |
| ID-09 | id | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 8.3s |
| ID-10 | id | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 2 | 6.5s |
| ID-11 | id | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 3 | 5.3s |
| ID-12 | id | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 3 | 5.7s |
| ID-13 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 2 | 7.7s |
| ID-14 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 1/0/1/1 | 3 | 6.2s |
| ID-15 | id | Insufficient evidence | Supported | 81% | Insufficient evidence | 1.87/0/1.87/2 | 3 | 7.5s |
| EN-16 | en | Supported | Supported | 80% | Supported | 1.77/0/1.77/2 | 2 | 9.1s |
| EN-17 | en | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 9.0s |
| EN-18 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 5.9s |
| EN-19 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 2 | 6.3s |
| EN-20 | en | Supported | Supported | 92% | Supported | 2.54/0/2.54/3 | 3 | 8.1s |
| EN-21 | en | Refuted | Insufficient evidence | — | Insufficient evidence | 0/1/1/1 | 1 | 9.8s |
| EN-22 | en | Supported | Supported | 83% | Supported | 2/0/2/2 | 3 | 8.8s |
| EN-23 | en | Supported | Supported | 80% | Supported | 1.77/0/1.77/2 | 3 | 8.1s |
| EN-24 | en | Refuted | Insufficient evidence | — | Refuted | 1.5/1/2.5/3 | 3 | 8.2s |
| EN-25 | en | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 3 | 6.9s |
| EN-26 | en | Supported | Supported | 92% | Supported | 2.5/0/2.5/3 | 3 | 8.2s |
| EN-27 | en | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 8.4s |
| EN-28 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 2 | 9.3s |
| EN-29 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 3 | 8.5s |
| EN-30 | en | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 1 | 8.6s |
| ID-16 | id | Supported | Supported | 81% | Supported | 1.87/0/1.87/2 | 3 | 6.3s |
| ID-17 | id | Supported | Supported | 98% | Supported | 2.87/0/2.87/3 | 3 | 9.1s |
| ID-18 | id | Supported | Supported | 80% | Supported | 1.77/0/1.77/2 | 3 | 5.0s |
| ID-19 | id | Supported | Insufficient evidence | — | Supported | 1/0/1/1 | 3 | 7.8s |
| ID-20 | id | Refuted | Refuted | 71% | Refuted | 0.77/2/2.77/3 | 3 | 9.6s |
| ID-21 | id | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 7.8s |
| ID-22 | id | Supported | Insufficient evidence | — | Supported | 1/0/1/1 | 3 | 6.7s |
| ID-23 | id | Refuted | Insufficient evidence | — | Refuted | 1.64/1/2.64/3 | 3 | 7.2s |
| ID-24 | id | Supported | Supported | 96% | Supported | 2.74/0/2.74/3 | 3 | 8.9s |
| ID-25 | id | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 2 | 8.6s |
| ID-26 | id | Refuted | Insufficient evidence | — | Refuted | 0/1/1/1 | 3 | 5.3s |
| ID-27 | id | Refuted | Insufficient evidence | — | Refuted | 1/1.63/2.63/3 | 3 | 7.4s |
| ID-28 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 2 | 5.0s |
| ID-29 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 0 | 10.0s |
| ID-30 | id | Insufficient evidence | Insufficient evidence | — | Insufficient evidence | 0/0/0/0 | 3 | 5.9s |
