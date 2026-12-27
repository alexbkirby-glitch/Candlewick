/**
 * candlewick/engine.js — runs a practice bot over daily bars with practice money. No page, no fetch, no clock.
 *
 *   runBot(src, bars, { cost, seed, from, cash })  ->  { days, trades, trips, log, branches, end, … }   or throws BotError
 *
 * THE DAY. An order given on a day is filled at the NEXT day's open (the next reading, for a series with one price a day), so a bot
 * can't use a price it could not have known. Then on_bar runs with the day's finished bar. The last order of a day counts.
 *
 * MONEY. `cost` is taken on every dollar bought or sold. ctx.leverage (1 to 10, set in setup) allows borrowing, at BORROW a year
 * for each calendar day. When the bot's own money falls under KEEP of what it holds, everything is sold at the next open, as a
 * broker would; a gap can leave less than nothing, and that is shown. No short selling.
 */
import { BotError, asBotError, compile, didYouMean, num, pyround, pysum, say } from './lang.js';

export const CASH = 10000, BORROW = 0.08, KEEP = 0.05, MAX_LEVERAGE = 10, MAX_LOG = 300, MAX_WINDOW = 500, MAX_TOOLS = 100000, FIELDS = ['open', 'high', 'low', 'close', 'volume'];
const DAY = 86400000, BARE = 1e-9;

const count = (name, a, lo, hi = lo) => { if (a.length < lo || a.length > hi) throw new BotError(`${name}() takes ${lo === hi ? lo : `${lo} to ${hi}`} ${hi === 1 ? 'value' : 'values'}, and got ${a.length}.`); };
const bars_ = (name, x, lo = 1) => { const n = num(x); if (!Number.isInteger(n) || n < lo || n > MAX_WINDOW) throw new BotError(`${name}() needs a whole number of days from ${lo} to ${MAX_WINDOW}.`); return n; };
const tool = o => Object.freeze(Object.assign(Object.create(null), o));
/** Not a number until n values have come in. Every average is added up afresh, oldest first, so a flat price gives a flat average. */
const windowed = (name, f, lo = 1) => (...a) => {
  count(name, a, 1); const n = bars_(name, a[0], lo), kept = [];
  return tool({ update: (...x) => { count('update', x, 1); kept.push(num(x[0])); if (kept.length > n) kept.shift(); return kept.length < n ? NaN : f(kept, n); } });
};
const mean = w => { let s = 0; for (const x of w) s += x; return s / w.length; };

