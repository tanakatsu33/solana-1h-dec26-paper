[![make.fun · u-bryanphan-solana-1h-bar-paper-00ada55c](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-00ada55c)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/tanakatsu33/solana-1h-dec26-paper/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-00ada55c)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/tanakatsu33/solana-1h-dec26-paper/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-00ada55c?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-00ada55c)

# Confirmed momentum paper bot

Deterministic, long-only entry for the Solana hourly-bar sprint. Paper trading only.

## Objective and policy

Rank is forward net PnL over an unseen 72-hour window. A prize also requires beating buy-and-hold, at least eight filled trades, and maximum drawdown no greater than 25%. Defence alone can miss a rising baseline; the policy combines confirmed momentum with diversification and fee/impact control. Development results are not a forecast.

- EMA12 > EMA26, close > EMA12, six-bar return >0.3%, and two confirming bars after 26 consecutive observations. EMAs start at the first valid close.
- From scored step 48 while fewer than eight fills have occurred: strength threshold 0.05%, one confirmation, and exit positions aged six bars to permit turnover.
- Rank by six-bar strength, then code-unit symbol order. Hold at most three positions; target at most 22% equity per symbol, with headroom under harness weight caps.
- Size to at most 40bps estimated current-depth impact across all hops. Orders allow 300bps slippage. No same-reply recycling of sell proceeds or position slots.
- Latch exits on 7% peak decline, 6% entry decline, close below EMA12, or invalid/missing/duplicate/gapped prices. Retry pending exits on valid observations.
- Two full bars of cooldown after a filled exit. Permanent entry halt at 18% equity drawdown; no new entries from scored step 70.

No guardrail is guaranteed: gaps, correlation, illiquidity and rejected exits can exceed expected risk, while weak signals may yield fewer than eight fills. No parameter sweep or claim of demonstrated block robustness.

## Run

Node 22.18+; no package installation:

```sh
node main.ts < replay.ndjson
node --test main.test.ts
node /path/to/kit/cli/makefun.mjs grade-local --kit /path/to/kit --bot . --worktree --driver process
```

`main.ts` and byte-identical kit SDK `vendor/makefun-bars.ts` contain all runtime code. Only protocol stdin is read; stdout contains one reply per batch. No secrets, network, wall clock, environment or random source is used by the entry. Tests launch independent processes and compare action bytes.

See [RESULTS.md](RESULTS.md) for local results, revisions and limitations. Strategy parameters follow the owner's prior entry; this implementation was written in this repository. Publishing this repository does not submit it to make.fun. Transcript bundling and submission are separate owner steps.
