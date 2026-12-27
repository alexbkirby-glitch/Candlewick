/**
 * candlewick/templates.js — the scripts a writer can start from. `lesson`: what each shows. `old`: a classic rule; the others were
 * chosen for what they teach. Each keeps its settings at the top and runs in real Python too.
 */
const T = (id, name, lesson, code, old = false) => ({ id, name, lesson, code: `${code.trim()}\n`, old });

export const TEMPLATES = [
  T('blank', 'Blank, with notes', 'Where everything goes. It does nothing until you write a rule.', `
# Runs once, before the first day. Keep things on ctx.
def setup(ctx):
    ctx.average = sma(50)

# Runs after every day closes. An order is filled at the next day's price.
def on_bar(ctx):
    average = ctx.average.update(ctx.close)

    # Try it: take the # away from the two lines below.
    # if ctx.close > average and not ctx.held:
    #     ctx.buy()
`),
  T('hold', 'Buy and hold', 'Buy once and do nothing. The one to beat, and most bots don’t.', `
def on_bar(ctx):
    if not ctx.held:
        ctx.buy()
`),
  T('coin', 'Coin flip', 'What luck looks like. Run it on new prices a few times: some runs look like skill.', `
CHANCE = 0.05    # chance of changing its mind on any day

def on_bar(ctx):
    if random() < CHANCE:
        if ctx.held:
            ctx.sell()
        else:
            ctx.buy()
`),
  T('monthly', 'Same amount every month', 'No signal at all: a fixed sum goes in each month until the money is used up.', `
AMOUNT = 200    # dollars a month

def setup(ctx):
    ctx.last_month = 0

def on_bar(ctx):
    if ctx.month != ctx.last_month:
        ctx.last_month = ctx.month
        if ctx.cash > 1:    # the last sum may be a little smaller
            ctx.buy(AMOUNT / ctx.equity)
`),
  T('cross', 'Moving average crossover', 'In while the short average is above the long one. Late by design: averages follow, they don’t lead.', `
FAST = 20
SLOW = 50

def setup(ctx):
    ctx.fast = sma(FAST)
    ctx.slow = sma(SLOW)

def on_bar(ctx):
    fast = ctx.fast.update(ctx.close)
    slow = ctx.slow.update(ctx.close)
    if fast > slow and not ctx.held:
        ctx.buy()
    elif fast < slow and ctx.held:
        ctx.sell()
`, true),
  T('rsi-cross', 'RSI threshold cross', 'Buys on the day RSI drops through 30, sells on the day it climbs through 70. Watch how long it waits.', `
DAYS = 14
LOW = 30
HIGH = 70

def setup(ctx):
    ctx.rsi = rsi(DAYS)
    ctx.before = None

def on_bar(ctx):
    now = ctx.rsi.update(ctx.close)
    before = ctx.before
    ctx.before = now
    if before is None:
        return
    if before >= LOW and now < LOW and not ctx.held:
        ctx.buy()
    elif before <= HIGH and now > HIGH and ctx.held:
        ctx.sell()
`, true),
  T('rsi-revert', 'RSI mean reversion', 'Buys when RSI is low, sells when it is high. In a long slide it buys early and sits there.', `
DAYS = 14
LOW = 30
HIGH = 65

def setup(ctx):
    ctx.rsi = rsi(DAYS)

def on_bar(ctx):
    now = ctx.rsi.update(ctx.close)
    if now <= LOW and not ctx.held:
        ctx.buy()
    elif now >= HIGH and ctx.held:
        ctx.sell()
`, true),
  T('bands', 'Bollinger bands', 'Buys at the lower band, sells at the upper one. The bands widen just when prices run away.', `
DAYS = 20
WIDTH = 2.0

def setup(ctx):
    ctx.middle = sma(DAYS)
    ctx.spread = stdev(DAYS)

def on_bar(ctx):
    middle = ctx.middle.update(ctx.close)
    spread = ctx.spread.update(ctx.close)
    if ctx.close <= middle - WIDTH * spread and not ctx.held:
        ctx.buy()
    elif ctx.close >= middle + WIDTH * spread and ctx.held:
        ctx.sell()
`, true),
  T('macd', 'MACD signal cross', 'In while MACD is above its signal line. It trades often, so watch what costs take.', `
FAST = 12
SLOW = 26
SIGNAL = 9

def setup(ctx):
    ctx.fast = ema(FAST)
    ctx.slow = ema(SLOW)
    ctx.signal = ema(SIGNAL)

def on_bar(ctx):
    macd = ctx.fast.update(ctx.close) - ctx.slow.update(ctx.close)
    signal = ctx.signal.update(macd)
    if macd > signal and not ctx.held:
        ctx.buy()
    elif macd < signal and ctx.held:
        ctx.sell()
`, true),
  T('dip', 'Drop below the average', 'Buys a fall of 3% below the average and sells the recovery. It has no answer to a fall that goes on.', `
DAYS = 20
DROP = 3.0       # percent below the average to buy
RECOVER = 1.0    # percent below the average to sell

def setup(ctx):
    ctx.average = sma(DAYS)

def on_bar(ctx):
    average = ctx.average.update(ctx.close)
    gap = 100 * (ctx.close / average - 1)
    if gap <= -DROP and not ctx.held:
        ctx.buy()
    elif gap >= -RECOVER and ctx.held:
        ctx.sell()
`, true),
  T('breakout', 'Breakout with a trailing stop', 'Buys a new 20-day high, sells after a 5% fall from the peak. Many small losses, a few long rides.', `
DAYS = 20
STOP = 5.0    # percent below the highest close since buying

def setup(ctx):
    ctx.top = highest(DAYS)
    ctx.old_top = None
    ctx.peak = 0

def on_bar(ctx):
    old_top = ctx.old_top
    ctx.old_top = ctx.top.update(ctx.close)
    if ctx.held:
        ctx.peak = max(ctx.peak, ctx.close)
        if ctx.close < ctx.peak * (1 - STOP / 100):
            ctx.sell()
    elif old_top is not None and ctx.close > old_top:
        ctx.peak = ctx.close
        ctx.buy()
`, true),
  T('year', 'Twelve-month trend', 'Looks once a month: is the price above where it was a year ago? A slow rule with few trades and low costs.', `
LOOK_BACK = 250    # trading days, about a year

def setup(ctx):
    ctx.last_month = 0

def on_bar(ctx):
    if ctx.month == ctx.last_month:
        return
    ctx.last_month = ctx.month
    then = ctx.ago(LOOK_BACK)
    if then is None:
        return
    if ctx.close > then.close and not ctx.held:
        ctx.buy()
    elif ctx.close <= then.close and ctx.held:
        ctx.sell()
`),
  T('dip-in-trend', 'Buy dips only in an uptrend', 'Two rules joined: a quick drop, but only above the 200-day average. Each added rule leaves fewer trades to judge by.', `
TREND = 200
QUICK = 5
LOW = 30
HIGH = 60

def setup(ctx):
    ctx.trend = sma(TREND)
    ctx.quick = rsi(QUICK)

def on_bar(ctx):
    trend = ctx.trend.update(ctx.close)
    quick = ctx.quick.update(ctx.close)
    if ctx.close > trend and quick < LOW and not ctx.held:
        ctx.buy()
    elif ctx.held and (quick > HIGH or ctx.close < trend):
        ctx.sell()
`),
  T('steady-risk', 'Smaller when prices jump around', 'Same entry as the crossover, but it puts in less when daily moves are large. The aim is a steadier ride, not a higher return.', `
FAST = 20
SLOW = 50
DAILY_RISK = 0.5    # percent of its worth it is ready to see move on a usual day

def setup(ctx):
    ctx.fast = sma(FAST)
    ctx.slow = sma(SLOW)
    ctx.range = atr(20)

def on_bar(ctx):
    fast = ctx.fast.update(ctx.close)
    slow = ctx.slow.update(ctx.close)
    usual = 100 * ctx.range.update(ctx.high, ctx.low, ctx.close) / ctx.close
    if fast > slow and not ctx.held and usual > 0:
        ctx.buy(min(1, DAILY_RISK / usual))
    elif fast < slow and ctx.held:
        ctx.sell()
`),
  T('grid', 'Grid bot', 'Buys a slice at every step down and sells it a step up. Lots of small wins, until a long slide leaves it full of losers.', `
STEP = 3.0     # percent between the lines of the grid
SLICES = 10    # how many slices its money is cut into

def setup(ctx):
    ctx.bought = []    # the price of every slice it holds

def on_bar(ctx):
    price = ctx.close
    if len(ctx.bought) == 0:
        ctx.bought.append(price)
        ctx.buy(1 / SLICES)
        return
    lowest_buy = ctx.bought[-1]
    if price <= lowest_buy * (1 - STEP / 100) and len(ctx.bought) < SLICES:
        ctx.bought.append(price)
        ctx.buy(1 / SLICES)
    elif price >= lowest_buy * (1 + STEP / 100):
        ctx.sell(1 / len(ctx.bought))
        ctx.bought.pop()
`),
  T('double', 'Double after every loss', 'Borrows, and doubles its stake after each loss to win it all back. It wins about 7 trades in 10 and can still lose nearly everything.', `
FIRST = 1.0     # first stake: all of its own money
GOAL = 1.0      # percent up to take the win
STOP = 3.0      # percent down to take the loss

def setup(ctx):
    ctx.leverage = 10    # it may borrow up to ten times its own money
    ctx.stake = FIRST
    ctx.counted = True

def on_bar(ctx):
    if ctx.held:
        ctx.counted = False
        change = 100 * (ctx.close / ctx.entry - 1)
        if change >= GOAL or change <= -STOP:
            ctx.sell()
        return
    if not ctx.counted:
        ctx.counted = True
        if ctx.last_profit < 0:
            ctx.stake = min(10, ctx.stake * 2)
        else:
            ctx.stake = FIRST
    ctx.buy(ctx.stake)
`),
];
export const byId = id => TEMPLATES.find(t => t.id === id);