/** name: [how to write it, what it does, what makes it]. The list under the editor is made from this. */
export const TOOLS = {
  sma: ['sma(n)', 'Plain average of the last n values', windowed('sma', mean)],
  ema: ['ema(n)', 'Average that weighs new values more', (...a) => { count('ema', a, 1); const n = bars_('ema', a[0]), k = 2 / (n + 1); let v = null, i = 0; return tool({ update: (...x) => { count('update', x, 1); const y = num(x[0]); if (Number.isNaN(y)) return NaN; v = v === null ? y : y * k + v * (1 - k); i += 1; return i < n ? NaN : v; } }); }],
  rsi: ['rsi(n)', 'Relative strength index, 0 to 100', (...a) => {
    count('rsi', a, 1); const n = bars_('rsi', a[0]); let last = null, up = 0, down = 0, i = 0;
    return tool({ update: (...x) => { count('update', x, 1); const y = num(x[0]); if (last === null) { last = y; return NaN; } const d = y - last; last = y; const g = d > 0 ? d : 0, l = d < 0 ? -d : 0; i += 1; if (i <= n) { up += g / n; down += l / n; if (i < n) return NaN; } else { up = (up * (n - 1) + g) / n; down = (down * (n - 1) + l) / n; } return down === 0 ? (up === 0 ? 50 : 100) : 100 - 100 / (1 + up / down); } });
  }],
  atr: ['atr(n)', 'Average daily range; call update(ctx.high, ctx.low, ctx.close)', (...a) => {
    count('atr', a, 1); const n = bars_('atr', a[0]); let last = null, v = 0, i = 0;
    return tool({ update: (...x) => { count('update', x, 3); const h = num(x[0]), l = num(x[1]), c = num(x[2]), r = last === null ? h - l : Math.max(h - l, Math.abs(h - last), Math.abs(l - last)); last = c; i += 1; v = i <= n ? v + r / n : (v * (n - 1) + r) / n; return i < n ? NaN : v; } });
  }],
  stdev: ['stdev(n)', 'How spread out the last n values are', windowed('stdev', (w, n) => { const m = mean(w); let s = 0; for (const x of w) s += (x - m) * (x - m); return Math.sqrt(s / n); }, 2)],
  highest: ['highest(n)', 'Largest of the last n values', windowed('highest', w => { let m = w[0]; for (const x of w) if (x > m) m = x; return m; })],
  lowest: ['lowest(n)', 'Smallest of the last n values', windowed('lowest', w => { let m = w[0]; for (const x of w) if (x < m) m = x; return m; })],
  crossed_above: ['crossed_above()', 'True on the day a goes from at or below b to above it; call update(a, b)', (...a) => { count('crossed_above', a, 0); let p = NaN, q = NaN; return tool({ update: (...x) => { count('update', x, 2); const y = num(x[0]), z = num(x[1]), r = p <= q && y > z; p = y; q = z; return r; } }); }],
};
export const PLAIN = { abs: 'abs(x)', round: 'round(x, digits)', min: 'min(a, b)', max: 'max(a, b)', sum: 'sum(list)', len: 'len(list)', range: 'range(n)', int: 'int(x)', sqrt: 'sqrt(x)', ln: 'ln(x)', exp: 'exp(x)', random: 'random()', log: 'log(anything)' };
/** name: what it is. ctx.<name> in a script. */
export const CTX = {
  close: 'Today’s closing price', open: 'Today’s opening price', high: 'Today’s highest price', low: 'Today’s lowest price', volume: 'Shares traded today (0 if unknown)',
  date: 'Today, as text: "2024-03-15"', year: 'The year', month: 'The month, 1 to 12', weekday: 'Monday is 0, Friday is 4', bar: 'Days since the start, from 0',
  held: 'True while the bot holds anything', shares: 'How many it holds', entry: 'Average price paid, or None', days_held: 'Days since it bought', cash: 'Money not invested (below 0 = borrowed)', equity: 'Everything it owns, at today’s close', last_profit: 'Profit of the last finished trade, or None',
  prev: 'The day before: ctx.prev.close', ago: 'ctx.ago(5).close: five days back', window: 'ctx.window("close", 20): the last 20 closes, oldest first',
  buy: 'ctx.buy() uses all it can; ctx.buy(0.25) a quarter of its worth', sell: 'ctx.sell() sells everything; ctx.sell(0.5) half', leverage: 'Set in setup, 1 to 10: how many times its own money it may invest',
};

