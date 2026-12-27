/**
 * candlewick/rivals.js — what a practice bot is held against, and the figures shown about it. Pure functions.
 *
 * randoms(): the bot's own holdings, moved to random dates. Each stretch it held something keeps its length, its size, its borrowing
 * and its costs; only WHEN changes. If those do about as well, the bot's timing did nothing. A day runs from one open to the next.
 */
import { BORROW, KEEP } from './engine.js';

export const RIVALS = 200, FEW_TRADES = 30;
const DAY = 86400000, day = d => Date.parse(`${d}T00:00:00Z`);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** The stretches a bot held something: { from, days: [{ share, fee }] }, the selling day included. */
export function stretches(run, bars, cost) {
  const fee = new Map(); for (const t of run.trades) fee.set(t.i, (fee.get(t.i) || 0) + (t.money * cost) / Math.max(1e-9, t.after + t.money * cost));
  const out = []; let now = null;
  for (let i = 0; i < bars.length; i++) {
    const held = run.share[i] > 0;
    if (held && !now) { now = { from: i, days: [] }; out.push(now); }
    if (now) now.days.push({ share: held ? run.share[i] : 0, fee: fee.get(i) || 0 });
    if (!held) now = null;
  }
  return out;
}
/** What 1 becomes when the stretches sit at `places` (the first day of each). */
export function play(list, places, bars) {
  let v = 1;
  for (let k = 0; k < list.length; k++) {
    const { days } = list[k];
    for (let j = 0; j < days.length; j++) {
      const i = places[k] + j, { share, fee } = days[j], next = i + 1 < bars.length ? bars[i + 1].o : bars[i].c;
      v *= 1 - fee;
      if (share > 0) { const gone = i + 1 < bars.length && share > 1 ? (share - 1) * BORROW * (day(bars[i + 1].d) - day(bars[i].d)) / DAY / 365 : 0; v *= 1 + share * (next / bars[i].o - 1) - gone; }
      if (!(v > 0)) return 0;
    }
  }
  return v;
}
/** { ends: sorted, beaten } or { why } when moving the dates would say nothing. */
export function randoms(run, bars, { cost, seed = 1, times = RIVALS } = {}) {
  const list = stretches(run, bars, cost), used = list.reduce((s, x) => s + x.days.length, 0), free = bars.length - used;
  if (!list.length) return { why: 'It never bought, so there is nothing to compare.' };
  if (list.length < 3) return { why: 'It bought fewer than three times, so moving its trades around says little.' };
  if (free < bars.length * 0.05) return { why: 'It was invested nearly all the time, so its dates can’t be moved around.' };
  const r = rng(seed * 7717 + 3), ends = [];
  for (let t = 0; t < times; t++) {
    const mixed = [...list]; for (let i = mixed.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [mixed[i], mixed[j]] = [mixed[j], mixed[i]]; }
    const cuts = mixed.map(() => Math.floor(r() * (free + 1))).sort((a, b) => a - b), places = []; let gone = 0;
    mixed.forEach((x, k) => { places.push(cuts[k] + gone); gone += x.days.length; });
    ends.push(play(mixed, places, bars) * run.start);
  }
  ends.sort((a, b) => a - b);
  return { ends, beaten: ends.filter(x => x < run.end).length, middle: ends[Math.floor(ends.length / 2)] };
}

/** The figures about a stretch of a run: from bar `from` (its worth there is the start) to bar `to`. */
export function figures(run, bars, from = 0, to = bars.length - 1) {
  const first = from === 0 ? run.start : run.worth[from], last = run.worth[to], years = (day(bars[to].d) - day(bars[from].d)) / DAY / 365.25;
  let top = first, drop = 0, inside = 0;
  for (let i = from; i <= to; i++) { top = Math.max(top, run.worth[i]); drop = Math.max(drop, top > 0 ? (top - run.worth[i]) / top : 0); if (run.share[i] > 0) inside += 1; }
  const trips = run.trips.filter(t => t.out > from && t.out <= to);
  return { first, last, gain: last / first - 1, yearly: years >= 1 && last > 0 ? (last / first) ** (1 / years) - 1 : null, drop, inside: inside / (to - from + 1), trips: trips.length, wins: trips.filter(t => t.profit > 0).length, forced: trips.filter(t => t.forced).length, years };
}
export { KEEP };
