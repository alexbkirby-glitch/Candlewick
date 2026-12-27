/**
 * candlewick/lang.js — a language for practice trading bots: a small part of Python, read by our own code.
 *
 *   compile(src, { builtins, setAttr, steps, cells })  ->  { fn(name), branches(), steps() }   or throws BotError
 *
 * The text becomes a tree and the tree becomes closures. Nothing is ever handed to eval or Function, so a script can reach
 * only what `builtins` and the host's objects hold: no page, no network, no clock. A page needs no looser Content-Security-Policy for it.
 *
 * RULE: what runs here runs in Python too and gives the same answer; what can't is refused with a line number, never done
 * differently. The parity test holds both to that with real Python. JavaScript can't tell 3 from 3.0, so three things are
 * looser: 4 / 2 may be used as a place in a list, 3.0 prints as 3, and sum() of a list that starts with whole numbers and goes on
 * with fractions can differ in the last digit.
 *
 * Names are looked up as OWN properties only, or `x.constructor` would find one. This file imports nothing: node runs it as it is.
 */
export class BotError extends Error {
  constructor(msg, line = 0) { super(msg); this.name = 'BotError'; this.line = line; }
}
export const MAX_CHARS = 20000, MAX_TEXT = 2000;
const WORDS = new Set(['def', 'if', 'elif', 'else', 'for', 'in', 'while', 'return', 'pass', 'break', 'continue', 'and', 'or', 'not', 'is', 'True', 'False', 'None']);
const NOT_HERE = {
  import: 'Nothing can be imported here. Everything you can use is in the list of functions.', from: 'Nothing can be imported here. Everything you can use is in the list of functions.',
  class: 'Classes are not part of this language. Keep what you need on ctx, as in ctx.peak = 0.', lambda: 'lambda is not part of this language. Write a def instead.',
  global: 'global is not part of this language. Keep what should last on ctx, as in ctx.peak = 0.', nonlocal: 'nonlocal is not part of this language. Keep what should last on ctx.',
};
for (const w of ['try', 'except', 'finally', 'raise', 'with', 'as', 'yield', 'async', 'await', 'del', 'assert']) NOT_HERE[w] = `"${w}" is not part of this language.`;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TOKEN = /[ \t]*(?:(#.*)|((?:\d[\d_]*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|("[^"]*"|'[^']*')|(\*\*=|\/\/=|\*\*|\/\/|->|[<>=!+\-*/%]=|[-+*/%<>=()[\]{},.:;])|(\S))/y;

function lex(src) {
  const text = String(src).replace(/\r\n?/g, '\n');
  if (text.length > MAX_CHARS) throw new BotError(`That is over ${MAX_CHARS.toLocaleString('en-US')} characters.`, 1);
  const out = [], indents = [0], lines = text.split('\n');
  let depth = 0, doc = null;
  lines.forEach((raw, i) => {
    const line = i + 1;
    if (doc) { if (raw.includes(doc)) { if (raw.slice(raw.indexOf(doc) + 3).trim()) throw new BotError('Nothing may follow a note in triple quotes on the same line.', line); doc = null; } return; }
    const s = raw.replace(/\t/g, '    ').trimEnd(), body = s.trimStart();
    if (!depth) {
      if (!body || body[0] === '#') return;
      const n = s.length - body.length;
      if (n > indents[indents.length - 1]) { indents.push(n); out.push({ t: 'IN', line }); }
      while (n < indents[indents.length - 1]) { indents.pop(); out.push({ t: 'OUT', line }); }
      if (n !== indents[indents.length - 1]) throw new BotError('This line is indented differently from the lines it belongs with.', line);
      const q = body.slice(0, 3);
      if (q === '"""' || q === "'''") {                        // a note, as chatbots like to write them: it does nothing
        const end = body.indexOf(q, 3);
        if (end >= 0 && body.slice(end + 3).trim()) throw new BotError('Nothing may follow a note in triple quotes on the same line.', line);
        if (end < 0) doc = q;
        out.push({ t: 'pass', line }, { t: 'NL', line }); return;
      }
    }
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < s.length) {
      const from = TOKEN.lastIndex, m = TOKEN.exec(s);
      if (!m) { TOKEN.lastIndex = 0; throw new BotError(`I can’t read "${s.slice(from).trim().slice(0, 20)}".`, line); }
      const at = TOKEN.lastIndex;
      if (m[1]) break;
      if (m[2]) {
        if (/^0\d/.test(m[2]) || /_$|__|_\./.test(m[2]) || /[A-Za-z_]/.test(s[at] || '')) throw new BotError(`I can’t read the number at "${s.slice(at - m[2].length).split(/\s/)[0].slice(0, 20)}".`, line);
        out.push({ t: 'num', v: Number(m[2].replace(/_/g, '')), line });
      } else if (m[3]) {
        if (/^["']/.test(s[at] || '')) throw new BotError(`Text with "${m[3]}" in front of it is not part of this language. To write several things, use log(a, b, c).`, line);
        if (own(NOT_HERE, m[3])) throw new BotError(NOT_HERE[m[3]], line);
        if (m[3].startsWith('__')) throw new BotError('Names can’t start with two underscores.', line);
        out.push({ t: WORDS.has(m[3]) ? m[3] : 'name', v: m[3], line });
      } else if (m[4]) {
        if (m[4].includes('\\')) throw new BotError('A backslash inside text is not part of this language.', line);
        out.push({ t: 'text', v: m[4].slice(1, -1), line });
      } else if (m[5]) {
        if (m[5] === ';') throw new BotError('Put each step on a line of its own, without ";".', line);
        if (m[5] === '{' || m[5] === '}') throw new BotError('Curly brackets are not part of this language. Keep things in a list, or on ctx.', line);
        if (m[5] === '->') throw new BotError('Leave out the "->" part: this language doesn’t use type hints.', line);
        if (m[5] === '(' || m[5] === '[') depth += 1;
        if (m[5] === ')' || m[5] === ']') { depth -= 1; if (depth < 0) throw new BotError(`There is a "${m[5]}" with nothing to close.`, line); }
        out.push({ t: m[5], line });
      } else throw new BotError(m[6] === '"' || m[6] === "'" ? 'This text has no closing quote.' : m[6] === '\\' ? 'A backslash is not part of this language. Put a long sum inside brackets instead.' : `I can’t read "${m[6]}".`, line);
    }
    if (!depth) out.push({ t: 'NL', line });
  });
  if (doc) throw new BotError('A note in triple quotes is never closed.', lines.length);
  if (depth) throw new BotError('A bracket is opened and never closed.', out.length ? out[out.length - 1].line : 1);
  while (indents.length > 1) { indents.pop(); out.push({ t: 'OUT', line: lines.length }); }
  out.push({ t: 'END', line: lines.length });
  return out;
}

const SHOWN = { NL: 'the end of the line', END: 'the end of the script', IN: 'an indented line', OUT: 'the end of the indented part' };
const COMPARE = ['<', '>', '<=', '>=', '==', '!=', 'is'];

export function parse(src) {
  const T = lex(src);
  let i = 0, nest = 0, wrapped = 0, loops = 0, inDef = false;
  const at = t => T[i].t === t;
  const shown = x => SHOWN[x.t] || `"${x.v ?? x.t}"`;
  const eat = (t, why) => { if (!at(t)) throw new BotError(why || `I expected ${SHOWN[t] || `"${t}"`} here, and found ${shown(T[i])}.`, T[i].line); i += 1; return T[i - 1]; };
  const deeper = f => { nest += 1; if (nest > 60) throw new BotError('Too many things inside each other on this line. Split it up.', T[i].line); const r = f(); nest -= 1; return r; };
  const chain = (ops, next) => () => { let a = next(), n = 0; while (ops.includes(T[i].t)) { const o = T[i]; i += 1; n += 1; if (n > 200) throw new BotError('That sum is too long. Split it up.', o.line); a = { k: 'math', o: o.t, a, b: next(), line: o.line }; } return a; };
  const expr = () => deeper(() => {
    const a = or();
    if (!at('if')) return a;
    const line = T[i].line; i += 1; const c = or(); eat('else', 'A one-line "if" needs an "else": x if test else y.');
    return { k: 'pick', c, a, b: expr(), line };
  });
  const joined = (word, next) => () => { let a = next(), n = 0; while (at(word)) { const { line } = T[i]; i += 1; n += 1; if (n > 200) throw new BotError('That test is too long. Split it up.', line); a = { k: word, a, b: next(), line }; } return a; };
  const not = () => { if (!at('not')) return compare(); const { line } = T[i]; i += 1; return { k: 'not', a: deeper(not), line }; };
  const and = joined('and', not), or = joined('or', and);
  const compare = () => {
    const a = plus(), rest = [], { line } = T[i];
    while (COMPARE.includes(T[i].t)) {
      let o = T[i].t; i += 1;
      if (o === 'is') { if (at('not')) { i += 1; o = 'is not'; } if (!['None', 'True', 'False'].includes(T[i].t)) throw new BotError('"is" works only with None, True and False. Use == to compare.', T[i].line); }
      rest.push([o, plus()]);
    }
    if (at('in') || (at('not') && T[i + 1].t === 'in')) throw new BotError('"in" works only in a for loop here.', T[i].line);
    if (at('=') && wrapped) throw new BotError('One "=" stores a value. To compare, use "==". Values by name, as in sma(n=20), are not part of this language: write sma(20).', T[i].line);
    return rest.length ? { k: 'compare', a, rest, line } : a;
  };
  const sign = () => { if (at('-') || at('+')) { const o = T[i]; i += 1; const a = deeper(sign); return { k: 'sign', o: o.t, a, line: o.line }; } return power(); };
  const times = chain(['*', '/', '//', '%'], sign), plus = chain(['+', '-'], times);
  const power = () => { const a = after(); if (!at('**')) return a; const { line } = T[i]; i += 1; return { k: 'math', o: '**', a, b: deeper(sign), line }; };
  const list = (close, what) => { const out = []; wrapped += 1; while (!at(close)) { out.push(what()); if (at('for')) throw new BotError('A loop inside a list is not part of this language. Write a for loop and append.', T[i].line); if (!at(close)) eat(','); } wrapped -= 1; i += 1; return out; };
  const after = () => {
    let a = atom(), n = 0;
    for (;;) {
      const { line } = T[i];
      n += 1; if (n > 60) throw new BotError('Too many things in a row here. Split it up.', line);
      if (at('.')) { i += 1; a = { k: 'attr', a, n: eat('name', 'A name belongs after the dot.').v, line }; }
      else if (at('(')) { i += 1; if (a.k === 'attr') a.called = true; a = { k: 'call', f: a, args: list(')', expr), line }; }
      else if (at('[')) {
        i += 1; const from = at(':') ? null : expr();
        if (at(':')) { i += 1; const to = at(']') ? null : expr(); if (at(':')) throw new BotError('A step inside [ : : ] is not part of this language.', line); eat(']'); a = { k: 'slice', a, from, to, line }; } else { eat(']'); a = { k: 'place', a, x: from, line }; }
      } else return a;
    }
  };
  const atom = () => {
    const x = T[i]; i += 1;
    switch (x.t) {
      case 'num': case 'text': return { k: 'value', v: x.v, line: x.line };
      case 'True': return { k: 'value', v: true, line: x.line };
      case 'False': return { k: 'value', v: false, line: x.line };
      case 'None': return { k: 'value', v: null, line: x.line };
      case 'name': return { k: 'name', n: x.v, line: x.line };
      case '(': { wrapped += 1; const e = expr(); wrapped -= 1; if (at(',')) throw new BotError('Several values in round brackets are not part of this language. Use a list: [a, b].', x.line); eat(')'); return e; }
      case '[': return { k: 'list', a: list(']', expr), line: x.line };
      default: throw new BotError(`I didn’t expect ${shown(x)} here.`, x.line);
    }
  };
  const block = () => {
    eat(':', T[i].t === '=' ? 'One "=" stores a value. To compare, use "==".' : `This line needs a ":" at the end; I found ${shown(T[i])}.`);
    if (!at('NL')) throw new BotError('Put what belongs to it on the next line, indented.', T[i].line);
    i += 1; eat('IN', 'The next line has to be indented (four spaces).');
    const b = []; deeper(() => { while (!at('OUT')) b.push(step()); }); i += 1; return b;
  };
  const loop = () => { loops += 1; const b = block(); loops -= 1; if (at('else')) throw new BotError('"else" after a loop is not part of this language.', T[i].line); return b; };
  const ifs = () => {                                         // a loop, not a call for each elif, so a long list of them is fine
    const first = { k: 'if', arms: [], other: [], line: T[i].line };
    for (;;) {
      const { line } = T[i]; i += 1; const c = expr(); first.arms.push({ c, b: block(), line });
      if (at('elif')) continue;
      if (at('else')) { i += 1; first.other = block(); }
      return first;
    }
  };
  const step = () => {
    const { t, line } = T[i];
    if (t === 'IN') throw new BotError('This line is indented for no reason.', line);
    if (t === 'def') {
      if (inDef || nest) throw new BotError('A def can’t sit inside something else here. Move it to the left edge.', line);
      i += 1; const n = eat('name', 'A function needs a name.').v; eat('(');
      const ps = list(')', () => { const p = eat('name').v; if (at('=') || at(':')) throw new BotError('Only plain names go in these brackets: no "=" and no type hints.', line); return p; });
      if (new Set(ps).size !== ps.length) throw new BotError('Two of these names are the same.', line);
      inDef = true; const outer = loops; loops = 0; const b = block(); inDef = false; loops = outer;
      return { k: 'def', n, ps, b, line };
    }
    if (t === 'if') return ifs();
    if (t === 'elif' || t === 'else') throw new BotError(`This "${t}" has no "if" above it at the same indent.`, line);
    if (t === 'while') { i += 1; const c = expr(); return { k: 'while', c, b: loop(), line }; }
    if (t === 'for') { i += 1; const n = eat('name').v; if (at(',')) throw new BotError('A for loop takes one name here.', line); eat('in'); const s = expr(); return { k: 'for', n, s, b: loop(), line }; }
    if (t === 'return') { if (!inDef) throw new BotError('"return" belongs inside a def.', line); i += 1; const v = at('NL') ? null : expr(); eat('NL'); return { k: 'return', v, line }; }
    if (t === 'pass') { i += 1; eat('NL'); return { k: 'pass', line }; }
    if (t === 'break' || t === 'continue') { if (!loops) throw new BotError(`"${t}" belongs inside a loop.`, line); i += 1; eat('NL'); return { k: t, line }; }
    const a = expr(), m = /^(\*\*|\/\/|[-+*/%])=$/.exec(T[i].t);
    if (at('=') || m) {
      if (!['name', 'attr', 'place'].includes(a.k)) throw new BotError('I can’t store a value in that.', line);
      i += 1; let v = expr();
      if (at('=')) throw new BotError('Store one value at a time.', line);
      if (m && a.k === 'name') v = { k: 'math', o: m[1], a, b: v, line };
      eat('NL', at(',') ? 'Store one value at a time.' : undefined); return { k: 'store', a, v, o: m && a.k !== 'name' ? m[1] : null, line };
    }
    if (at(',')) throw new BotError('Store one value at a time.', line);
    if (at(':')) throw new BotError('Leave out the type hint after ":".', line);
    eat('NL'); return { k: 'do', a, line };
  };
  const all = []; while (!at('END')) all.push(step());
  return all;
}

const kind = x => (x === null || x === undefined ? 'None' : typeof x === 'number' ? 'a number' : typeof x === 'boolean' ? 'True or False' : typeof x === 'string' ? 'text' : Array.isArray(x) ? 'a list' : typeof x === 'function' ? 'a function (did you forget the brackets?)' : 'something that is not a number');
export const num = (x, line = 0) => { if (typeof x === 'number') return x; if (typeof x === 'boolean') return x ? 1 : 0; throw new BotError(`This needs a number, and got ${kind(x)}.`, line); };
/** What Python prints for it, near enough for notes. It stops after 400 values, so lists inside lists inside lists can't take for ever. */
export const say = (x, left = { n: 400 }) => ((left.n -= 1) < 0 ? '…' : x === null || x === undefined ? 'None' : x === true ? 'True' : x === false ? 'False' : typeof x === 'number' ? (Number.isNaN(x) ? 'not ready' : String(Number.isInteger(x) ? x : Number(x.toPrecision(10)))) : typeof x === 'string' ? x : Array.isArray(x) ? `[${x.slice(0, 20).map(y => say(y, left)).join(', ')}${x.length > 20 ? ', …' : ''}]` : 'a tool');
const truth = x => (x === null || x === undefined ? false : Array.isArray(x) || typeof x === 'string' ? x.length > 0 : typeof x === 'number' ? x !== 0 : typeof x === 'boolean' ? x : true);
const zero = line => { throw new BotError('This divides by zero.', line); };
const pymod = (a, b) => { const r = a % b; return r === 0 ? 0 : (b < 0) !== (r < 0) ? r + b : r; };
function pyfloor(a, b) { let m = a % b, d = (a - m) / b; if (m !== 0 && (b < 0) !== (m < 0)) d -= 1; if (d === 0) return 0; const f = Math.floor(d); m = f; return d - f > 0.5 ? m + 1 : m; }   // CPython's float_divmod
const MATH = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b, l) => (b === 0 ? zero(l) : a / b), '//': (a, b, l) => (b === 0 ? zero(l) : pyfloor(a, b)), '%': (a, b, l) => (b === 0 ? zero(l) : pymod(a, b)),
  '**': (a, b, l) => { if (a === 0 && b < 0) return zero(l); if (a < 0 && !Number.isInteger(b)) throw new BotError('A negative number has no root here.', l); if (Number.isNaN(a) || Number.isNaN(b)) return b === 0 || a === 1 ? 1 : NaN; return a ** b; } };
const same = (a, b, line, tick) => {
  const x = typeof a === 'boolean' ? Number(a) : a ?? null, y = typeof b === 'boolean' ? Number(b) : b ?? null;
  if (Array.isArray(x) && Array.isArray(y)) { if (x === y) return true; tick(line); return x.length === y.length && x.every((v, i) => v === y[i] || same(v, y[i], line, tick)); }
  return x === y;
};
const order = (a, b, line, f) => { if (typeof a === 'string' && typeof b === 'string') return f(a, b); return f(num(a, line), num(b, line)); };
const TESTS = { '<': (a, b, l) => order(a, b, l, (x, y) => x < y), '>': (a, b, l) => order(a, b, l, (x, y) => x > y), '<=': (a, b, l) => order(a, b, l, (x, y) => x <= y), '>=': (a, b, l) => order(a, b, l, (x, y) => x >= y),
  '==': same, '!=': (a, b, l, tick) => !same(a, b, l, tick), is: (a, b) => (a ?? null) === b, 'is not': (a, b) => (a ?? null) !== b };

/** Half to even, on the number's exact decimal value, as Python rounds. */
export function pyround(x, n = 0) {
  if (!Number.isFinite(x)) return x;
  const size = Math.abs(x);
  if (size >= 1e21 || n > 20) return x;
  const exact = size.toFixed(Math.min(100, n + 60)), cut = exact.length - (exact.split('.')[1] || '').length + n, tie = /^50*$/.test(exact.slice(n ? cut : exact.indexOf('.') + 1));
  let s = size.toFixed(n);
  if (tie) { const digits = (n ? exact.slice(0, cut) : exact.split('.')[0]); if (Number(digits.replace('.', '').slice(-1)) % 2 === 0) s = digits; }
  const v = Number(s); return x < 0 ? -v : v;
}
/** Python 3.12's own sum(): plain for whole numbers, compensated for the rest. */
export function pysum(list, line = 0) {
  let s = 0, c = 0, whole = true;
  for (const raw of list) {
    const x = num(raw, line);
    if (whole && Number.isInteger(x) && Number.isSafeInteger(s + x)) { s += x; continue; }
    whole = false; const t = s + x;
    c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s; s = t;
  }
  return whole || !Number.isFinite(c) ? s : s + c;
}

/** How far a typed name is from one that exists: only near misses are suggested. */
function near(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 0; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
export function didYouMean(word, names) {
  const w = word.toLowerCase().slice(0, 40), best = names.map(n => [near(w, n.toLowerCase().slice(0, 40)), n]).sort((x, y) => x[0] - y[0])[0];
  return best && best[0] <= Math.max(1, Math.floor(w.length / 3)) ? ` Did you mean "${best[1]}"?` : '';
}
/** Common names from other places, and what this language has instead. */
const ELSEWHERE = { print: 'log', math: 'sqrt, ln and exp, without "math."', np: 'plain lists and the functions that come with it', pd: 'plain lists and the functions that come with it', dict: 'ctx, as in ctx.peak = 0', set: 'a list', tuple: 'a list', enumerate: 'range(len(x))', zip: 'range(len(x))', any: 'a for loop', all: 'a for loop', map: 'a for loop', filter: 'a for loop' };
const BREAK = { stop: 1 }, NEXT = { stop: 2 };

export function compile(src, { builtins = {}, setAttr = null, steps = 40e6, cells = 10e6 } = {}) {
  const tree = parse(src), G = new Map(Object.entries(builtins)), given = new Set(G.keys()), branches = [];
  let left = steps, room = cells, depth = 0;
  const tick = line => { left -= 1; if (left < 0) throw new BotError('Stopped: this took too many steps. Is there a loop that never ends?', line); };
  const grow = (n, line) => { room -= n; if (room < 0) throw new BotError('Stopped: this makes too many lists, or lists that are too long. Is one growing without end?', line); };
  const placeOf = (list, x, line) => { const j = num(x, line); if (!Number.isInteger(j)) throw new BotError('A place in a list is a whole number.', line); if (j < -list.length || j >= list.length) throw new BotError(`The list has ${list.length} ${list.length === 1 ? 'value' : 'values'}, so there is no place ${j}.`, line); return j < 0 ? j + list.length : j; };
  const listOf = (x, line) => { if (Array.isArray(x)) return x; if (typeof x === 'number') throw new BotError('This is one number, not a list. For earlier days use ctx.ago(1).close or ctx.window("close", 20).', line); throw new BotError(`This needs a list, and got ${kind(x)}.`, line); };
  const known = S => [...(S ? S.keys() : []), ...G.keys()];

  const maths = (o, line) => {
    const op = MATH[o];
    return (x, y) => {
      if (o === '+' && typeof x === 'string' && typeof y === 'string') { if (x.length + y.length > MAX_TEXT) throw new BotError('That text is too long.', line); grow(1, line); return x + y; }
      if (typeof x === 'string' || typeof y === 'string') throw new BotError(o === '+' ? 'Text and numbers can’t be added. To write both, use log(a, b).' : 'Text can’t be used in a sum.', line);
      const p = num(x, line), q = num(y, line), r = op(p, q, line);
      if ((Math.abs(r) === Infinity && Number.isFinite(p) && Number.isFinite(q)) || (Math.abs(r) > 9007199254740991 && o !== '/' && Number.isInteger(p) && Number.isInteger(q))) throw new BotError('That number is too large.', line);
      return r;
    };
  };
  const attrOf = (o, k, line) => {
    if (o !== null && typeof o === 'object' && !Array.isArray(o) && own(o, k)) return o[k];
    if (Array.isArray(o)) throw new BotError(`A list has no ".${k}" here. It has .append(x) and .pop().`, line);
    if (o === null || o === undefined) throw new BotError(`This is None, so it has no ".${k}". On the first days there is no earlier day: test for it first.`, line);
    throw new BotError(typeof o === 'object' ? `There is no ".${k}" here.${didYouMean(k, Object.keys(o))}` : `${kind(o)[0].toUpperCase()}${kind(o).slice(1)} has no ".${k}".`, line);
  };

  const E = (n, S) => {
    const { line } = n;
    switch (n.k) {
      case 'value': { const { v } = n; return () => v; }
      case 'name': {
        const { n: k } = n;
        if (S && S.has(k)) { const s = S.get(k); return f => { const v = f[s]; if (v === undefined) throw new BotError(`"${k}" is used before it has a value.${G.has(k) ? ` It is stored further down in this def, which hides the "${k}" outside it. To keep a value from day to day, use ctx.${k}.` : ''}`, line); return v; }; }
        return () => { const v = G.get(k); if (v === undefined) throw new BotError(own(ELSEWHERE, k) ? `There is no "${k}" here. Use ${ELSEWHERE[k]}.` : `I don’t know "${k}".${didYouMean(k, known(S))}`, line); return v; };
      }
      case 'math': {
        const a = E(n.a, S), b = E(n.b, S), work = maths(n.o, line);
        return f => { tick(line); return work(a(f), b(f)); };
      }
      case 'sign': { const a = E(n.a, S), neg = n.o === '-'; return f => { const x = num(a(f), line); return neg ? (x === 0 ? 0 : -x) : x; }; }
      case 'compare': {
        const a = E(n.a, S), rest = n.rest.map(([o, b]) => [TESTS[o], E(b, S)]);
        if (rest.length === 1) { const [t, b] = rest[0]; return f => t(a(f), b(f), line, tick); }
        return f => { let x = a(f); for (const [t, b] of rest) { const y = b(f); if (!t(x, y, line, tick)) return false; x = y; } return true; };
      }
      case 'and': { const a = E(n.a, S), b = E(n.b, S); return f => { const x = a(f); return truth(x) ? b(f) : x; }; }
      case 'or': { const a = E(n.a, S), b = E(n.b, S); return f => { const x = a(f); return truth(x) ? x : b(f); }; }
      case 'not': { const a = E(n.a, S); return f => !truth(a(f)); }
      case 'pick': { const c = E(n.c, S), a = E(n.a, S), b = E(n.b, S); return f => (truth(c(f)) ? a(f) : b(f)); }
      case 'list': { const a = n.a.map(x => E(x, S)); return f => { grow(a.length + 1, line); return a.map(x => x(f)); }; }
      case 'attr': {
        const a = E(n.a, S), { n: k, called } = n;
        return f => {
          const o = a(f);
          if (Array.isArray(o)) {
            if (!called) grow(10, line);                       // kept instead of called: each one takes room of its own
            if (k === 'append') return (...v) => { if (v.length !== 1) throw new BotError('append() takes one value.', line); grow(1, line); o.push(v[0]); return null; };
            if (k === 'pop') return (...v) => { if (v.length > 1) throw new BotError('pop() takes at most one value.', line); if (!o.length) throw new BotError('There is nothing left in this list.', line); return o.splice(v.length ? placeOf(o, v[0], line) : o.length - 1, 1)[0]; };
          }
          return attrOf(o, k, line);
        };
      }
      case 'place': { const a = E(n.a, S), x = E(n.x, S); return f => { const l = listOf(a(f), line); return l[placeOf(l, x(f), line)]; }; }
      case 'slice': {
        const a = E(n.a, S), from = n.from && E(n.from, S), to = n.to && E(n.to, S), whole = v => { if (v === null) return undefined; const j = num(v, line); if (!Number.isInteger(j)) throw new BotError('A place in a list is a whole number.', line); return j; };
        return f => { const l = listOf(a(f), line), r = l.slice(from ? whole(from(f)) : undefined, to ? whole(to(f)) : undefined); grow(r.length / 4 + 1, line); return r; };
      }
      case 'call': {
        const g = E(n.f, S), args = n.args.map(x => E(x, S));
        return f => {
          tick(line); const h = g(f);
          if (typeof h !== 'function') throw new BotError(`This can’t be called: it is ${kind(h)}.`, line);
          const v = args.map(x => x(f));
          try { const r = h(...v); if (Array.isArray(r)) grow(r.length / 4 + 1, line); return r === undefined ? null : r; } catch (e) { if (e instanceof BotError && !e.line) e.line = line; throw e; }
        };
      }
      default: throw new BotError('I can’t do that.', line);
    }
  };
  const namesIn = (b, s) => { for (const x of b) { if (x.k === 'store' && x.a.k === 'name') s.add(x.a.n); if (x.k === 'for') s.add(x.n); if (x.k === 'if') { x.arms.forEach(y => namesIn(y.b, s)); namesIn(x.other, s); } else if (x.b && x.k !== 'def') namesIn(x.b, s); } return s; };
  const block = (b, S) => { const c = b.map(x => step(x, S)), n = c.length; return f => { for (let i = 0; i < n; i++) { const r = c[i](f); if (r !== undefined) return r; } return undefined; }; };
  const put = (k, S) => { if (S && S.has(k)) { const s = S.get(k); return (f, v) => { f[s] = v; }; } return (f, v) => { G.set(k, v); }; };
  const step = (n, S) => {
    const { line } = n;
    switch (n.k) {
      case 'pass': return () => undefined;
      case 'break': return () => BREAK;
      case 'continue': return () => NEXT;
      case 'do': { const a = E(n.a, S); return f => { a(f); }; }
      case 'return': { const v = n.v && E(n.v, S); return f => ({ v: v ? v(f) : null }); }
      case 'if': {
        const arms = n.arms.map(x => { const seen = { line: x.line, yes: 0, all: 0, inDef: !!S }; branches.push(seen); return [E(x.c, S), block(x.b, S), seen]; }), other = block(n.other, S);
        return f => { for (const [c, b, seen] of arms) { seen.all += 1; if (truth(c(f))) { seen.yes += 1; return b(f); } } return other(f); };
      }
      case 'while': { const c = E(n.c, S), b = block(n.b, S); return f => { while (truth(c(f))) { tick(line); const r = b(f); if (r === BREAK) break; if (r !== undefined && r !== NEXT) return r; } return undefined; }; }
      case 'for': {
        const s = E(n.s, S), b = block(n.b, S), set = put(n.n, S);
        return f => { const l = listOf(s(f), line); for (let i = 0; i < l.length; i++) { tick(line); set(f, l[i]); const r = b(f); if (r === BREAK) break; if (r !== undefined && r !== NEXT) return r; } return undefined; };
      }
      case 'store': {
        const v = E(n.v, S), { a } = n;
        if (a.k === 'name') { const set = put(a.n, S); return f => { set(f, v(f)); }; }
        const o = E(a.a, S), work = n.o && maths(n.o, line);
        const keep = (to, x) => { if (!setAttr) throw new BotError('I can’t store a value in that.', line); try { setAttr(to, a.n, x); } catch (e) { if (e instanceof BotError && !e.line) e.line = line; throw e; } };
        if (a.k === 'attr') return work ? f => { tick(line); const to = o(f), x = attrOf(to, a.n, line); keep(to, work(x, v(f))); } : f => { const x = v(f); keep(o(f), x); };
        const x = E(a.x, S);
        if (work) return f => { tick(line); const l = listOf(o(f), line), at = x(f), y = work(l[placeOf(l, at, line)], v(f)); l[placeOf(l, at, line)] = y; };   // the place is worked out once, as in Python
        return f => { const y = v(f), l = listOf(o(f), line); l[placeOf(l, x(f), line)] = y; };
      }
      case 'def': {
        const L = new Map(); for (const k of [...n.ps, ...namesIn(n.b, new Set())]) if (!L.has(k)) L.set(k, L.size);
        const b = block(n.b, L), need = n.ps.length;
        const run = (...args) => {
          if (args.length !== need) throw new BotError(`${n.n}() takes ${need} ${need === 1 ? 'value' : 'values'}, and got ${args.length}.`);
          depth += 1; if (depth > 100) throw new BotError('Stopped: functions keep calling each other without end.', line);
          const f = new Array(L.size); for (let i = 0; i < need; i++) f[i] = args[i];
          const r = b(f); depth -= 1; return r === undefined ? null : r.v;
        };
        return () => { G.set(n.n, run); };
      }
      default: throw new BotError('I can’t do that.', line);
    }
  };
  const start = block(tree, null);
  return {
    start: () => { start([]); },
    fn: name => (given.has(name) && G.get(name) === builtins[name] ? undefined : G.get(name)),
    branches: () => branches.map(b => ({ ...b })), steps: () => steps - left,
  };
}
/** The browser's own "too deep" becomes a sentence; anything else that is not a BotError is our fault and says so. */
export const asBotError = e => (e instanceof BotError ? e : e instanceof RangeError ? new BotError('Stopped: too many things inside each other.') : Object.assign(new BotError('Something broke on our side, not in your code.'), { cause: e }));