function plainOnes(rnd, note) {
  const listOr = (name, a) => { if (!a.length) throw new BotError(`${name}() needs something to look at.`); if (a.length > 1) return a; if (!Array.isArray(a[0])) throw new BotError(`${name}() needs a list, or two or more numbers.`); if (!a[0].length) throw new BotError(`${name}() got an empty list.`); return a[0]; };
  const best = (name, better) => (...a) => { const l = listOr(name, a); let m = l[0]; num(m); for (const x of l.slice(1)) if (better(num(x), num(m))) m = x; return m; };
  const one = (name, f) => (...a) => { count(name, a, 1); return f(num(a[0])); };
  return {
    abs: one('abs', Math.abs), min: best('min', (x, m) => x < m), max: best('max', (x, m) => x > m),
    round: (...a) => { count('round', a, 1, 2); const n = a.length > 1 ? num(a[1]) : 0, x = num(a[0]); if (!Number.isInteger(n) || n < 0 || n > 15) throw new BotError('round() takes 0 to 15 digits.'); if (a.length === 1 && !Number.isFinite(x)) throw new BotError('This value isn’t ready yet, so it can’t be rounded.'); return pyround(x, n); },
    sum: (...a) => { count('sum', a, 1); if (!Array.isArray(a[0])) throw new BotError('sum() needs a list.'); return pysum(a[0]); },
    len: (...a) => { count('len', a, 1); if (!Array.isArray(a[0]) && typeof a[0] !== 'string') throw new BotError('len() needs a list.'); return a[0].length; },
    int: one('int', x => { if (!Number.isFinite(x)) throw new BotError('This value isn’t ready yet, so it can’t be made whole.'); return Math.trunc(x) + 0; }),
    range: (...a) => { count('range', a, 1, 3); const v = a.map(x => num(x)); if (!v.every(Number.isInteger)) throw new BotError('range() needs whole numbers.'); const [s, e, by] = v.length === 1 ? [0, v[0], 1] : [v[0], v[1], v[2] ?? 1]; if (by === 0) throw new BotError('range() can’t step by 0.'); const n = Math.max(0, Math.ceil((e - s) / by)); if (n > 100000) throw new BotError('range() goes up to 100,000 here.'); return Array.from({ length: n }, (_, i) => s + i * by); },
    sqrt: one('sqrt', x => { if (x < 0) throw new BotError('A negative number has no root here.'); return Math.sqrt(x); }), ln: one('ln', x => { if (x <= 0) throw new BotError('ln() needs a number above 0.'); return Math.log(x); }), exp: one('exp', x => { const r = Math.exp(x); if (r === Infinity && x !== Infinity) throw new BotError('That number is too large.'); return r; }),
    random: (...a) => { count('random', a, 0); return rnd(); }, log: (...a) => { note(a.map(x => say(x)).join(' ').slice(0, 300)); return null; },
  };
}
/** mulberry32: the same luck for the same seed in every browser. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** bars: [{ d, o, h, l, c, v? }]. `cost` a share of each dollar traded (0.001 = 0.1%). */
export function runBot(src, bars, { cost = 0.001, seed = 1, cash: start = CASH, limits = {} } = {}) {
  try {
    if (!bars.length) throw new BotError('There are no prices to run on.');
    let i = 0, cash = start, shares = 0, paid = 0, entryBar = 0, order = null, forced = false, owedFrom = start, lastProfit = null, inSetup = true, leverage = 1, over = null, dropped = 0, loans = 0, fees = 0;
    const trades = [], trips = [], log = [], worth = new Float64Array(bars.length), share = new Float64Array(bars.length), user = new Set();
    const note = text => { if (log.length < MAX_LOG) log.push({ d: inSetup ? null : bars[i].d, text }); else dropped += 1; };
    let made = 0;                                                      // a tool holds up to 500 values, so they are counted
    const lib = Object.fromEntries(Object.entries(TOOLS).map(([k, v]) => [k, (...a) => { made += 1; if (made > MAX_TOOLS) throw new BotError(`Stopped: this makes too many tools. Make ${k}() once, in setup, and keep it on ctx.`); return v[2](...a); }]));
    const ctx = Object.create(null), seen = new Map();
    const barAt = k => { let b = seen.get(k); if (!b) { const x = bars[k]; b = tool({ open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v || 0, date: x.d }); seen.set(k, b); if (seen.size > 600) seen.delete(seen.keys().next().value); } return b; };
    const amount = (name, a, whole) => { count(name, a, 0, 1); if (inSetup) throw new BotError(`${name}() belongs in on_bar, not in setup.`); if (!a.length) return whole; const x = num(a[0]); if (!Number.isFinite(x)) throw new BotError(`${name}() got a value that isn’t ready yet. Early on, an average has no value: test it first.`); if (x < 0) throw new BotError(`${name}() can’t take a negative amount.`); return x; };
    Object.assign(ctx, {
      buy: (...a) => { const x = amount('ctx.buy', a, Infinity); order = x > 0 ? { side: 'buy', x } : null; return null; },
      sell: (...a) => { const x = amount('ctx.sell', a, 1); if (x > 1) throw new BotError('ctx.sell() takes a share from 0 to 1: 0.5 sells half.'); order = x > 0 ? { side: 'sell', x } : null; return null; },
      ago: (...a) => { count('ctx.ago', a, 1); const n = num(a[0]); if (!Number.isInteger(n) || n < 0) throw new BotError('ctx.ago() looks back a whole number of days, never ahead.'); if (inSetup) throw new BotError('There are no prices in setup yet. Use ctx.ago in on_bar.'); return i - n >= 0 ? barAt(i - n) : null; },
      window: (...a) => { count('ctx.window', a, 2); if (!FIELDS.includes(a[0])) throw new BotError(`ctx.window() starts with one of ${FIELDS.map(f => `"${f}"`).join(', ')}.`); const n = bars_('ctx.window', a[1]); if (inSetup) throw new BotError('There are no prices in setup yet. Use ctx.window in on_bar.'); const k = { open: 'o', high: 'h', low: 'l', close: 'c', volume: 'v' }[a[0]], out = []; for (let j = Math.max(0, i - n + 1); j <= i; j++) out.push(bars[j][k] || 0); return out; },
      leverage: 1,
    });
    const setAttr = (o, k, v) => {
      if (o !== ctx) throw new BotError('Values can be stored on ctx only, as in ctx.peak = 0.');
      if (k === 'leverage') { if (!inSetup) throw new BotError('Set ctx.leverage in setup.'); const x = num(v); if (!(x >= 1 && x <= MAX_LEVERAGE)) throw new BotError(`ctx.leverage goes from 1 to ${MAX_LEVERAGE}.`); leverage = x; ctx.leverage = x; return; }
      if (Object.prototype.hasOwnProperty.call(CTX, k)) throw new BotError(`ctx.${k} is worked out for you, so it can’t be changed.`);
      if (!user.has(k)) { user.add(k); if (user.size > 500) throw new BotError('That is a lot of values on ctx. Use a list.'); }
      ctx[k] = v;
    };
    const p = compile(src, { builtins: { ...plainOnes(rng(seed * 6151 + 17), note), ...lib }, setAttr, ...limits });
    p.start();
    const setup = p.fn('setup'), onBar = p.fn('on_bar');
    if (typeof onBar !== 'function') throw new BotError(`A bot needs a function called on_bar(ctx): it runs once a day.${typeof p.fn('on_day') === 'function' ? ' Yours is called on_day.' : ''}`);
    if (typeof setup === 'function') setup(ctx);
    inSetup = false;

    const fill = (side, x, px, why) => {
      const own_ = cash + shares * px; let n;
      if (side === 'buy') { const room = Math.max(0, own_ * leverage - shares * px) / (1 + cost * leverage), want = x === Infinity ? room : Math.min(room, own_ * x / (1 + cost)); n = want / px; if (!(n * px > 0.01)) return; }
      else { if (shares <= 0) return; n = x >= 1 ? shares : shares * x; }
      const money = n * px, fee = money * cost; fees += fee;
      if (side === 'buy') { if (shares <= 0) { owedFrom = own_; entryBar = i; } paid = shares > 0 ? (paid * shares + money) / (shares + n) : px; shares += n; cash -= money + fee; }
      else { shares -= n; cash += money - fee; if (shares * px < BARE * Math.max(1, Math.abs(own_)) || x >= 1) shares = 0; }
      trades.push({ i, d: bars[i].d, side, price: px, money, after: cash + shares * px, why });
      if (side === 'sell' && shares === 0) { lastProfit = cash - owedFrom; trips.push({ in: entryBar, out: i, profit: lastProfit, share: lastProfit / owedFrom, forced: !!why }); }
    };
    const day = d => Date.parse(`${d}T00:00:00Z`);
    for (i = 0; i < bars.length; i++) {
      const b = bars[i];
      if (i && cash < 0) { const cost_ = -cash * BORROW * (day(b.d) - day(bars[i - 1].d)) / DAY / 365; cash -= cost_; loans += cost_; }
      if (forced) { fill('sell', 1, b.o, 'closed by the broker'); forced = false; order = null; } else if (order) { const o = order; order = null; fill(o.side, o.x, b.o); }
      const e = cash + shares * b.c; worth[i] = e; share[i] = e > 0 ? shares * b.c / e : 0;
      if (shares > 0 && e < KEEP * shares * b.c) forced = true;
      if (shares === 0 && e < start * 0.001) { over = { i, d: b.d, worth: e }; for (let j = i; j < bars.length; j++) worth[j] = e; break; }
      ctx.close = b.c; ctx.open = b.o; ctx.high = b.h; ctx.low = b.l; ctx.volume = b.v || 0; ctx.date = b.d; ctx.year = Number(b.d.slice(0, 4)); ctx.month = Number(b.d.slice(5, 7)); ctx.weekday = (new Date(day(b.d)).getUTCDay() + 6) % 7; ctx.bar = i;
      ctx.held = shares > 0; ctx.shares = shares; ctx.entry = shares > 0 ? paid : null; ctx.days_held = shares > 0 ? i - entryBar : 0; ctx.cash = cash; ctx.equity = e; ctx.last_profit = lastProfit; ctx.prev = i ? barAt(i - 1) : null;
      onBar(ctx);
    }
    return { worth, share, trades, trips, log, dropped, over, start, end: worth[bars.length - 1], open: shares > 0, fees, loans, leverage, branches: p.branches(), steps: p.steps(), waiting: order ? order.side : null };
  } catch (e) { throw asBotError(e); }
}
export { didYouMean };
