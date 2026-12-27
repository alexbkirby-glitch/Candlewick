# Candlewick

A small, safe part of Python for writing practice trading bots, with a backtest around it that tries hard not to flatter them. Plain JavaScript, no dependencies, no `eval`. Practice money only: it places no real orders.

```python
def setup(ctx):
    ctx.fast = sma(20)
    ctx.slow = sma(50)

def on_bar(ctx):
    fast = ctx.fast.update(ctx.close)
    slow = ctx.slow.update(ctx.close)
    if fast > slow and not ctx.held:
        ctx.buy()
    elif fast < slow and ctx.held:
        ctx.sell()
```

```js
import { runBot } from './engine.js';
const run = runBot(script, bars, { cost: 0.001 });   // bars: [{ d: '2024-01-02', o, h, l, c, v }]
```

| File | What it holds |
| --- | --- |
| `lang.js` | The language: text to tree to closures, with limits on steps and memory |
| `engine.js` | Orders, costs, borrowing, the tools (`sma`, `rsi` ...) and everything on `ctx` |
| `rivals.js` | The bot's own trades moved to random dates, and the figures about a run |
| `job.js` | One run from start to end, with the last part of the history kept back until asked for |
| `templates.js` | 16 scripts to start from |
| `test/` | `node --test test/run.mjs`, and `pytest test` for the comparison with real Python |

## Rules

- What runs here runs in Python too and gives the same answer. What can't is refused with a line number.
- An order given on one day is filled at the next day's open. A script can't see ahead.
- It buys only: no short selling. One series of daily prices at a time, and every order is filled in full, which real markets don't promise.
- Costs come off every dollar traded. Borrowed money costs interest, and can lose more than was put in.
- Run scripts you didn't write in a Web Worker with a time limit. The step limit is the first fence, not the only one. Nobody outside has reviewed this code for security yet.

Past results, real or made up, don't show what a bot will earn. Nothing here is advice.

Licensed under the Apache License 2.0; see `LICENSE`.
