"""
candlewick/test/test_parity.py: a script means here exactly what it means in Python. `pytest candlewick/test`, with node on the path.

lang.js reads a small part of Python itself. Here real Python runs the same text over the same made-up bars, with the tools and
the money rules written out a second time, and every trade, the worth on every day and every note must agree. Then thousands of
random sums, tests, slices and loops are run through both.
"""
import json
import math
import random
import shutil
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

BOTS = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs node")
NAN = float("nan")

RUN = """
import { runBot } from './engine.js'; import { TEMPLATES } from './templates.js'; import { compile } from './lang.js'; import fs from 'fs';
const job = JSON.parse(fs.readFileSync(0, 'utf8')), num = x => (typeof x === 'number' && !Number.isFinite(x) ? String(x) : x);
const out = {};
if (job.bars) { out.bots = {}; for (const t of [...TEMPLATES, ...job.more]) for (const [name, bars] of Object.entries(job.bars)) { const r = runBot(t.code, bars, { cost: job.cost, seed: 5 }); out.bots[t.id + '/' + name] = { code: t.code, trades: r.trades.map(x => [x.i, x.side, x.price, x.money, !!x.why]), worth: [...r.worth], log: r.log.map(x => x.text), over: r.over ? r.over.i : null }; } }
if (job.bits) out.bits = job.bits.map(code => { let got = null; try { const p = compile(code, { builtins: { out: x => { got = x; }, len: x => x.length } }); p.start(); return { v: JSON.parse(JSON.stringify(got, (k, x) => num(x))) }; } catch (e) { return { error: e.message, line: e.line, kind: e.name }; } });
console.log(JSON.stringify(out));
"""


def node(tmp_path, job):
    for f in ("lang.js", "engine.js", "templates.js"):
        shutil.copy(BOTS / f, tmp_path / f)
    (tmp_path / "package.json").write_text('{"type":"module"}')
    (tmp_path / "run.js").write_text(RUN)
    p = subprocess.run(["node", "run.js"], cwd=tmp_path, input=json.dumps(job), capture_output=True, text=True, timeout=120)
    assert p.returncode == 0, p.stderr[-2000:]
    return json.loads(p.stdout)


def made_up(seed, n=900, size=0.012, flat=False):
    r, c, d, out = random.Random(seed), 100.0, date(2018, 1, 1), []
    while len(out) < n:
        if d.weekday() < 5:
            o = c * (1 + r.gauss(0, size / 4)); c = o * (1 + r.gauss(0, size))
            if flat and 300 < len(out) < 420:
                o = c = 100.0
            hi, lo = max(o, c) * (1 + abs(r.gauss(0, size / 3))), min(o, c) * (1 - abs(r.gauss(0, size / 3)))
            if flat and 300 < len(out) < 420:
                hi = lo = 100.0
            if flat:
                o, hi, lo, c = round(o), round(hi), round(lo), round(c)      # prices that tie
            out.append({"d": d.isoformat(), "o": o, "h": hi, "l": lo, "c": c, "v": r.randrange(1, 10**6)})
        d += timedelta(days=1)
    return out


# ── the tools, from their definitions ─────────────────────────────────────────
class Window:
    def __init__(self, n, f): self.n, self.f, self.w = n, f, []
    def update(self, x):
        self.w = (self.w + [x])[-self.n:]
        return self.f(self.w) if len(self.w) == self.n else NAN


def add(w):                       # left to right, as the browser does it (sum() in Python 3.12 is compensated)
    s = 0.0
    for x in w:
        s = s + x
    return s


def spread(w):
    m = add(w) / len(w)
    return math.sqrt(add([(x - m) * (x - m) for x in w]) / len(w))


class Ema:
    def __init__(self, n): self.n, self.k, self.v, self.i = n, 2 / (n + 1), None, 0
    def update(self, x):
        if x != x:
            return NAN
        self.v = x if self.v is None else x * self.k + self.v * (1 - self.k)
        self.i += 1
        return self.v if self.i >= self.n else NAN


