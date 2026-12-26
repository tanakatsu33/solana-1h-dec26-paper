import { runBars, U64_MAX, type Bar, type BarsState, type Bot, type OrderInput } from './vendor/makefun-bars.ts';

interface Track {
  time: number; samples: number; ema12: number; ema26: number; history: number[];
  strength: number; confirmed: number; entry: number; peak: number; opened: number;
  exiting: boolean; cooldown: number;
}
const smaller = (x: bigint, y: bigint) => x < y ? x : y;

function soundDepth(values: string[]): boolean {
  return Array.isArray(values) && values.length >= 1 && values.length <= 2
    && values.every(x => /^(0|[1-9][0-9]{0,19})$/.test(x) && BigInt(x) <= U64_MAX);
}

function soundBar(bar: Bar): boolean {
  if (!soundDepth(bar.o_depth) || !soundDepth(bar.c_depth)) return false;
  const raw = [bar.o, bar.h, bar.l, bar.c];
  if (raw.some(x => !/^(0|[1-9][0-9]{0,19})$/.test(x))) return false;
  const [o, h, l, c] = raw.map(BigInt);
  return l > 0n && h <= U64_MAX && l <= o && o <= h && l <= c && c <= h;
}

// Depths use six-decimal USDC, independently of the account quote scale.
function impactLimited(state: BarsState, symbol: string, amount: bigint): bigint {
  const depths = state.depthAt(symbol);
  if (!depths?.length || depths.some(d => d <= 0n)) return 0n;
  let product = 1n;
  for (const d of depths) product *= d;
  let sum = 0n;
  for (const d of depths) sum += product / d;
  const ceiling = product * 40n * 10n ** BigInt(state.hello.capital.quote_scale)
    / (sum * 10_000n * 1_000_000n);
  return smaller(amount, ceiling);
}

export function momentumBot(): Bot {
  const tracks = new Map<string, Track>();
  let fills = 0;
  let highWater = 0n;
  let stopped = false;
  return {
    onHello(state) {
      highWater = state.equity;
      for (const { symbol } of state.hello.symbols) tracks.set(symbol, {
        time: -1, samples: 0, ema12: 0, ema26: 0, history: [], strength: 0,
        confirmed: 0, entry: 0, peak: 0, opened: -1, exiting: false, cooldown: -1,
      });
    },
    onBatch(state, batch) {
      const step = batch.seq - state.warmupBars;
      for (const f of batch.fills) {
        if (f.status !== 'filled') continue;
        fills++;
        const t = tracks.get(f.symbol);
        if (!t) continue;
        if (f.side === 'buy') {
          t.entry = Number(f.price);
          t.peak = t.entry;
          t.opened = batch.seq;
          t.exiting = false;
        } else if (!state.positions.has(f.symbol)) {
          t.exiting = false;
          t.cooldown = batch.seq + 2;
          t.confirmed = 0;
        }
      }
      const catchup = step >= 48 && fills < 8;
      const interval = { '1m': 60_000, '1h': 3_600_000, '1d': 86_400_000 }[state.hello.bar_interval];
      const grouped = new Map<string, Bar[]>();
      for (const b of batch.bars) {
        const group = grouped.get(b.symbol);
        if (group) group.push(b);
        else grouped.set(b.symbol, [b]);
      }
      const current = new Map<string, number>();
      for (const [symbol, t] of tracks) {
        const group = grouped.get(symbol);
        const b = group?.length === 1 ? group[0] : undefined;
        const valid = b !== undefined && b.t === batch.t && soundBar(b);
        if (!valid || batch.t - t.time !== interval) {
          t.samples = 0;
          t.history = [];
          t.confirmed = 0;
          if (state.positions.has(symbol)) t.exiting = true;
        }
        if (!valid) { t.time = -1; continue; }
        const close = Number(b!.c);
        t.time = batch.t;
        if (t.samples === 0) t.ema12 = t.ema26 = close;
        else {
          t.ema12 = (11 * t.ema12 + 2 * close) / 13;
          t.ema26 = (25 * t.ema26 + 2 * close) / 27;
        }
        t.samples++;
        t.history.push(close);
        if (t.history.length > 7) t.history.shift();
        t.strength = t.history.length === 7 ? close / t.history[0] - 1 : 0;
        const bullish = t.samples >= 26 && t.ema12 > t.ema26 && close > t.ema12
          && t.strength > (catchup ? 0.0005 : 0.003);
        t.confirmed = bullish ? t.confirmed + 1 : 0;
        current.set(symbol, close);
        if (state.positions.has(symbol)) t.peak = Math.max(t.peak, close);
      }
      if (state.warmingUp) return [];
      if (state.equity > highWater) highWater = state.equity;
      stopped ||= state.equity * 100n <= highWater * 82n;
      const { caps, fees } = state.hello;
      const orders: OrderInput[] = [];
      for (const [symbol, held] of state.positions) {
        const t = tracks.get(symbol)!;
        const close = current.get(symbol);
        if (stopped || (close !== undefined && (close < t.peak * 0.93 || close < t.entry * 0.94
          || close < t.ema12)) || (catchup && batch.seq - t.opened >= 6)) t.exiting = true;
        if (t.exiting && close !== undefined && orders.length < caps.max_orders_per_bar) {
          orders.push({ symbol, side: 'sell', qty: held.qty, max_slippage_bps: 300 });
        }
      }
      if (stopped || step >= 70) return orders;
      const ranked = [...tracks].filter(([s, t]) => current.has(s) && !state.positions.has(s)
        && batch.seq > t.cooldown && t.confirmed >= (catchup ? 1 : 2));
      ranked.sort(([a, x], [b, y]) => y.strength - x.strength || (a < b ? -1 : a > b ? 1 : 0));
      let available = state.cash;
      let slots = Math.min(3, caps.max_open_positions) - state.positions.size;
      for (const [symbol] of ranked) {
        if (slots <= 0 || orders.length >= caps.max_orders_per_bar) break;
        const weight = BigInt(Math.min(2200, Math.floor(caps.max_weight_bps * 0.88)));
        const budget = smaller(available, state.equity * weight / 10_000n);
        const amount = impactLimited(state, symbol, smaller(budget, state.weightRoom(symbol) * 88n / 100n));
        if (amount <= 0n || amount < BigInt(fees.min_notional_quote_units)) continue;
        orders.push({ symbol, side: 'buy', notional_quote_units: amount, max_slippage_bps: 300 });
        available -= amount;
        slots--;
      }
      return orders;
    },
  };
}

await runBars(momentumBot());
