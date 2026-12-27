/** candlewick/job.js — one press of Run, worked out from start to end. The worker calls it; so do the tests. */
import { runBot } from './engine.js';
import { figures, randoms } from './rivals.js';

const HOLD = 'def on_bar(ctx):\n    if not ctx.held:\n        ctx.buy()\n';
/** job: { code, bars, cut, open, cost, seed }. Until `open`, the bars from `cut` on are not even looked at. */
export function doJob({ code, bars: all, cut, open = false, cost, seed }) {
  const bars = open ? all : all.slice(0, cut);
  try {
    const run = runBot(code, bars, { cost, seed }), free = cost ? runBot(code, bars, { cost: 0, seed }) : run, hold = runBot(HOLD, bars, { cost });
    const about = r => ({ all: figures(r, bars), seen: figures(r, bars, 0, cut - 1), hidden: open ? figures(r, bars, cut - 1) : null });
    const seenOnly = open ? runBot(code, all.slice(0, cut), { cost, seed }) : run;
    return { ok: true, bot: about(run), hold: about(hold), free: about(free), randoms: randoms(seenOnly, all.slice(0, cut), { cost, seed }), worth: [...run.worth], held: [...hold.worth], trades: run.trades.map(({ i, d, side, price, money, after, why }) => ({ i, d, side, price, money, after, why: why || null })),
      log: run.log, dropped: run.dropped, over: run.over, stillIn: run.open, waiting: run.waiting, fees: run.fees, loans: run.loans, leverage: run.leverage, branches: run.branches };
  } catch (e) { return { ok: false, error: e.message, line: e.line || 0 }; }
}
