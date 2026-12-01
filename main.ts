// Selective trend rider for the 24h cbBTC/USDC replay race.
//
// Diagnosis that shaped this bot: on this market a one-minute bar moves only
// ~7 bps on average, while a full-size round trip costs ~26 bps in fees,
// slippage and pool impact. A bot that trades every wiggle pays the round
// trip over and over and bleeds out (the previous attempt: 1193 trades, a 3%
// win rate, deeply negative). So this bot trades rarely and only into a
// confirmed trend: price above a fast EMA above a slow EMA, with the fast EMA
// itself rising. It scales in across bars (each bar's pool starts fresh, so a
// $250 slice meets far less impact than one $1000 order), then holds with a
// wide trailing exit so a real drift can pay, and a hard equity drawdown guard
// so one bad ride cannot sink the run. Long only, one position, no leverage,
// fully deterministic: every decision is a pure function of the bars seen.
//
// Units: prices are integer raw units at the symbol's price_scale; quote
// amounts are integer micro-USDC (1 USDC = 1_000_000 units). EMA math uses
// float ratios of those integers, which is deterministic on one engine.

import {
  runBars,
  type BarsState,
  type Batch,
  type Bot,
  type OrderInput,
} from "./vendor/makefun-bars.ts";

// --- Strategy parameters (calibrated on the published dev window) --------
const FAST_PERIOD = 20; // fast EMA length, bars
const SLOW_PERIOD = 120; // slow EMA length, bars
const SLOPE_WINDOW = 30; // bars over which the fast EMA must be rising
const SLOPE_MIN_BPS = 10; // fast-EMA rise required to confirm a trend (0.10%)
const TRAIL_BPS = 300; // exit when the close falls 3.00% below the ride's peak
const SLICE_UNITS = 250_000_000n; // $250 per scale-in slice
const MAX_SLICES = 4; // at most 4 slices: a full $1000 position
const MIN_BUY_UNITS = 100_000_000n; // never send a buy under $100
const MAX_SLIPPAGE_BPS = 150; // generous: 1-minute moves stay far inside it
const ENTRY_LAST_BAR = 1320; // no new entries in the final 120 bars
const COOLDOWN_BARS = 60; // bars to wait after an exit before re-entering
const DD_GUARD_BPS = 1000; // flatten and stop if equity falls 10% off its peak

const BPS = 10_000;

// --- Running state --------------------------------------------------------
let symbol = "CBBTC";
let barCount = 0; // CBBTC bars seen (decisions count bars, not batches)
let emaFast: number | null = null;
let emaSlow: number | null = null;
const fastHistory: number[] = []; // fast EMA per bar, for the slope check
let peakClose = 0; // highest close since the current position opened
let slicesBought = 0; // filled buy slices in the current position
let lastExitBar = -10_000;
let peakEquity = 0n;
let halted = false;

function emaUpdate(prev: number | null, price: number, period: number): number {
  if (prev === null) return price;
  const k = 2 / (period + 1);
  return price * k + prev * (1 - k);
}

function emaSlopeBps(): number {
  // Rise of the fast EMA over SLOPE_WINDOW bars, in basis points.
  if (fastHistory.length <= SLOPE_WINDOW) return 0;
  const now = fastHistory[fastHistory.length - 1]!;
  const then = fastHistory[fastHistory.length - 1 - SLOPE_WINDOW]!;
  if (then <= 0) return 0;
  return ((now - then) / then) * BPS;
}

// --- The bot ---------------------------------------------------------------

const bot: Bot = {
  onHello(state: BarsState): void {
    if (state.hello.symbols.length > 0) symbol = state.hello.symbols[0]!.symbol;
  },

  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // Fold this batch's fills first: only filled buys count toward the slices
    // of the current position, so a rejected order never inflates the count.
    for (const fill of batch.fills) {
      if (fill.symbol === symbol && fill.side === "buy" && fill.status === "filled") {
        slicesBought += 1;
      }
    }

    const bar = batch.bars.find((b) => b.symbol === symbol);
    if (bar === undefined) return []; // no new price: decide nothing on stale data
    const close = Number(BigInt(bar.c));
    barCount += 1;

    // Trend state from this close alone; identical on every replay.
    emaFast = emaUpdate(emaFast, close, FAST_PERIOD);
    emaSlow = emaUpdate(emaSlow, close, SLOW_PERIOD);
    fastHistory.push(emaFast);

    if (state.equity > peakEquity) peakEquity = state.equity;
    if (halted || state.warmingUp) return [];

    const position = state.positions.get(symbol);
    const qty = position?.qty ?? 0n;

    if (qty > 0n) {
      // Riding a position: track the peak, guard the equity, exit wide.
      if (close > peakClose) peakClose = close;
      const drawdownBps =
        peakEquity > 0n ? Number(((peakEquity - state.equity) * BigInt(BPS)) / peakEquity) : 0;
      if (drawdownBps >= DD_GUARD_BPS) {
        halted = true;
        return [{ side: "sell", symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      const trailHit =
        peakClose > 0 && (peakClose - close) / peakClose >= TRAIL_BPS / BPS;
      if (trailHit) {
        lastExitBar = barCount;
        peakClose = 0;
        slicesBought = 0;
        return [{ side: "sell", symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      // Still trending: scale in one more slice while the fast trend holds.
      if (slicesBought < MAX_SLICES && close > emaFast) {
        const room = state.weightRoom(symbol);
        let size = SLICE_UNITS;
        if (size > state.cash) size = state.cash;
        if (size > room) size = room;
        if (size >= MIN_BUY_UNITS) {
          return [{ side: "buy", symbol, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      return [];
    }

    // Flat: a fresh position starts clean, and only on a confirmed trend.
    peakClose = 0;
    slicesBought = 0;
    if (barCount < SLOW_PERIOD + 5) return []; // EMAs still warming up
    if (barCount > ENTRY_LAST_BAR) return []; // too late for a ride to pay
    if (barCount - lastExitBar < COOLDOWN_BARS) return [];
    const trendUp = close > emaFast && emaFast > emaSlow;
    if (trendUp && emaSlopeBps() >= SLOPE_MIN_BPS) {
      const room = state.weightRoom(symbol);
      let size = SLICE_UNITS;
      if (size > state.cash) size = state.cash;
      if (size > room) size = room;
      if (size >= MIN_BUY_UNITS) {
        peakClose = close;
        return [{ side: "buy", symbol, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  },
};

await runBars(bot);
