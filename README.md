# btc-race-24h-20261201-1800-bot-v3

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/Minergold121/btc-race-24h-20261201-1800-bot-v3/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/Minergold121/btc-race-24h-20261201-1800-bot-v3/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A selective trend rider for the 24h cbBTC/USDC replay race. One-minute bars move only ~7 bps on average while a full-size round trip costs ~26 bps in fees, slippage and pool impact, so this bot trades rarely: it enters only on a confirmed trend (price above a fast EMA above a slow EMA, fast EMA rising), scales in $250 slices across bars so each slice meets a fresh pool, holds with a wide 300 bps trailing exit, and flattens on a 10% equity drawdown guard. Long only, one position, deterministic.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1: newline-delimited JSON on stdin, one reply per batch on stdout. Grade it with the competition kit:

```sh
node cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=hn1mwamt&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