class Rsi:
    def __init__(self, n): self.n, self.p, self.u, self.d, self.i = n, None, 0.0, 0.0, 0
    def update(self, x):
        if self.p is None:
            self.p = x
            return NAN
        m, self.p, n = x - self.p, x, self.n
        g, l = max(m, 0), max(-m, 0)
        self.i += 1
        if self.i <= n:
            self.u += g / n; self.d += l / n
            if self.i < n:
                return NAN
        else:
            self.u = (self.u * (n - 1) + g) / n; self.d = (self.d * (n - 1) + l) / n
        if self.d == 0:
            return 50 if self.u == 0 else 100
        return 100 - 100 / (1 + self.u / self.d)


class Atr:
    def __init__(self, n): self.n, self.p, self.v, self.i = n, None, 0.0, 0
    def update(self, h, l, c):
        t = h - l if self.p is None else max(h - l, abs(h - self.p), abs(l - self.p))
        self.p, self.i = c, self.i + 1
        self.v = self.v + t / self.n if self.i <= self.n else (self.v * (self.n - 1) + t) / self.n
        return self.v if self.i >= self.n else NAN


class Above:
    def __init__(self): self.a = self.b = NAN
    def update(self, a, b):
        r = self.a <= self.b and a > b
        self.a, self.b = a, b
        return r


