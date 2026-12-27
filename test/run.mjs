/** candlewick/test/run.mjs: `node --test candlewick/test/run.mjs`. No dependencies. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BORROW, runBot } from '../engine.js';
import { doJob } from '../job.js';
import { play, randoms, stretches } from '../rivals.js';
import { TEMPLATES } from '../templates.js';

function prices(n, seed = 1) {
  let a = seed, c = 100, t = Date.UTC(2020, 0, 1); const r = () => { a = (a * 48271) % 2147483647; return a / 2147483647; }, out = [];
  while (out.length < n) { if (new Date(t).getUTCDay() % 6) { const o = c * (1 + (r() - 0.5) * 0.01); c = o * (1 + (r() - 0.5) * 0.03); out.push({ d: new Date(t).toISOString().slice(0, 10), o, h: Math.max(o, c) * 1.002, l: Math.min(o, c) * 0.998, c, v: 1000 }); } t += 86400000; }
  return out;
}
const flat = (...px) => px.map((p, i) => ({ d: `2024-01-${String(i + 1).padStart(2, '0')}`, o: p, h: p, l: p, c: p }));
const day = body => `def on_bar(ctx):\n${body.split('\n').map(l => `    ${l}`).join('\n')}\n`;
const bars = prices(600), near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

const OUT = {
  constructor: day('x = ctx.constructor'), 'constructor of a list': day('x = [1].constructor'), 'constructor of a function': day('x = abs.constructor("return 1")()'), 'constructor of text': day('x = "a".constructor'),
  proto: day('x = ctx.__proto__'), 'set proto': day('ctx.__proto__ = [1]'), prototype: day('x = log.prototype'), class: day('x = ctx.__class__'), subclasses: day('x = (1).__class__.__bases__'), 'tool insides': 'def setup(ctx):\n    ctx.a = sma(3)\n    x = ctx.a.constructor\ndef on_bar(ctx):\n    pass\n',
  'call and apply': day('ctx.buy.call(1)'), 'bound this': day('x = this'), eval: day('eval("1")'), exec: day('exec("1")'), Function: day('Function("return 1")()'), fetch: day('fetch("https://example.com")'), self: day('self.postMessage(1)'), globalThis: day('x = globalThis'), window: day('x = window'),
  document: day('x = document'), process: day('x = process'), postMessage: day('postMessage(1)'), importScripts: day('importScripts("x")'), open: day('open("/etc/passwd")'), getattr: day('getattr(ctx, "constructor")'), import: 'import os\n', from: 'from os import path\n', 'import in a function': day('__import__("os")'),
  hasOwnProperty: day('x = hasOwnProperty'), toString: day('x = toString()'), valueOf: day('x = ctx.valueOf'), 'key of a list': day('x = [1]["constructor"]'), 'length of a list': day('x = [1].length'), 'push on a list': day('x = [1].push'),
  lambda: day('x = lambda y: y'), class_: 'class A:\n    pass\n', try: day('try:\n    x = 1\nexcept:\n    pass'), global: day('global x'), dict: day('x = {}'), 'f-string': day('x = f"{ctx.close}"'),
};
for (const [name, code] of Object.entries(OUT)) test(`no way out: ${name}`, () => { const r = doJob({ code, bars, cut: 400, cost: 0, seed: 1 }); assert.equal(r.ok, false); assert.ok(r.error.length > 10 && r.line > 0, `${r.error} (line ${r.line})`); assert.doesNotMatch(r.error, /undefined|\[object|native code|TypeError|is not a function/); });

const STEPS = /too many steps/, MEMORY = /too many lists|too long/, INSIDE = /inside each other/;
const HOG = {
  'endless loop': [day('while True:\n    pass'), STEPS], 'loops in loops': [day('for a in range(1000):\n    for b in range(1000):\n        for c in range(1000):\n            pass'), /too many steps|too many lists/], 'big ranges again and again': [day('while True:\n    for a in range(100000):\n        break'), MEMORY],
  'itself, for ever': [`def f():\n    return f()\n${day('f()')}`, /calling each other without end/], 'a list that never stops': [day('x = []\nwhile True:\n    x.append(x)'), /too many steps|too many lists/], 'copies of a list, kept': [day('x = [1, 2, 3]\ny = []\nwhile True:\n    y.append(x[:])\n    x.append(1)'), /too many steps|too many lists/],
  'too many tools': [day('x = []\nwhile True:\n    x.append(sma(500))'), /too many tools/], 'too many kept appends': [day('x = []\nwhile True:\n    x.append(x.append)'), MEMORY],
  'a note of lists in lists in lists': [day('a = [1, 2]\nfor i in range(12):\n    a = [a, a, a, a, a, a, a, a, a, a, a, a]\nlog(a)'), null], 'lists in lists, compared': [day('a = [1]\nb = [1]\nfor i in range(60):\n    a = [a, a]\n    b = [b, b]\nx = a == b'), STEPS], 'a list inside itself': [day('a = []\na.append(a)\nb = []\nb.append(b)\nlog(a)\nx = a == b'), INSIDE],
  'a list that grows each day': [`def setup(ctx):\n    ctx.l = []\n${day('for i in range(50000):\n    ctx.l.append(i)')}`, /too many steps|too many lists/], 'text that doubles': [day('x = "aaaaaaaaaa"\nwhile True:\n    x = x + x'), MEMORY], 'a big power': [day('x = 10 ** 100000'), /too large/],
  'deep brackets': [day(`x = ${'('.repeat(9000)}1${')'.repeat(9000)}`), INSIDE], 'deep minus': [day(`x = ${'-'.repeat(15000)}1`), INSIDE], 'deep lists': [day(`x = ${'['.repeat(9000)}${']'.repeat(9000)}`), INSIDE], 'deep not': [day(`x = ${'not '.repeat(4500)}1`), INSIDE], 'deep calls': [day(`x = ${'abs('.repeat(3500)}1${')'.repeat(3500)}`), INSIDE],
  'long sum': [day(`x = ${Array(9000).fill('1').join('+')}`), null], 'long dots': [day(`x = ctx${'.prev'.repeat(3500)}`), /.*/], 'deep ifs': [`def on_bar(ctx):\n${Array.from({ length: 150 }, (_, i) => `${' '.repeat(i + 1)}if True:`).join('\n')}\n${' '.repeat(151)}pass\n`, null], 'far too long': [`# ${'x'.repeat(20000)}\n${day('pass')}`, /20,000 characters/],
};
for (const [name, [code, why]] of Object.entries(HOG)) test(`kept in bounds: ${name}`, () => {                          // null: harmless, so running it is as good as refusing it
  const t = Date.now(), r = doJob({ code, bars, cut: 400, cost: 0, seed: 1 }); if (why) assert.equal(r.ok, false); if (!r.ok) { assert.match(r.error, why || /inside each other|too long/); assert.doesNotMatch(r.error, /Maximum call|Invalid array|undefined|TypeError/); }
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

test('what is worked out for the bot can not be changed', () => { for (const k of ['close', 'cash', 'equity', 'held', 'shares', 'buy', 'prev']) assert.throws(() => runBot(day(`ctx.${k} = 1`), bars), /can’t be changed/); assert.throws(() => runBot(day('ctx.leverage = 5'), bars), /in setup/); assert.throws(() => runBot('def setup(ctx):\n    ctx.leverage = 50\n' + day('pass'), bars), /1 to 10/); assert.throws(() => runBot(day('ctx.prev.close = 1\n') , flat(1, 2, 3))); });
test('a tool or a price list handed out can not change the prices', () => { const before = JSON.stringify(bars); runBot(day('w = ctx.window("close", 5)\nw[0] = 1\nif not ctx.held:\n    ctx.buy()'), bars); assert.equal(JSON.stringify(bars), before); });
test('a place in a list is worked out once when a value is added to it', () => { const r = runBot('N = [0]\ndef f():\n    N[0] += 1\n    return 0\ndef on_bar(ctx):\n    l = [5, 7]\n    l[f()] += 1\n    ctx.n = 2\n    ctx.n *= 3\n    log(N[0], l, ctx.n)\n', flat(1)); assert.equal(r.log[0].text, '1 [6, 7] 6'); });
test('nothing is left behind for the next run', () => { const own = Object.getOwnPropertyNames(Object.prototype).length; runBot(day('ctx.toString = 1\nctx.valueOf = 2\nconstructor = 3'), bars); assert.equal(Object.getOwnPropertyNames(Object.prototype).length, own); assert.equal({}.constructor, Object); });

test('later prices change nothing earlier, for every template', () => {
  const other = [...bars.slice(0, 400), ...prices(200, 99).map((b, i) => ({ ...b, d: bars[400 + i].d }))];
  for (const t of TEMPLATES) { const a = runBot(t.code, bars), b = runBot(t.code, other), early = r => r.trades.filter(x => x.i < 400); assert.deepEqual(early(a), early(b), t.id); assert.deepEqual([...a.worth.slice(0, 400)], [...b.worth.slice(0, 400)], t.id); }
});
test('there is no looking ahead', () => { for (const c of ['x = ctx.ago(-1)', 'x = ctx.window("close", -3)', 'x = ctx.next']) assert.throws(() => runBot(day(c), bars)); });
test('the hidden part is not used until it is opened, and opening it leaves the first part as it was', () => {
  for (const t of TEMPLATES) { const j = { code: t.code, bars, cut: 420, cost: 0.001, seed: 4 }, a = doJob(j), b = doJob({ ...j, open: true }); assert.equal(a.worth.length, 420); assert.equal(a.bot.hidden, null); assert.ok(b.bot.hidden); assert.deepEqual(a.bot.seen, b.bot.seen, t.id); assert.deepEqual(a.randoms, b.randoms, t.id); }
});

test('an order is filled at the next open, with the cost taken out', () => {
  const b = flat(100, 110, 121); b[1].o = 105; const r = runBot(day('if ctx.bar == 0:\n    ctx.buy()'), b, { cost: 0.01 });
  assert.equal(r.trades.length, 1); assert.equal(r.trades[0].price, 105); assert.equal(r.trades[0].i, 1); near(r.worth[2], 10000 / 1.01 / 105 * 121); near(r.fees, 10000 / 1.01 * 0.01);
});
test('an order on the last day is not filled', () => { const r = runBot(day('if ctx.bar == 2:\n    ctx.buy()'), flat(1, 2, 3)); assert.equal(r.trades.length, 0); assert.equal(r.waiting, 'buy'); });
test('borrowed money costs interest and can lose more than all of it', () => {
  const lev = 'def setup(ctx):\n    ctx.leverage = 5\n' + day('if ctx.bar == 0:\n    ctx.buy()');
  const still = runBot(lev, flat(100, 100, 100), { cost: 0 }); near(still.end, 10000 - 40000 * BORROW / 365); near(still.loans, 40000 * BORROW / 365);
  const gap = runBot(lev, flat(100, 100, 70, 60, 60), { cost: 0 }); assert.ok(gap.over && gap.over.worth < 0); assert.equal(gap.trades.at(-1).why, 'closed by the broker'); near(gap.end, 10000 - 500 * 40 - gap.loans);
});
test('the rivals are the bot’s own trades: put back in their places, they give its own result', () => {
  for (const id of ['cross', 'rsi-revert', 'breakout']) { const code = TEMPLATES.find(t => t.id === id).code, run = runBot(code, bars, { cost: 0.001 }), list = stretches(run, bars, 0.001); if (list.length) near(play(list, list.map(x => x.from), bars) * run.start, run.end, 0.01); }
});
test('the same seed gives the same rivals, and a bot that never bought has none', () => { const run = runBot(TEMPLATES.find(t => t.id === 'rsi-revert').code, bars); assert.deepEqual(randoms(run, bars, { cost: 0.001, seed: 3 }), randoms(run, bars, { cost: 0.001, seed: 3 })); assert.ok(randoms(runBot(day('pass'), bars), bars, { cost: 0 }).why); });
test('every template runs, and says what it teaches', () => { assert.equal(new Set(TEMPLATES.map(t => t.id)).size, TEMPLATES.length); for (const t of TEMPLATES) { assert.ok(doJob({ code: t.code, bars, cut: 420, open: true, cost: 0.001, seed: 1 }).ok, t.id); assert.ok(t.lesson.length > 20); } });
