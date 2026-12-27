/* JSON Viewer: everything that is not drawing. No DOM here, so tests/ can run it in Node.
   Objects are parsed to Map, not {}: a plain object would move number-like names ("10", "2") to the
   front, and the viewer must show the file in its own order. Whole numbers too long for a JavaScript
   number become BigInt, so long ids keep every digit. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.JV = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_DEPTH = 1500;
  const isMap = v => v instanceof Map;
  const isArr = Array.isArray;
  const isBox = v => isMap(v) || isArr(v);
  const sizeOf = v => isMap(v) ? v.size : isArr(v) ? v.length : 0;
  const typeOf = v => v === null ? 'null' : isArr(v) ? 'array' : isMap(v) ? 'object' : typeof v === 'bigint' ? 'number' : typeof v;
  const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many || one + 's'}`;

  /* ---------------------------------------------------------------- reading */

  class JsonError extends Error {
    constructor(message, pos, text) {
      super(message);
      this.pos = Math.min(pos, text.length);
      const before = text.slice(0, this.pos);
      this.line = (before.match(/\r\n|\n|\r/g) || []).length + 1;
      const start = Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1;
      this.col = this.pos - start + 1;
      const rest = text.slice(start).search(/[\r\n]/);
      const full = rest < 0 ? text.slice(start) : text.slice(start, start + rest);
      const from = Math.max(0, this.col - 45);            // keep a long line readable around the mistake
      this.excerpt = (from ? '…' : '') + full.slice(from, from + 90) + (full.length > from + 90 ? '…' : '');
      this.caret = this.col - 1 - from + (from ? 1 : 0);
    }
  }

  function parse(text) {
    let i = 0, n = text.length, depth = 0;
    const seen = { comments: 0, trailing: 0, quotes: 0, bare: 0, words: 0, control: 0, big: 0, nonfinite: 0, commas: 0 };
    const dups = [];
    const notes = [];
    const NUM = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
    const WORD = /[A-Za-z_$][\w$]*/y;
    const fail = (msg, at = i) => { throw new JsonError(msg, at, text); };
    const show = c => c === undefined ? 'the end of the text' : `“${c}”`;

    function ws() {
      for (;;) {
        const c = text.charCodeAt(i);
        if (i >= n) return;
        if (c === 32 || c === 10 || c === 13 || c === 9 || c === 0xFEFF || c === 0xA0 || c === 0x2028 || c === 0x2029) i++;
        else if (c === 47 && text[i + 1] === '/') { while (i < n && text[i] !== '\n' && text[i] !== '\r') i++; seen.comments++; }
        else if (c === 47 && text[i + 1] === '*') {
          const e = text.indexOf('*/', i + 2);
          if (e < 0) fail('This comment is never closed with */.');
          i = e + 2; seen.comments++;
        } else return;
      }
    }

    function str() {
      const start = i, open = text[i], close = open === '“' ? '”' : open;
      if (open !== '"') seen.quotes++;
      const cc = close.charCodeAt(0);
      let out = '', seg = ++i;
      for (;;) {
        if (i >= n) fail(`The text that starts here is never closed with ${close}`, start);
        const c = text.charCodeAt(i);
        if (c === cc) { out += text.slice(seg, i); i++; return out; }
        if (c === 92) {
          out += text.slice(seg, i);
          const e = text[i + 1];
          const k = '"\\/bfnrt\''.indexOf(e);
          if (e === 'u') {
            const h = text.slice(i + 2, i + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('\\u must be followed by four hexadecimal digits.');
            out += String.fromCharCode(parseInt(h, 16)); i += 6;
          } else if (k >= 0 && e !== undefined) { out += '"\\/\b\f\n\r\t\''[k]; i += 2; }
          else fail(`${show('\\' + (e || ''))} is not a valid escape. Write \\\\ for a single backslash.`);
          seg = i; continue;
        }
        if (c === 10 || c === 13) fail(`The text that starts here is not closed with ${close} before the line ends.`, start);
        if (c < 32) seen.control++;
        i++;
      }
    }

    function num() {
      NUM.lastIndex = i;
      const m = NUM.exec(text);
      if (!m) {
        if (text.startsWith('-Infinity', i)) { i += 9; seen.nonfinite++; return -Infinity; }
        fail('This is not a complete number.');
      }
      const at = i; i += m[0].length;
      if (/[\w.$]/.test(text[i] || '')) fail(m[0] === '0' || m[0] === '-0' ? 'A number cannot start with an extra 0. Put it in quotes if the zeros matter.' : 'This is not a valid number.', at);
      const v = Number(m[0]);
      if (!m[1] && !m[2] && !Number.isSafeInteger(v)) { seen.big++; return BigInt(m[0]); }
      if (!Number.isFinite(v)) seen.nonfinite++;
      return v;
    }

    function word() {
      WORD.lastIndex = i;
      const m = WORD.exec(text), at = i;
      const w = m[0]; i += w.length;
      switch (w) {
        case 'true': return true;
        case 'false': return false;
        case 'null': return null;
        case 'True': seen.words++; return true;
        case 'False': seen.words++; return false;
        case 'None': case 'undefined': seen.words++; return null;
        case 'NaN': seen.nonfinite++; return NaN;
        case 'Infinity': seen.nonfinite++; return Infinity;
      }
      fail(`“${w.slice(0, 40)}” needs quotes around it.`, at);
    }

    function value() {
      const c = text[i];
      if (i >= n) fail('A value is missing: the text ends here.');
      if (c === '{') return object();
      if (c === '[') return array();
      if (c === '"' || c === "'" || c === '“') return str();
      if (c === '-' || (c >= '0' && c <= '9')) return num();
      if (/[A-Za-z_$]/.test(c)) return word();
      if (c === ',') fail('There is an extra comma here, or a value is missing before it.');
      if (c === '}' || c === ']') fail(`There is a ${show(c)} here with nothing for it to close, or a value is missing before it.`);
      fail(`${show(c)} is not expected here.`);
    }

    function enter(at) { if (++depth > MAX_DEPTH) fail(`This is nested more than ${MAX_DEPTH} levels deep, which is more than the viewer can open.`, at); }

    function object() {
      const at = i, m = new Map();
      enter(at); i++;
      for (;;) {
        ws();
        if (i >= n) fail('The text ends before the { that starts here is closed with }.', at);
        const c = text[i];
        if (c === '}') { i++; break; }
        let k;
        if (c === '"' || c === "'" || c === '“') k = str();
        else {
          WORD.lastIndex = i;
          const w = WORD.exec(text);
          if (w) { k = w[0]; i += k.length; seen.bare++; }
          else if (c === ',') fail('There is an extra comma here.');
          else if (c === ']') fail('This ] should be a }, or a } is missing before it.');
          else fail('A name in quotes is expected here.');
        }
        ws();
        if (text[i] !== ':') fail(i >= n ? 'The text ends before the { that starts here is closed with }.' : `A colon is missing after the name “${k.slice(0, 40)}”.`, i >= n ? at : i);
        i++; ws();
        if (i >= n) fail(`The text ends before “${k.slice(0, 40)}” gets a value.`);
        const v = value();
        if (m.has(k) && dups.length < 1000) dups.push(k);
        m.set(k, v);
        ws();
        if (text[i] === ',') { i++; ws(); if (text[i] === '}') seen.trailing++; }
        else if (i < n && text[i] !== '}') fail(text[i] === ']' ? 'This ] should be a }, or a } is missing before it.' : 'A comma is missing before this.');
      }
      depth--; return m;
    }

    function array() {
      const at = i, a = [];
      enter(at); i++;
      for (;;) {
        ws();
        if (i >= n) fail('The text ends before the [ that starts here is closed with ].', at);
        if (text[i] === ']') { i++; break; }
        if (text[i] === '}') fail('This } should be a ], or a ] is missing before it.');
        a.push(value());
        ws();
        if (text[i] === ',') { i++; ws(); if (text[i] === ']') seen.trailing++; }
        else if (i < n && text[i] !== ']') fail(text[i] === '}' ? 'This } should be a ], or a ] is missing before it.' : 'A comma is missing before this.');
      }
      depth--; return a;
    }

    // Pasted code often carries a Markdown fence or "const data = " around the JSON.
    const fence = /^\s*```[^\n]*\n/.exec(text);
    if (fence) { i = fence[0].length; const e = text.lastIndexOf('```'); if (e > i) n = e; }
    const assign = /^\s*(?:export\s+default\s+|(?:export\s+)?(?:(?:const|let|var)\s+)?[A-Za-z_$][\w$.]*\s*=\s*)(?=[[{])/.exec(text.slice(i, i + 400));
    if (assign) { i += assign[0].length; notes.push('Read the value and left out the code in front of it.'); }

    ws();
    if (i >= n) fail('There is nothing here to read yet.');
    let v = value(), format = 'JSON';
    const end = i;
    ws();
    if (text[i] === ';') { i++; ws(); }
    if (i < n) {
      if (!isBox(v) && !/[\r\n]/.test(text.slice(end, i))) fail('The JSON is complete, but more text follows it.');
      v = [v]; format = 'JSON Lines';
      while (i < n) {
        if (text[i] === ',') { i++; seen.commas++; ws(); if (i >= n) break; }
        v.push(value()); ws();
      }
      if (seen.commas) notes.push(`Found ${plural(v.length, 'separate value')} with commas between them and put them in one list.`);
    }
    if (typeof v === 'string' && /^\s*[[{]/.test(v)) {
      try { const inner = parse(v); inner.notes.unshift('This was JSON stored inside a piece of text. It has been unpacked.'); return inner; } catch (e) { /* ordinary text */ }
    }

    const loose = [];
    if (seen.comments) loose.push(plural(seen.comments, 'comment'));
    if (seen.trailing) loose.push(plural(seen.trailing, 'trailing comma'));
    if (seen.quotes) loose.push('quotes other than "');
    if (seen.bare) loose.push('names without quotes');
    if (seen.words) loose.push('Python or JavaScript words such as None');
    if (seen.control) loose.push('raw tabs or control characters inside text');
    if (loose.length) notes.push(`Not strict JSON: it has ${loose.join(', ')}. It was read anyway, and the Text view gives a strict version.`);
    if (dups.length) {
      const names = [...new Set(dups)];
      notes.push(`${plural(dups.length, 'name appears', 'names appear')} twice in the same object (${names.slice(0, 3).map(k => `“${k}”`).join(', ')}${names.length > 3 ? ', …' : ''}). Only the last value is kept.`);
    }
    if (seen.big) notes.push(`${plural(seen.big, 'whole number is', 'whole numbers are')} longer than most programs can hold. Every digit is kept here.`);
    if (seen.nonfinite) notes.push('It has NaN, Infinity or a number too large to hold. JSON has no such value, so the Text view writes null.');
    return { value: v, format, notes };
  }

  /* ---------------------------------------------------------------- writing */

  function scalar(v) {
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return Number.isFinite(v) ? (Object.is(v, -0) ? '-0' : String(v)) : 'null';
    return String(v);
  }
  function stringify(v, indent = 2, sort = false) {
    const pad = typeof indent === 'string' ? indent : ' '.repeat(indent);
    const out = [];
    const colon = pad ? ': ' : ':';
    (function go(x, lead) {
      if (!isBox(x)) { out.push(scalar(x)); return; }
      const arr = isArr(x), len = sizeOf(x);
      if (!len) { out.push(arr ? '[]' : '{}'); return; }
      const inner = pad ? lead + pad : '';
      out.push(arr ? '[' : '{');
      let k = 0;
      const each = (val, key) => {
        if (k++) out.push(',');
        if (pad) out.push('\n', inner);
        if (!arr) out.push(JSON.stringify(key), colon);
        go(val, inner);
      };
      if (arr) for (const val of x) each(val);
      else {
        const e = [...x]; if (sort) e.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
        for (const [key, val] of e) each(val, key);
      }
      if (pad) out.push('\n', lead);
      out.push(arr ? ']' : '}');
    })(v, '');
    return out.join('');
  }

  /* ---------------------------------------------------------------- looking around */

  const pathStr = path => '$' + path.map(p => typeof p === 'number' ? `[${p}]` : /^[A-Za-z_$][\w$]*$/.test(p) ? '.' + p : `[${JSON.stringify(p)}]`).join('');
  const get = (root, path) => path.reduce((v, p) => isMap(v) ? v.get(p) : isArr(v) ? v[p] : undefined, root);

  function stats(root) {
    const s = { values: 0, objects: 0, arrays: 0, leaves: 0, depth: 0 };
    (function go(v, d) {
      s.values++; if (d > s.depth) s.depth = d;
      if (isMap(v)) { s.objects++; for (const x of v.values()) go(x, d + 1); }
      else if (isArr(v)) { s.arrays++; for (const x of v) go(x, d + 1); }
      else s.leaves++;
    })(root, 0);
    return s;
  }
  function leaves(v) {
    if (!isBox(v)) return 1;
    let n = 0; for (const x of v.values()) n += leaves(x); return n;
  }
  function brief(v, max = 80) {
    if (!isBox(v)) { const s = typeof v === 'number' && !Number.isFinite(v) ? String(v) : scalar(v); return s.length > max ? s.slice(0, max) + '…' : s; }
    const parts = []; let len = 0;
    for (const [k, x] of v.entries()) {
      const s = (isMap(v) ? k + ': ' : '') + (isArr(x) ? `[${x.length}]` : isMap(x) ? '{…}' : brief(x, 24));
      if (len + s.length > max) { parts.push('…'); break; }
      parts.push(s); len += s.length + 2;
    }
    return parts.join(', ');
  }

  function search(root, q, limit = 5000) {
    q = q.toLowerCase();
    const hits = []; let total = 0;
    const path = [];
    (function go(v) {
      for (const [k, x] of v.entries()) {
        path.push(k);
        const hit = (typeof k === 'string' && k.toLowerCase().includes(q)) ||
          (!isBox(x) && (typeof x === 'string' ? x : String(x)).toLowerCase().includes(q));
        if (hit) { total++; if (hits.length < limit) hits.push(path.slice()); }
        if (isBox(x)) go(x);
        path.pop();
      }
    })(isBox(root) ? root : [root]);
    return { hits, total };
  }

  /* ---------------------------------------------------------------- tables */

  // What kind of table, if any, a value makes.
  function tableKind(v) {
    if (isArr(v)) {
      if (!v.length) return null;
      let maps = 0, arrs = 0;
      for (const x of v) { if (isMap(x)) maps++; else if (isArr(x)) arrs++; }
      if (maps / v.length >= 0.6) return 'records';
      if (arrs / v.length >= 0.8 && v.every(r => !isArr(r) || r.every(x => !isBox(x)))) return 'rows';
      if (!maps && !arrs && v.length >= 2) return 'list';
      return null;
    }
    if (!isMap(v) || v.size < 2) return null;
    const vals = [...v.values()];
    if (vals.every(x => !isBox(x))) return 'pairs';
    const cols = vals.filter(x => isArr(x) && x.length >= 2 && x.every(y => !isBox(y)));
    if (cols.length >= 2 && (cols.length / vals.length >= 0.5 || (cols.includes(v.get('x')) && cols.includes(v.get('y')))) && cols.every(c => c.length === cols[0].length)) return 'columns';
    if (vals.every(x => isMap(x) && x.size)) {
      const count = new Map();
      for (const x of vals) for (const k of x.keys()) count.set(k, (count.get(k) || 0) + 1);
      const shared = [...count.values()].filter(c => c >= vals.length * 0.6).length;
      if (shared >= 1 && shared / count.size >= 0.5) return 'keyed';
    }
    return null;
  }

  const MAX_COLS = 150;
  const NAME = '(name)', VALUE = '(value)', POSITION = '(position)';

  function toTable(v, path = []) {
    const kind = tableKind(v);
    if (!kind) return null;
    const cols = [], index = new Map(), rows = [], rowKeys = [];
    let dropped = 0;
    const lost = new Set();
    const col = (id, label, cpath) => {
      let c = index.get(id);
      if (c === undefined) {
        if (cols.length >= MAX_COLS) { if (!lost.has(id)) { lost.add(id); dropped++; } return -1; }
        c = cols.length; index.set(id, c); cols.push({ label, path: cpath });
      }
      return c;
    };
    const put = (row, x, cpath, level) => {                       // nested objects become dotted columns
      if (isMap(x) && x.size && level < 3 && (level === 0 || x.size <= 15)) { for (const [k, y] of x) put(row, y, cpath.concat(k), level + 1); return; }
      const c = col(JSON.stringify(cpath), cpath.length ? cpath.join('.') : VALUE, cpath);
      if (c >= 0) row[c] = x;
    };
    let note = '';
    if (kind === 'records') v.forEach((x, i) => { const r = []; put(r, x, [], 0); rows.push(r); rowKeys.push(i); });
    else if (kind === 'keyed') { col('k', NAME, null); for (const [k, x] of v) { const r = [k]; put(r, x, [], 0); rows.push(r); rowKeys.push(k); } }
    else if (kind === 'pairs') { col('k', NAME, null); col('v', VALUE, []); for (const [k, x] of v) { rows.push([k, x]); rowKeys.push(k); } }
    else if (kind === 'list') { col('k', POSITION, null); col('v', VALUE, []); v.forEach((x, i) => { rows.push([i + 1, x]); rowKeys.push(i); }); }
    else if (kind === 'rows') {
      const head = v[0];
      const headed = v.length > 1 && isArr(head) && head.length && head.every(x => typeof x === 'string') && new Set(head).size === head.length &&
        v.slice(1).some(r => isArr(r) && r.some(x => typeof x !== 'string'));
      if (headed) note = 'The first row is used as column names.';
      v.forEach((r, i) => {
        if (i === 0 && headed) return;
        const out = [];
        if (isArr(r)) r.forEach((x, j) => { const c = col(j, headed && head[j] !== undefined ? head[j] : `Column ${j + 1}`, [j]); if (c >= 0) out[c] = x; });
        else out[Math.max(0, col('v', VALUE, []))] = r;
        rows.push(out); rowKeys.push(i);
      });
    } else {                                                      // columns
      const good = [...v].filter(([, x]) => isArr(x) && x.length >= 2 && x.every(y => !isBox(y)));
      if (good.length < v.size) note = `${plural(v.size - good.length, 'other field is', 'other fields are')} in the Tree view.`;
      good.forEach(([k]) => col(k, k, [k]));
      for (let i = 0; i < good[0][1].length; i++) { rows.push(cols.map(c => v.get(c.path[0])[i])); rowKeys.push(i); }
    }
    const t = { kind, path, cols, rows, rowKeys, dropped, note };
    t.cellPath = (r, c) => {
      const cp = cols[c].path;
      if (kind === 'columns') return path.concat(cp[0], rowKeys[r]);
      return path.concat(rowKeys[r], cp || []);
    };
    cols.forEach((c, j) => describe(c, rows, j));
    return t;
  }

  const DATE = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*(Z|[+-]\d{2}:?\d{2})?)?)?$/;
  // Milliseconds since 1970. A date with no time zone is taken as written (as UTC) and drawn the same way.
  function dateMs(s) {
    const m = DATE.exec(s); if (!m) return NaN;
    const mo = +m[2], d = +(m[3] || 1), h = +(m[4] || 0), mi = +(m[5] || 0);
    if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(+m[1], mo, 0)).getUTCDate() || h > 24 || mi > 59) return NaN;
    let t = Date.UTC(+m[1], mo - 1, d, h, mi, +(m[6] || 0), m[7] ? Math.round(+('0.' + m[7]) * 1000) : 0);
    if (m[8] && m[8] !== 'Z') { const z = m[8].replace(':', ''); t -= (z[0] === '-' ? -1 : 1) * (+z.slice(1, 3) * 60 + +z.slice(3, 5)) * 60000; }
    return t;
  }
  const NUMTEXT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
  const IDNAME = /(^|[^a-z])(id|ids|uuid|guid|index|idx|zip|postcode|code|pmid|phone|barcode|row|key)$/i;
  const TIMENAME = /(^|[^a-z])(date|time|timestamp|created|updated|at|ts|epoch)([^a-z]|$)/i;
  const ORDERNAME = /(^|[^a-z])(time|hours?|hrs?|days?|min|mins|minutes?|sec|secs|seconds?|weeks?|months?|passage|cycle|epoch|step|age|dose|concentration|conc|position|distance|wavelength)([^a-z]|$)/i;

  const words = s => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2');     // userId -> user Id

  function describe(c, rows, j) {
    let filled = 0, nums = 0, numText = 0, texts = 0, bools = 0, boxes = 0, dates = 0, ints = 0, big = 0, chars = 0;
    let lo = Infinity, hi = -Infinity;
    const distinct = new Set();
    for (const r of rows) {
      const x = r[j];
      if (x === undefined || x === null) continue;
      filled++;
      if (distinct.size <= 5000) distinct.add(isBox(x) ? x : typeof x === 'bigint' ? String(x) : x);
      if (typeof x === 'number' || typeof x === 'bigint') { nums++; if (typeof x === 'bigint') big++; const v = Number(x); if (Number.isInteger(v)) ints++; if (v < lo) lo = v; if (v > hi) hi = v; }
      else if (typeof x === 'string') { texts++; chars += x.length; if (NUMTEXT.test(x)) { numText++; const v = +x; if (v < lo) lo = v; if (v > hi) hi = v; } else if (!Number.isNaN(dateMs(x))) dates++; }
      else if (typeof x === 'boolean') bools++; else boxes++;
    }
    const name = words(c.label);
    c.filled = filled; c.distinct = distinct.size; c.min = lo; c.max = hi; c.avgLen = texts ? chars / texts : 0;
    c.type = !filled ? 'empty' : boxes === filled ? 'nested' : bools === filled ? 'yes/no' :
      nums === filled ? 'number' : dates && dates === filled ? 'date' : texts === filled ? (numText === filled ? 'number' : 'text') : 'mixed';
    if (c.type === 'number' && !big && nums === filled && ints === filled) {
      if (/(^|[^a-z])(year|yr)([^a-z]|$)/i.test(name) && lo >= 1000 && hi <= 2999) c.type = 'year';
      else if (TIMENAME.test(name) && lo >= 6e8 && hi <= 4.2e9) { c.type = 'date'; c.epoch = 1000; }
      else if (TIMENAME.test(name) && lo >= 6e11 && hi <= 4.2e12) { c.type = 'date'; c.epoch = 1; }
    }
    c.id = big > 0 || (IDNAME.test(name) && (c.type === 'number' || c.type === 'text') && c.distinct > 1);
    c.ordered = c.type === 'date' || c.type === 'year' || (c.type === 'number' && (ORDERNAME.test(name) || c.label === POSITION));
    c.measure = c.type === 'number' && !c.id && c.label !== POSITION;
  }

  function num(x, c) {
    if (x === undefined || x === null || x === '' || typeof x === 'boolean' || isBox(x)) return NaN;
    if (c.type === 'date') return c.epoch ? Number(x) * c.epoch : dateMs(x);
    return Number(x);
  }

  // Every part of the file that reads as a table, best first.
  function findTables(root) {
    const found = [];
    (function go(v, path) {
      if (found.length >= 60 || !isBox(v)) return;
      const kind = tableKind(v);
      if (kind) {
        const rows = kind === 'columns' ? [...v.values()].reduce((m, x) => Math.max(m, isArr(x) ? x.length : 0), 0) : sizeOf(v);
        const n = leaves(v);
        const useful = kind === 'pairs' ? v.size >= 3 && [...v.values()].filter(x => typeof x === 'number').length / v.size >= 0.6 : rows >= 2;
        if (useful) found.push({ path, kind, rows, leaves: n });
        if (kind === 'list' || kind === 'rows' || kind === 'pairs' || kind === 'columns') return;
        if (kind === 'records' && v.length > 5) return;       // its inner lists open from the Tree
        if (kind === 'keyed' && v.size > 12) return;
      }
      let k = 0;
      for (const [key, x] of v.entries()) { if (k++ > 200) break; go(x, path.concat(key)); }
    })(root, []);
    return found.sort((a, b) => b.leaves - a.leaves || a.path.length - b.path.length);
  }

  function toCSV(t, order) {
    const q = x => {
      if (x === undefined || x === null) return '';
      const s = isBox(x) ? stringify(x, 0) : String(x);
      return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [t.cols.map(c => q(c.label)).join(',')];
    for (const r of order || t.rows.keys()) lines.push(t.cols.map((_, j) => q(t.rows[r][j])).join(','));
    return lines.join('\r\n') + '\r\n';
  }

  function compare(a, b, c) {                                    // blanks last, whatever the direction
    if (c.type === 'number' || c.type === 'date' || c.type === 'year') {
      if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0;
      return num(a, c) - num(b, c);
    }
    const s = x => isBox(x) ? sizeOf(x) : typeof x === 'string' ? x : String(x);
    const x = s(a), y = s(b);
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' });
  }

  /* ---------------------------------------------------------------- charts that describe themselves */

  // Some files say how their chart should look: a title, axis labels with units, a fitted line, where point labels go.
  const textOf = v => typeof v === 'string' ? v.trim() : isMap(v) ? textOf(v.get('text') ?? v.get('label') ?? v.get('title') ?? v.get('name')) : '';
  const numOf = v => { const x = isMap(v) ? v.get('value') : v; return typeof x === 'number' ? x : typeof x === 'string' && NUMTEXT.test(x) ? +x : NaN; };
  const field = (m, names) => { for (const [k, v] of m) if (names.includes(k.toLowerCase().replace(/[^a-z0-9²]/g, ''))) return v; };

  function axisOf(m, a) {
    const axes = field(m, ['axes', 'axis']);
    const v = (isMap(axes) ? field(axes, [a, a + 'axis']) : undefined) ?? field(m, [a + 'axis', a + 'label', a + 'axislabel', a + 'title', a + 'axistitle']);
    if (isBox(v) && !isMap(v)) return null;
    const name = textOf(v); if (!name) return null;
    const unit = textOf((isMap(v) ? field(v, ['units', 'unit']) : undefined) ?? field(m, [a + 'units', a + 'unit']));
    return { name, shown: unit && !name.includes(unit) ? `${name} (${unit})` : name };
  }

  // Only a straight line whose slope and intercept are both stated is drawn; nothing is fitted here.
  function fitOf(m) {
    const f = field(m, ['bestfitline', 'bestfit', 'lineofbestfit', 'fitline', 'fittedline', 'fit', 'linearfit', 'trendline', 'regression', 'regressionline', 'linearregression']);
    if (!isMap(f)) return null;
    const eq = textOf(field(f, ['equation', 'formula'])), N = '\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?';
    const e = new RegExp(`^y=([+-]?${N}|[+-]?)[*·×]?x(?:([+-]${N}))?$`, 'i').exec(eq.replace(/\s/g, '').replace(/[−–]/g, '-'));
    let slope = numOf(field(f, ['slope', 'gradient'])), intercept = numOf(field(f, ['intercept', 'yintercept']));
    if (Number.isNaN(slope) && e) slope = /\d/.test(e[1]) ? +e[1] : +(e[1] + '1');
    if (Number.isNaN(intercept) && e) intercept = +(e[2] || 0);
    if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return null;
    const r2 = numOf(field(f, ['r2', 'r²', 'rsquared'])), pos = textOf(field(f, ['labelposition'])), near = /x\s*[=≈~]\s*(-?\d+(?:\.\d+)?)/i.exec(pos);
    return { slope, intercept, text: (eq || `y = ${slope} x ${intercept < 0 ? '−' : '+'} ${Math.abs(intercept)}`) + (Number.isFinite(r2) && !/r²|r2|r\^2/i.test(eq) ? `, R² = ${r2}` : ''), below: /below|under/i.test(pos), near: near ? +near[1] : null };
  }

  // A table, with the names its surroundings give to its columns.
  function tableAt(root, path) {
    const t = toTable(get(root, path), path); if (!t) return t;
    const cols = t.cols, around = [];
    for (let k = t.kind === 'columns' ? path.length : path.length - 1; k >= 0; k--) { const m = get(root, path.slice(0, k)); if (isMap(m)) { around.push([m, k]); const l = field(m, ['layout']); if (isMap(l)) around.push([l, k]); } }
    let ax = null, ay = null, fit = null, at = -1, from = -1;
    for (const [i, [m, k]] of around.entries()) { ax = axisOf(m, 'x'); ay = axisOf(m, 'y'); fit = fitOf(m); if (ax || ay || fit) { at = k; from = i; break; } }
    if (at < 0) return t;
    const same = s => words(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const named = (a, axis) => { let j = cols.findIndex(c => c.label.toLowerCase() === a); if (j < 0 && axis) j = cols.findIndex(c => same(c.label) === same(axis.name) || same(c.label) === same(axis.shown)); return j; };
    let x = named('x', ax), y = named('y', ay);
    // Without a matching name, a label is only used when a single column is left that it can belong to.
    const free = not => cols.map((c, j) => j).filter(j => j !== not && !cols[j].id && ['number', 'date', 'year'].includes(cols[j].type));
    if (x < 0 && y < 0) { const f = free(-1); if (f.length === 2) [x, y] = f; }
    else if (x < 0) { const f = free(y); if (f.length === 1) x = f[0]; }
    else if (y < 0) { const f = free(x); if (f.length === 1) y = f[0]; }
    if (x === y) return t;
    if (x >= 0 && ax) Object.assign(cols[x], ax);
    if (y >= 0 && ay) Object.assign(cols[y], ay);
    if (x < 0 || y < 0 || cols[y].type !== 'number') return t;
    let title = ''; for (const [m] of around.slice(from)) if ((title = textOf(field(m, ['title', 'charttitle', 'plottitle'])))) break;
    const spot = cols.findIndex(c => /^(label|text)[ _-]?position$/i.test(words(c.label))), label = cols.findIndex(c => /^(label|name|text)$/i.test(c.label) && c.type === 'text');
    t.spec = { x, y, title, fit: cols[x].type === 'number' ? fit : null, spot, label, at };
    return t;
  }

  /* ---------------------------------------------------------------- charts */

  const nameOf = c => c.name || c.label, axisName = c => c.shown || c.label;

  const labelScore = c => (/(^|[^a-z])(name|label|title|gene|sample|category|group|country|city|product)([^a-z]|$)/i.test(words(c.label)) || c.label === NAME ? 2 : 0) - (c.avgLen > 40 ? 5 : 0);

  function suggestChart(t) {
    const cols = t.cols, n = t.rows.length, ix = f => cols.map((c, j) => j).filter(j => f(cols[j]));
    const measures = ix(c => c.measure);
    const cats = ix(c => (c.type === 'text' || c.type === 'yes/no') && !c.id && c.distinct >= 1 && c.avgLen <= 60);
    const base = { x: -1, ys: [], split: -1, agg: 'mean', log: false, sort: 'value' };
    const order = ix(c => c.ordered && c.distinct >= 3).sort((a, b) => (cols[a].type === 'number') - (cols[b].type === 'number'))[0];
    const ys = measures.filter(j => j !== order);
    // Ids or a different text in every row mean a list of things to look up, which reads better as a table.
    if (t.spec) {
      const { x, y, fit, spot } = t.spec, axis = cols[x].type !== 'text' && cols[x].type !== 'yes/no' && cols[x].type !== 'mixed';
      const rising = axis && t.rows.every((r, i) => !i || num(r[x], cols[x]) > num(t.rows[i - 1][x], cols[x]));
      return { ...base, type: !axis ? 'bar' : fit || spot >= 0 || !rising ? 'scatter' : 'line', x, ys: [y], sort: 'file', strong: true };
    }
    const catalogue = n > 3 && cols.some(c => c.id || (c.type === 'text' && c.distinct === n));
    if (order !== undefined && ys.length) {
      const split = cols[order].distinct < n ? cats.filter(j => cols[j].distinct >= 2 && cols[j].distinct <= 8).sort((a, b) => cols[a].distinct - cols[b].distinct)
        .find(j => { const s = new Set(t.rows.map(r => r[j] + '\u0000' + r[order])); return s.size > cols[order].distinct; }) : undefined;
      let pick = [ys[0]];
      if (split === undefined) pick = ys.filter(j => { const a = Math.abs(cols[ys[0]].max) || 1, b = Math.abs(cols[j].max) || 1; return Math.max(a / b, b / a) <= 10; }).slice(0, 4);
      return { ...base, type: 'line', x: order, ys: pick, split: split === undefined ? -1 : split, strong: !catalogue && cols.length <= 8 };
    }
    const unique = cats.filter(j => cols[j].distinct === n).sort((a, b) => labelScore(cols[b]) - labelScore(cols[a]))[0];
    const grouped = cats.filter(j => cols[j].distinct < n && cols[j].distinct >= 2 && cols[j].distinct <= 40).sort((a, b) => labelScore(cols[b]) - labelScore(cols[a]) || cols[a].distinct - cols[b].distinct)[0];
    if (measures.length && n <= 40 && unique !== undefined) return { ...base, type: 'bar', x: unique, ys: [measures[0]], strong: cols.length <= 4 };
    if (measures.length && grouped !== undefined) return { ...base, type: 'bar', x: grouped, ys: [measures[0]], strong: false };
    if (measures.length >= 2 && n >= 8) return { ...base, type: 'scatter', x: measures[0], ys: [measures[1]], strong: false };
    if (measures.length && n >= 8) return { ...base, type: 'hist', x: measures[0], ys: [measures[0]], strong: cols.length <= 2 };
    if (measures.length && unique !== undefined) return { ...base, type: 'bar', x: unique, ys: [measures[0]], strong: false };
    if (grouped !== undefined) return { ...base, type: 'bar', x: grouped, ys: [], agg: 'count', strong: false };
    return null;
  }

  const AGG = {
    mean: a => a.reduce((s, x) => s + x, 0) / a.length,
    sum: a => a.reduce((s, x) => s + x, 0),
    median: a => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; },
    max: a => a.reduce((s, x) => Math.max(s, x), -Infinity),
    min: a => a.reduce((s, x) => Math.min(s, x), Infinity),
    count: a => a.length,
  };
  const AGGNAME = { mean: 'Average', sum: 'Total', median: 'Median', max: 'Highest', min: 'Lowest', count: 'Number of rows' };
  const BLANK = '(blank)';
  const catOf = x => x === undefined || x === null || x === '' ? BLANK : isBox(x) ? brief(x, 40) : String(x);

  function topGroups(t, j, cap) {                                // most common first; the rest are folded together
    const count = new Map();
    for (const r of t.rows) { const k = catOf(r[j]); count.set(k, (count.get(k) || 0) + 1); }
    const first = [...count.keys()];
    if (first.length <= cap) return { names: first, of: k => k };
    const keep = [...count].sort((a, b) => b[1] - a[1]).slice(0, cap - 1).map(e => e[0]);
    const set = new Set(keep), names = first.filter(k => set.has(k)).concat('Other');
    return { names, of: k => set.has(k) ? k : 'Other' };
  }

  function chartNumbers(t, s) {
    const cols = t.cols, xc = cols[s.x], notes = [];
    const skipped = { n: 0 };
    const good = v => { if (!Number.isFinite(v)) return false; return true; };
    if (s.type === 'bar') {
      const count = s.agg === 'count' || !s.ys.length, yc = cols[s.ys[0]];
      const g = new Map();
      for (const r of t.rows) {
        const k = catOf(r[s.x]);
        if (!g.has(k)) g.set(k, []);
        if (count) g.get(k).push(1); else { const v = num(r[s.ys[0]], yc); if (good(v)) g.get(k).push(v); else skipped.n++; }
      }
      let bars = [...g].filter(e => e[1].length).map(([label, a]) => ({ label, value: AGG[count ? 'count' : s.agg](a), n: a.length }));
      const repeats = bars.some(b => b.n > 1);
      if (s.sort === 'value') bars.sort((a, b) => b.value - a.value);
      const total = bars.length, CAP = 40;
      if (total > CAP) { bars = bars.slice(0, CAP); notes.push(`Showing ${s.sort === 'value' ? 'the highest' : 'the first'} ${CAP} of ${total.toLocaleString('en-US')} bars.`); }
      if (skipped.n) notes.push(`${plural(skipped.n, 'row')} with no number left out.`);
      const title = count ? `Number of rows by ${nameOf(xc)}` : repeats ? `${AGGNAME[s.agg]} ${nameOf(yc)} by ${nameOf(xc)}` : `${nameOf(yc)} by ${nameOf(xc)}`;
      return { type: 'bar', bars, title, xLabel: count ? 'Number of rows' : axisName(yc), repeats: repeats && !count, notes };
    }
    if (s.type === 'line') {
      const split = s.split >= 0 && s.ys.length === 1, groups = split ? topGroups(t, s.split, 8) : null;
      const series = split ? groups.names.map(name => ({ name, y: s.ys[0], map: new Map() })) : s.ys.slice(0, 8).map(j => ({ name: nameOf(cols[j]), y: j, map: new Map() }));
      const byName = new Map(series.map(x => [x.name, x]));
      for (const r of t.rows) {
        const x = num(r[s.x], xc);
        if (!good(x)) { skipped.n++; continue; }
        for (const q of split ? [byName.get(groups.of(catOf(r[s.split])))] : series) {
          const y = num(r[q.y], cols[q.y]);
          let p = q.map.get(x); if (!p) q.map.set(x, p = { x, raw: r[s.x], a: [] });
          if (good(y) && !(s.log && y <= 0)) p.a.push(y);
        }
      }
      let merged = false;
      for (const q of series) { q.points = [...q.map.values()].sort((a, b) => a.x - b.x).map(p => { if (p.a.length > 1) merged = true; return { x: p.x, raw: p.raw, y: p.a.length ? AGG[s.agg === 'count' ? 'mean' : s.agg](p.a) : null, n: p.a.length }; }); delete q.map; }
      const agg = AGGNAME[s.agg === 'count' ? 'mean' : s.agg];
      if (merged) notes.push(`${agg} of the rows that share the same ${nameOf(xc)}.`);
      if (skipped.n) notes.push(`${plural(skipped.n, 'row')} with no ${nameOf(xc)} left out.`);
      if (split && groups.names.includes('Other')) notes.push('The less common groups are drawn together as Other.');
      if (s.log) notes.push('Zero and negative values cannot be drawn on a log scale and are left out.');
      const what = series.length > 1 && !split ? 'Values' : nameOf(cols[s.ys[0]]);
      return { type: 'line', series: series.filter(q => q.points.some(p => p.y !== null)), xType: xc.type, title: `${merged ? agg + ' ' + (series.length > 1 && !split ? 'values' : what) : what} over ${nameOf(xc)}`.replace('over (position)', 'in list order') + (split ? `, by ${nameOf(cols[s.split])}` : ''), zoned: !!xc.epoch || t.rows.some(r => typeof r[s.x] === 'string' && /\d:\d.*(Z|[+-]\d{2}:?\d{2})$/.test(r[s.x])), xLabel: axisName(xc), yLabel: split || s.ys.length === 1 ? axisName(cols[s.ys[0]]) : 'Value', repeats: merged, notes };
    }
    if (s.type === 'scatter') {
      const yc = cols[s.ys[0]], groups = s.split >= 0 ? topGroups(t, s.split, 3) : null;
      let pts = [];
      t.rows.forEach((r, i) => { const x = num(r[s.x], xc), y = num(r[s.ys[0]], yc); if (good(x) && good(y) && !(s.log && y <= 0)) pts.push({ x, y, row: i, g: groups ? groups.of(catOf(r[s.split])) : '' }); else skipped.n++; });
      const total = pts.length, CAP = 3000;
      if (total > CAP) { const k = total / CAP; pts = Array.from({ length: CAP }, (_, i) => pts[Math.floor(i * k)]); notes.push(`Showing an even sample of ${CAP.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} points.`); }
      if (skipped.n) notes.push(`${plural(skipped.n, 'row')} left out because a value is missing${s.log ? ' or cannot be drawn on a log scale' : ''}.`);
      if (groups && groups.names.includes('Other')) notes.push('The less common groups are drawn together as Other.');
      return { type: 'scatter', points: pts, groups: groups ? groups.names : [], xType: xc.type, title: `${nameOf(yc)} against ${nameOf(xc)}`, xLabel: axisName(xc), yLabel: axisName(yc), notes };
    }
    // histogram
    const vals = t.rows.map(r => num(r[s.x], xc)).filter(good).sort((a, b) => a - b);
    if (vals.length < t.rows.length) notes.push(`${plural(t.rows.length - vals.length, 'row')} with no number left out.`);
    if (!vals.length) return { type: 'hist', bins: [], title: `Spread of ${nameOf(xc)}`, xLabel: axisName(xc), notes };
    const lo = vals[0], hi = vals[vals.length - 1], q = p => vals[Math.floor(p * (vals.length - 1))];
    const fd = 2 * (q(0.75) - q(0.25)) / Math.cbrt(vals.length);
    const want = lo === hi ? 1 : Math.min(40, Math.max(5, Math.ceil(fd > 0 ? (hi - lo) / fd : Math.log2(vals.length) + 1)));
    let step = niceStep((hi - lo) / want || 1);
    if (step < 1 && vals.every(Number.isInteger)) step = 1;
    const start = Math.floor(lo / step) * step, count = Math.max(1, Math.floor((hi - start) / step + 1e-9) + 1);
    const bins = Array.from({ length: count }, (_, i) => ({ x0: +(start + i * step).toPrecision(12), x1: +(start + (i + 1) * step).toPrecision(12), n: 0 }));
    for (const v of vals) bins[Math.min(count - 1, Math.max(0, Math.floor((v - start) / step + 1e-9)))].n++;
    return { type: 'hist', bins, title: `Spread of ${nameOf(xc)}`, xLabel: axisName(xc), yLabel: 'Number of rows', notes };
  }

  // The chart's numbers, with the file's own title, fitted line and point labels when it shows the columns they are about.
  function chartData(t, s) {
    const d = chartNumbers(t, s), c = t.cols, q = t.spec;
    d.named = s.type === 'bar' && s.ys.length > 0 && !!(c[s.x].shown || c[s.ys[0]].shown); if (d.named) d.groupLabel = axisName(c[s.x]);
    if (!q || s.type === 'hist' || s.x !== q.x || s.ys.length !== 1 || s.ys[0] !== q.y) return d;
    if (q.title && !d.repeats) d.title = q.title;
    if (s.type === 'bar') return d;
    d.fit = q.fit;
    if (s.type === 'scatter' && q.spot >= 0 && d.points.length <= 60) for (const p of d.points) {
      const r = t.rows[p.row]; p.spot = typeof r[q.spot] === 'string' ? r[q.spot].toLowerCase() : 'above';
      p.label = q.label >= 0 && r[q.label] ? String(r[q.label]) : `(${r[q.x]}, ${r[q.y]})`;
    }
    return d;
  }

  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  function ticks(lo, hi, want = 5) {
    if (lo === hi) { const d = Math.abs(lo) || 1; lo -= d * 0.5; hi += d * 0.5; }
    const step = niceStep((hi - lo) / want), a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9), out = [];
    for (let k = a; k <= b; k++) out.push(+(k * step).toPrecision(12));
    return out;
  }
  function logTicks(lo, hi) {
    const a = Math.floor(Math.log10(lo) + 1e-9), b = Math.max(a + 1, Math.ceil(Math.log10(hi) - 1e-9)), out = [];
    const skip = Math.ceil((b - a) / 6);
    for (let k = a; k <= b; k += skip) out.push(+Math.pow(10, k).toPrecision(12));
    if (out[out.length - 1] < hi) out.push(Math.pow(10, a + skip * out.length));
    return out;
  }
  function timeTicks(lo, hi, want = 6) {
    const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H, span = (hi - lo) || D;
    const fixed = [S, 5 * S, 15 * S, 30 * S, M, 5 * M, 15 * M, 30 * M, H, 3 * H, 6 * H, 12 * H, D, 2 * D, 7 * D, 14 * D];
    const out = [], step = fixed.find(x => span / x <= want);
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p2 = x => String(x).padStart(2, '0');
    if (step) {
      for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) {
        const d = new Date(t), day = `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
        out.push({ x: t, label: step >= D ? day : (d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds()) ? `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}${step < M ? ':' + p2(d.getUTCSeconds()) : ''}` : day });
      }
      return out;
    }
    const months = span / (30.44 * D), ms = [1, 2, 3, 6, 12].find(m => months / m <= want) || 12 * niceStep(months / 12 / want);
    const first = new Date(lo);
    let k = Math.ceil((first.getUTCFullYear() * 12 + first.getUTCMonth()) / ms) * ms;
    for (; ; k += ms) {
      const t = new Date(0).setUTCFullYear(Math.floor(k / 12), k % 12, 1);
      if (t > hi) break;
      if (t >= lo) out.push({ x: t, label: ms >= 12 ? String(Math.floor(k / 12)) : `${MON[k % 12]} ${Math.floor(k / 12)}` });
    }
    return out;
  }
  function fmt(v) {
    if (!Number.isFinite(v)) return String(v);
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e15 || a < 1e-4)) return v.toExponential(2).replace('e+', 'e');
    return v.toLocaleString('en-US', { maximumFractionDigits: a >= 1000 ? 1 : a >= 1 ? 3 : 6 });
  }
  function fmtTick(v, compact) {
    if (compact && Math.abs(v) >= 1000) {
      const [d, u] = Math.abs(v) >= 1e12 ? [1e12, 'T'] : Math.abs(v) >= 1e9 ? [1e9, 'B'] : Math.abs(v) >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
      if (Math.abs(v) < 1e15) return +(v / d).toPrecision(6) + u;
    }
    return fmt(v);
  }

  /* ---------------------------------------------------------------- networks */

  function findNetwork(root) {
    const ENDS = [['source', 'target'], ['from', 'to'], ['src', 'dst'], ['start', 'end']];
    const inner = x => isMap(x) ? (isMap(x.get('data')) ? x.get('data') : x) : null;   // Cytoscape keeps fields under "data"
    const endsOf = list => {
      if (!isArr(list) || !list.length) return null;
      return ENDS.find(([a, b]) => list.every(e => { const m = inner(e); return m && m.has(a) && m.has(b) && m.get(a) !== null && m.get(b) !== null; }));
    };
    const idOf = v => isMap(v) ? String(v.get('id') ?? v.get('name') ?? '') : String(v);
    function build(nodeList, linkList, ends, directed, path) {
      const nodes = [], ix = new Map();
      const add = (id, m) => { if (!ix.has(id)) { ix.set(id, nodes.length); nodes.push({ id, label: id, group: null, deg: 0, data: m }); } return ix.get(id); };
      (nodeList || []).forEach((x, i) => {
        const m = inner(x);
        const id = m ? String(m.get('id') ?? m.get('name') ?? m.get('key') ?? m.get('label') ?? i) : String(x);
        const node = nodes[add(id, m)];
        if (m) { const l = m.get('label') ?? m.get('name') ?? m.get('title'); if (l !== undefined && l !== null && !isBox(l)) node.label = String(l); const g = m.get('group') ?? m.get('type') ?? m.get('category') ?? m.get('class'); if (g !== undefined && g !== null && !isBox(g)) node.group = String(g); }
      });
      const declared = nodes.length;
      const links = [];
      for (const e of linkList) {
        const m = inner(e); let a = idOf(m.get(ends[0])), b = idOf(m.get(ends[1]));
        // D3 style: links may point to nodes by position
        const byPos = (raw, s) => !ix.has(s) && typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < declared ? raw : add(s, null);
        const s = byPos(m.get(ends[0]), a), t = byPos(m.get(ends[1]), b);
        const l = m.get('label') ?? m.get('type') ?? m.get('relation');
        links.push({ s, t, label: l !== undefined && l !== null && !isBox(l) ? String(l) : '' }); nodes[s].deg++; nodes[t].deg++;
      }
      return { nodes, links, directed, path };
    }
    const tryMap = (m, path) => {
      if (!isMap(m)) return null;
      const links = m.get('links') ?? m.get('edges'), nodes = m.get('nodes') ?? m.get('vertices'), ends = endsOf(links);
      return ends && isArr(nodes) ? build(nodes, links, ends, m.get('directed') === true, path) : null;
    };
    if (isArr(root)) { const e = endsOf(root); return e && root.length >= 2 && !(e[0] === 'start') ? build(null, root, e, false, []) : null; }
    if (!isMap(root)) return null;
    let r = tryMap(root, []); if (r) return r;
    for (const [k, x] of root) if ((r = tryMap(x, [k]))) return r;
    return null;
  }

  /* ---------------------------------------------------------------- choosing the view */

  function suggest(root) {
    const network = findNetwork(root), tables = findTables(root);
    const out = { network, tables, view: 'tree', why: '' };
    if (!isBox(root)) { out.why = 'It holds a single value.'; return out; }
    if (network) { out.view = 'diagram'; out.why = `It lists ${plural(network.nodes.length, 'node')} and ${plural(network.links.length, 'link')}, so it opened as a network.`; return out; }
    const kids = isMap(root) && ['children', 'nodes', 'items'].find(k => isArr(root.get(k)) && root.get(k).some(x => isMap(x) && isArr(x.get(k))));
    if (kids) { out.view = 'diagram'; out.why = `Its parts are nested under “${kids}”, so it opened as a diagram.`; return out; }
    const all = leaves(root);
    for (const b of tables) {
      const t = tableAt(root, b.path); if (!t.spec || leaves(get(root, b.path.slice(0, t.spec.at))) / all < 0.5) continue;
      tables.splice(tables.indexOf(b), 1); tables.unshift(b);
      out.view = 'chart'; out.why = `It describes its own chart, ${nameOf(t.cols[t.spec.y])} against ${nameOf(t.cols[t.spec.x])}, so it opened as one.`; return out;
    }
    const best = tables[0];
    if (best && best.leaves / all >= 0.5) {
      const t = tableAt(root, best.path), c = suggestChart(t);
      const rows = plural(t.rows.length, 'row');
      if (c && c.strong) { out.view = 'chart'; out.why = c.type === 'line' ? `It has ${rows} with numbers over ${t.cols[c.x].label === POSITION ? 'their position' : t.cols[c.x].label}, so it opened as a chart.` : `It has ${rows}, each with a name and a number, so it opened as a chart.`; if (t.kind === 'list') out.why = `It is a list of ${plural(t.rows.length, 'number')}, so it opened as a chart.`; }
      else { out.view = 'table'; out.why = `It has ${rows} that share the same fields, so it opened as a table.`; }
      return out;
    }
    out.why = 'Its parts have different shapes, so it opened as a tree.';
    return out;
  }

  return { parse, JsonError, stringify, scalar, stats, leaves, brief, search, pathStr, get, isBox, isMap, isArr, sizeOf, typeOf, plural,
    tableKind, toTable, tableAt, findTables, toCSV, compare, num, dateMs, suggestChart, chartData, AGGNAME, catOf, ticks, logTicks, timeTicks, fmt, fmtTick,
    findNetwork, suggest, POSITION };
});