def mulberry(seed):
    a = [seed & 0xFFFFFFFF]
    def imul(x, y): return (x * y) & 0xFFFFFFFF
    def draw():
        a[0] = (a[0] + 0x6D2B79F5) & 0xFFFFFFFF
        t = a[0]
        t = imul(t ^ (t >> 15), t | 1)
        t ^= (t + imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296
    return draw


class Bar:
    def __init__(self, b): self.open, self.high, self.low, self.close, self.volume, self.date = b["o"], b["h"], b["l"], b["c"], b["v"], b["d"]


class Bot:
    """The money rules a second time: orders fill at the next open, cost on every dollar, borrowing at 8% a year."""
    def __init__(self, bars, cost):
        self._bars, self._cost, self._i, self._order = bars, cost, 0, None
        self.cash, self.shares, self.leverage, self.last_profit, self.entry = 10000, 0, 1, None, None
        self.trades, self.worth = [], []

    def buy(self, x=math.inf): self._order = ("buy", x) if x > 0 else None
    def sell(self, x=1): self._order = ("sell", x) if x > 0 else None
    def ago(self, n): return Bar(self._bars[self._i - n]) if self._i >= n else None
    def window(self, field, n): return [getattr(Bar(b), field) for b in self._bars[max(0, self._i - n + 1):self._i + 1]]

    def _fill(self, side, x, px, forced=False):
        c, had = self._cost, self.cash + self.shares * px
        if side == "buy":
            room = max(0, had * self.leverage - self.shares * px) / (1 + c * self.leverage)
            money = room if x == math.inf else min(room, had * x / (1 + c))
            if money <= 0.01:
                return
            n = money / px
            if not self.shares:
                self._had, self._since = had, self._i
            money = n * px
            self.entry = (self.entry * self.shares + money) / (self.shares + n) if self.shares else px
            self.shares += n; self.cash -= money + money * c
        else:
            if self.shares <= 0:
                return
            n = self.shares if x >= 1 else self.shares * x
            money = n * px
            self.shares -= n; self.cash += money - money * c
            if x >= 1 or self.shares * px < 1e-9 * max(1, abs(had)):
                self.shares, self.entry = 0, None
                self.last_profit = self.cash - self._had
        self.trades.append([self._i, side, px, money, forced])

    def run(self, setup, on_bar):
        if setup:
            setup(self)
        forced, over = False, None
        for i, b in enumerate(self._bars):
            self._i = i
            if i and self.cash < 0:
                days = (date.fromisoformat(b["d"]) - date.fromisoformat(self._bars[i - 1]["d"])).days
                self.cash -= -self.cash * 0.08 * days / 365
            if forced:
                self._order = None; self._fill("sell", 1, b["o"], True)
            elif self._order:
                (side, x), self._order = self._order, None
                self._fill(side, x, b["o"])
            self.equity = self.cash + self.shares * b["c"]
            forced = self.shares > 0 and self.equity < 0.05 * self.shares * b["c"]
            self.worth.append(self.equity)
            if not self.shares and self.equity < 10:
                over = i; self.worth += [self.equity] * (len(self._bars) - i - 1)
                break
            for k, v in vars(Bar(b)).items():
                setattr(self, k, v)
            t = date.fromisoformat(b["d"])
            self.year, self.month, self.weekday, self.bar = t.year, t.month, t.weekday(), i
            self.held, self.days_held = self.shares > 0, i - self._since if self.shares > 0 else 0
            self.prev = Bar(self._bars[i - 1]) if i else None
            on_bar(self)
        return over


def in_python(code, bars, cost):
    log = []
    env = {"sma": lambda n: Window(n, lambda w: add(w) / len(w)), "stdev": lambda n: Window(n, spread), "highest": lambda n: Window(n, max),
           "lowest": lambda n: Window(n, min), "ema": Ema, "rsi": Rsi, "atr": Atr, "crossed_above": Above, "random": mulberry(5 * 6151 + 17),
           "sqrt": math.sqrt, "ln": math.log, "exp": math.exp, "log": lambda *a: log.append(" ".join(map(str, a)))}
    exec(code, env)                                                 # our own templates, never a stranger's text
    bot = Bot(bars, cost)
    over = bot.run(env.get("setup"), env["on_bar"])
    return bot, over, log


MORE = [{"id": "everything", "code": '''
"""A note, as chatbots write them."""
LIMIT = 1_000

def middle(xs):
    """The value halfway, by hand."""
    left = xs[:]
    for i in range(len(left)):
        for j in range(i + 1, len(left)):
            if left[j] < left[i]:
                keep = left[i]
                left[i] = left[j]
                left[j] = keep
    return left[len(left) // 2]

def setup(ctx):
    ctx.leverage = 3
    ctx.up = crossed_above()
    ctx.floor = lowest(10)
    ctx.wins = 0
    ctx.seen = [0, 0, 0, 0, 0]

def on_bar(ctx):
    m = middle(ctx.window("close", 9))
    ctx.seen[ctx.weekday] += 1
    low = ctx.floor.update(ctx.close)
    up = ctx.up.update(ctx.close, m)
    if ctx.bar % 100 == 7:
        log("day", ctx.bar, ctx.date, len(ctx.seen), sum(ctx.seen), ctx.held)
    if up and not ctx.held and ctx.prev is not None and ctx.prev.volume != ctx.volume:
        ctx.buy(1.5 if 4 <= ctx.month <= 9 else 0.7)
    elif ctx.held and ctx.days_held >= 3:
        if ctx.close > ctx.entry * 1.02 or ctx.close <= low:
            ctx.sell()
        elif ctx.days_held == 5:
            ctx.sell(0.5)
        else:
            pass
    x = 0
    while True:
        x += 1
        if x < 3:
            continue
        break
'''},
    {"id": "borrower", "code": "def setup(ctx):\n    ctx.leverage = 10\n\ndef on_bar(ctx):\n    if not ctx.held:\n        ctx.buy()\n"}]


def test_every_template_trades_as_in_python(tmp_path):
    bars = {"calm": made_up(1), "wild": made_up(2, size=0.03), "ties": made_up(3, size=0.02, flat=True)}
    got = node(tmp_path, {"bars": bars, "more": MORE, "cost": 0.001})["bots"]
    assert len(got) == 18 * 3
    traded, forced, broke = 0, 0, 0
    for key, js in got.items():
        bot, over, log = in_python(js["code"], bars[key.split("/")[1]], 0.001)
        assert [t[:2] + t[4:] for t in bot.trades] == [t[:2] + t[4:] for t in js["trades"]], key
        for a, b in zip(bot.trades, js["trades"]):
            assert a[2] == b[2] and a[3] == pytest.approx(b[3], rel=1e-9), key
        assert js["worth"] == pytest.approx(bot.worth, rel=1e-8, abs=1e-6), key
        assert js["over"] == over and js["log"] == log, key
        traded += len(bot.trades); forced += sum(t[4] for t in bot.trades); broke += over is not None
    assert traded > 1000 and forced >= 3 and broke >= 1          # or the broker's part was never tried


# ── random bits of the language ───────────────────────────────────────────────
def bit(r, depth=0):
    if depth > 3 or r.random() < 0.25:
        return r.choice(["a", "b", "c", "0", "1", "2", "7", "-3", "0.1", "2.5", "1e3", "True", "xs[1]", "xs[-1]", "len(xs)", "1_000"])
    x, y = bit(r, depth + 1), bit(r, depth + 1)
    return r.choice([f"({x} {r.choice('+-*/')} {y})", f"{x} {r.choice(['+', '-', '*', '/', '//', '%'])} {y}", f"({x} ** {r.choice(['2', '3', '0.5', '-1'])})", f"-{x}",
                     f"({x} {r.choice(['<', '>', '<=', '>=', '==', '!='])} {y})", f"({x} < {y} <= {bit(r, 4)})", f"({x} and {y})", f"({x} or {y})", f"(not {x})",
                     f"({x} if {y} else {bit(r, 4)})", f"xs[{r.choice(['1:', ':2', '-3:', ':-1', '5:', ':'])}]", f"[{x}, {y}]"])


def test_random_sums_agree_with_python(tmp_path):
    r = random.Random(17)
    codes = [f"a = {r.choice([3, 0.3, -7, 1.1])}\nb = {r.choice([2, 0.1, -0.7])}\nc = {r.choice([5, 1.7])}\nxs = [4, 0.2, -1, 6]\nout({bit(r)})\n" for _ in range(6000)]
    ran = both = refused = 0
    for code, js in zip(codes, node(tmp_path, {"bits": codes})["bits"]):
        got = []
        try:
            exec(code, {"out": got.append})
            py = got[0]
        except (ZeroDivisionError, TypeError, OverflowError, IndexError, MemoryError) as e:
            assert "error" in js, (code, type(e).__name__, js)       # Python refuses it: so do we
            refused += 1
            continue
        if "error" in js:                                           # allowed: refusing what Python can do. Never a different answer
            assert js["kind"] == "BotError" and js["line"] == 5, (code, js)
            assert isinstance(py, complex) or "list" in js["error"] or "too large" in js["error"] or "root" in js["error"], (code, py, js)
            continue
        assert js["v"] == pytest.approx(py, rel=1e-12, abs=0) if isinstance(py, float) else js["v"] == py, (code, py, js)
        ran += 1; both += isinstance(py, float)
    assert ran > 4000 and refused > 100 and both > 1000


def test_rounding_and_adding_up_agree(tmp_path):
    (tmp_path / "r").mkdir()
    r = random.Random(4)
    xs = [0.5, 1.5, 2.5, -0.5, -1.5, 2.675, 1.005, 0.125, 0.375, 1e15 + 0.5, 0.0, 12345.6789] + [r.uniform(-1000, 1000) for _ in range(500)] + [round(r.uniform(-50, 50) * 8) / 8 for _ in range(300)]
    lists = [[0.1] * 10, [1e16, 1.0, -1e16], [1, 2, 3], [3.0, 0.1, 0.2]] + [[r.uniform(-1, 1) * 10 ** r.randrange(-3, 6) for _ in range(r.randrange(1, 40))] for _ in range(200)]
    for f in ("lang.js",):
        shutil.copy(BOTS / f, tmp_path / "r" / f)
    (tmp_path / "r" / "package.json").write_text('{"type":"module"}')
    (tmp_path / "r" / "run.js").write_text("import { pyround, pysum } from './lang.js'; import fs from 'fs'; const j = JSON.parse(fs.readFileSync(0, 'utf8')); console.log(JSON.stringify({ r: j.xs.map(x => [0, 1, 2, 5].map(n => pyround(x, n))), s: j.lists.map(l => pysum(l)) }));")
    p = subprocess.run(["node", "run.js"], cwd=tmp_path / "r", input=json.dumps({"xs": xs, "lists": lists}), capture_output=True, text=True, timeout=60)
    got = json.loads(p.stdout)
    assert got["r"] == [[round(x, n) for n in (0, 1, 2, 5)] for x in xs]
    if sys.version_info >= (3, 12):
        assert got["s"] == [sum(l) for l in lists]
