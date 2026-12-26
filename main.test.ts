import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { Account, Bar, Batch, Fill, Hello, Reply } from './vendor/makefun-bars.ts';

const greeting: Hello = {
  type: 'hello', protocol: 'agent-fun/bars-replay/v1', seed: '42',
  symbols: ['SOL', 'RAY', 'WIF', 'WETH'].map(symbol => ({ symbol,
    mint: 'So11111111111111111111111111111111111111112', price_scale: 0, qty_scale: 0 })),
  capital: { quote: 'USDC', quote_scale: 6, quote_units: '10000000000' },
  bar_interval: '1h', first_close_ms: 3600000, warmup_bars: 26, latency_bars: 1,
  caps: { max_open_positions: 4, max_orders_per_bar: 4, max_weight_bps: 2500, shorts: false, leverage: false },
  fees: { fee_bps: 10, slippage_bps: 5, min_notional_quote_units: '1000000' },
};
const account = (held = false, equity = '10000000000'): Account => ({
  cash_quote_units: held ? '8000000000' : equity, equity_quote_units: equity,
  positions: held ? [{ symbol: 'SOL', qty: '10', cost_quote_units: '1270000000' }] : [],
});
function candle(seq: number, symbol = 'SOL', price = String(100 + seq)): Bar {
  return { symbol, t: (seq + 1) * 3600000, o: price, h: price, l: price, c: price,
    v: null, o_depth: ['10000000000000'], c_depth: ['10000000000000'] };
}
function stream(n = 32): Batch[] {
  return Array.from({ length: n }, (_, seq) => ({ type: 'batch', seq,
    t: (seq + 1) * 3600000, bars: [candle(seq)], fills: [], account: account() }));
}
function execution(seq: number, side: 'buy' | 'sell', rejected = false): Fill {
  return { client_id: `fixture-${seq}`, symbol: 'SOL', side, status: rejected ? 'rejected' : 'filled',
    reason: rejected ? 'max_slippage' : null, decided_bar: seq - 1, fill_bar: seq,
    price: String(100 + seq), qty: '10', notional_quote_units: '1270000000', fee_quote_units: '1270000' };
}
function replay(bs: Batch[], hello = greeting): Reply[] {
  const input = [hello, ...bs, { type: 'done', seq: bs.length, reason: 'end_of_data', account: bs.at(-1)!.account }]
    .map(x => JSON.stringify(x)).join('\n') + '\n';
  const runs = [0, 1].map(() => spawnSync(process.execPath, ['main.ts'], {
    input, encoding: 'utf8', env: {}, timeout: 10000,
  }));
  for (const r of runs) assert.equal(r.status, 0, r.stderr);
  assert.equal(runs[0].stdout, runs[1].stdout, 'replay bytes');
  console.log('actions', createHash('sha256').update(runs[0].stdout).digest('hex'));
  const replies: Reply[] = runs[0].stdout.trim().split('\n').map(x => JSON.parse(x));
  assert.equal(replies.length, bs.length);
  replies.forEach((r, seq) => {
    assert.equal(r.seq, seq); assert.equal(r.type, 'reply');
    assert.ok(r.orders.length <= hello.caps.max_orders_per_bar);
  });
  return replies;
}

test('warmup, confirmation and invalid depth', () => {
  const bs = stream(28);
  bs[27].bars[0].c_depth = ['0'];
  const r = replay(bs);
  r.slice(0, 26).forEach(x => assert.deepEqual(x.orders, []));
  assert.equal(r[26].orders[0].side, 'buy');
  assert.deepEqual(r[27].orders, []);
});

test('bad observations latch exits, including after a rejected sell', () => {
  for (const fault of ['missing', 'duplicate', 'ohlc', 'overflow', 'canonical', 'gap', 'depth-text', 'depth-empty', 'depth-overflow', 'depth-hops']) {
    const bs = stream();
    for (let i = 27; i <= 29; i++) bs[i].account = account(true);
    bs[27].fills = [execution(27, 'buy')];
    bs[29].fills = [execution(29, 'sell', true)];
    if (fault === 'missing') bs[27].bars = [];
    if (fault === 'duplicate') bs[27].bars.push(candle(27));
    if (fault === 'ohlc') bs[27].bars[0].h = '1';
    if (fault === 'overflow') bs[27].bars = [candle(27, 'SOL', '18446744073709551616')];
    if (fault === 'canonical') bs[27].bars[0].c = '0127';
    if (fault === 'depth-text') bs[27].bars[0].c_depth = ['bad'];
    if (fault === 'depth-empty') bs[27].bars[0].c_depth = [];
    if (fault === 'depth-overflow') bs[27].bars[0].o_depth = ['18446744073709551616'];
    if (fault === 'depth-hops') bs[27].bars[0].c_depth = ['1', '1', '1'];
    if (fault === 'gap') for (let i = 27; i < bs.length; i++) {
      bs[i].t += 3600000; bs[i].bars[0].t = bs[i].t;
    }
    const r = replay(bs);
    assert.equal(r[28].orders[0].side, 'sell', fault);
    assert.equal(r[29].orders[0].side, 'sell', fault);
  }
});

test('filled sale enforces two whole cooldown bars', () => {
  const bs = stream(); bs[27].fills = [execution(27, 'sell')];
  const r = replay(bs);
  for (let i = 27; i <= 29; i++) assert.deepEqual(r[i].orders, []);
  assert.equal(r[30].orders[0].side, 'buy');
});

test('drawdown halt stays latched after equity recovery', () => {
  const bs = stream(); bs[27].account = account(true, '8200000000');
  bs[27].fills = [execution(27, 'buy')];
  const r = replay(bs);
  assert.equal(r[27].orders[0].side, 'sell');
  r.slice(28).forEach(x => assert.deepEqual(x.orders, []));
});

test('three positions, deterministic ties, weights and cash limits', () => {
  const bs = stream(27);
  bs.forEach(b => { b.bars = greeting.symbols.map(s => candle(b.seq, s.symbol)); });
  const orders = replay(bs)[26].orders;
  assert.deepEqual(orders.map(o => o.symbol), ['RAY', 'SOL', 'WETH']);
  let spent = 0n;
  for (const o of orders) {
    assert.equal(o.side, 'buy');
    if (o.side === 'buy') { const n = BigInt(o.notional_quote_units); assert.ok(n <= 2200000000n); spent += n; }
  }
  assert.ok(spent <= 10000000000n);
});

test('two-hop impact budget is 40 basis points', () => {
  const bs = stream(27);
  bs.forEach(b => { b.bars[0].c_depth = ['100000000000', '100000000000']; });
  const o = replay(bs)[26].orders[0]; assert.equal(o.side, 'buy');
  if (o.side === 'buy') assert.equal(o.notional_quote_units, '200000000');
});

test('step 70 entry cutoff and falling-price inactivity', () => {
  const r = replay(stream(98));
  assert.equal(r[95].orders[0].side, 'buy');
  r.slice(96).forEach(x => assert.deepEqual(x.orders, []));
  const bs = stream(98);
  bs.forEach(b => { b.bars = [candle(b.seq, 'SOL', String(400 - b.seq))]; });
  replay(bs).forEach(x => assert.deepEqual(x.orders, []));
});
