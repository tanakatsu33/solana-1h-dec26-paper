# Development results

Competition: `u-bryanphan-solana-1h-bar-paper-00ada55c`.

The kit verified 43 files and re-derived 952 bars across seven symbols from 333,907 pool-state samples. Starting capital: 10,000 USDC. Used Node v22.18.0 from `~/workspace/tools/node22/bin/node`, `grade-local --driver process`, and the supplied dev dataset. Docker was unavailable. No transcript bundle was passed.

## Comparison

| Policy | Net PnL (USDC) | Filled trades | Symbols traded | Max drawdown | Fees (USDC) | Rejections |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Draft | -301.488406 | 18 | 4 | 3.014884% | 38.709251 | 0 |
| Revised | -301.488406 | 18 | 4 | 3.014884% | 38.709251 | 0 |
| Kit buy-and-hold | -869.338396 | 7 | 7 | 10.918309% | 19.139808 | 0 |

**Revised dev margin over buy-and-hold: +567.849990 USDC.** Both draft and revised meet the trading guardrails. Buy-and-hold is a baseline and exempt from entrant trade requirements. Absolute entry PnL remains negative. At twice the fee rate, entry PnL is -339.852925 USDC versus baseline -887.597637 USDC.

The grader's individual 90% net-PnL intervals are [-533.218435, -71.084616] USDC for the entry and [-1063.994675, -671.011659] USDC for buy-and-hold. They are not a paired margin interval and do not establish forward superiority.

## Self-review and revision

After the draft grade, re-read `main.ts` and applied two improvements with targeted edits:

1. Validate canonical u64 depth values and one/two-hop depth array shape before sizing. Malformed depth now resets indicators and latches held exits rather than risking a BigInt conversion failure. Zero depth remains valid but cannot fund an entry.
2. Group bars by appending in place, avoiding repeated array copying while retaining duplicate detection.

All prior strategy parameters were preserved, including the late six-bar aged-position exit. The revisions changed malformed-data handling but did not change any dev action.

## Determinism

Every grade ran the policy twice and reported L1 reproduction byte for byte. The final seven-test suite passed twice. Each synthetic replay independently launches two processes and compares exact stdout; the action-hash lists also matched between complete suite runs. TAP timing fields are not deterministic and are not entry output.

Coverage: hello/batch/reply sequencing, warmup and confirmation, zero-depth sizing, missing/duplicate/invalid/gapped bars, malformed depths, rejected-sale retry latching, cooldown, permanent drawdown halt, three-position ceiling, symbol ties, cash/weight budgets, two-hop impact, entry cutoff and falling-price inactivity. Synthetic account/fill fixtures test decisions, not full execution; the kit grader tests execution on dev data.

| Artifact | SHA256 |
| --- | --- |
| Draft and revised dev actions | `ccc8efde5b1744d559532636466573a06c45faef755ccb8c8b572a8e03e1664a` |
| Buy-and-hold dev actions | `338cec489c375d2022e25640418e342d2a2d7fc6d299ab38d45271bf4acf803e` |
| Draft local result | `06c3f52528e841a52da7189f7d13bc47cd293498ecb0b6226e885a5254c06a0d` |
| Revised local result | `b75295d8ffce3094f6903c5b24a78d6120f31e858c24abc309b98e188b6168df` |
| Buy-and-hold local result | `2409cd40339d0a8a3005378929cf85432ed2241556e2f0fc9536e0c30e53f3ba` |

Result hashes describe the snapshots at grading, before final documentation and Git publication. Snapshot/provenance metadata can change a result hash without changing action bytes. Generated `reports/` are ignored and not runtime dependencies or published deliverables.

## Limitations and provenance

- The final forward 72 hours remain unseen. This falling dev window rewards partial investment; a rising baseline may beat this strategy. No parameter sweep, block resampling or leave-one-symbol-out study was performed. Four traded symbols do not prove block robustness or independence.
- At least eight fills and drawdown <=25% are not guaranteed forward. Weak momentum, data gaps, illiquidity and rejected orders can prevent enough trades. Stops and the 18% halt operate at closes with next-open execution; they cannot bound gap losses or guarantee successful exits.
- The impact bound uses current depth, not unknown next-open liquidity. Three correlated positions can lose together. Entry cutoff deliberately limits late opportunities. Catch-up turnover adds fees.
- Indicators use deterministic IEEE-754 arithmetic; raw cash, caps and liquidity sizing use BigInt. Large raw prices can lose floating-point precision.
- Process grading is unisolated and records no image digest. Local Node v22.18.0 differs from server grader Node v26.13.1 and pinned entry Node v22.23.4; local result hashes are not server hash predictions.
- With no transcript bundle the local grader reports no prize eligibility. This build does not establish transcript-gate compliance or paid eligibility. The owner must bundle the actual recorded build and parent sessions, validate the run record, and run the kit's checks before any eventual submission. A discovery-only bundle dry-run found two recorded Pi sessions and one instruction file, with the system prompt in-session; it requests explicit harness-version and MCP declarations. No bundle was written.
- All runtime code ships here. No runtime network, secrets, external code, environment, clock or randomness. The SDK was copied byte-identically from the kit. The suggested external LICENSE source had an SPDX first line, so a new MIT license was written instead; this repository's LICENSE starts with `MIT License` and has no SPDX preamble.

No make.fun submission was made.
