(function () {
  'use strict';
  const J = window.JV, C = window.Charts, $ = id => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) { const v = props[k]; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e && k !== 'role' && !k.startsWith('aria')) e[k] = v; else e.setAttribute(k, v); } e.append(...kids.filter(x => x !== null && x !== undefined && x !== false)); return e; };
  const EDIT_LIMIT = 2e6;
  const VIEWS = [['tree', 'Tree'], ['table', 'Table'], ['chart', 'Chart'], ['diagram', 'Diagram'], ['text', 'Text']];
  let S = null;                 // the open document
  let autoSource = false;       // the source pane opened itself because of a mistake
  let view = 'tree', live = null;   // live = what the current view gives back (redraw, …)

  /* ---------- small things ---------- */
  let toastT; const toast = m => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200); };
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const a = h('textarea', { value: text, style: 'position:fixed;opacity:0' }); document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); if (!ok) return toast('Could not copy. Select the text and copy it by hand.'); }
    toast(`${what} copied`);
  }
  function save(name, body, type) { const u = URL.createObjectURL(body instanceof Blob ? body : new Blob([body], { type })); const a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); toast(`Saved ${name}`); }
  const stem = () => (S.name || 'data').replace(/\.[^.]+$/, '') || 'data';
  function saveSVG(svg, name, kind) {
    const text = new XMLSerializer().serializeToString(svg);
    if (kind === 'svg') return save(name + '.svg', text, 'image/svg+xml');
    const W = +svg.getAttribute('width'), H = +svg.getAttribute('height'), k = Math.min(2, 12000 / Math.max(W, H)), img = new Image();
    img.onload = () => { const cv = h('canvas', { width: W * k, height: H * k }); cv.getContext('2d').drawImage(img, 0, 0, W * k, H * k); cv.toBlob(b => b ? save(name + '.png', b) : toast('The picture is too large to save as PNG. Try SVG.')); };
    img.onerror = () => toast('The picture could not be made. Try SVG.'); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  }
  const bytes = n => n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1e3).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`;
  function marked(parent, text, q) {
    if (!q) return parent.append(text);
    const low = text.toLowerCase(); let i = 0, k;
    if (low.length !== text.length) return parent.append(text);
    while ((k = low.indexOf(q, i)) >= 0) { parent.append(text.slice(i, k), h('mark', {}, text.slice(k, k + q.length))); i = k + q.length; }
    parent.append(text.slice(i));
  }
  const seg = (items, now, pick, label) => { const d = h('div', { class: 'seg', role: 'group', 'aria-label': label }); for (const [v, t] of items) d.append(h('button', { 'aria-pressed': String(v === now), onclick: () => pick(v) }, t)); return d; };
  const picker = (label, items, now, pick) => { const s = h('select', { onchange: () => pick(s.value) }); for (const [v, t] of items) s.append(h('option', { value: v, selected: String(v) === String(now) }, t)); return h('label', {}, label, s); };
  const searchBox = (hint, value, on) => { let t; const i = h('input', { type: 'search', placeholder: hint, value, 'aria-label': hint, oninput: () => { clearTimeout(t); t = setTimeout(() => on(i.value), S.stats.values > 2e5 ? 350 : 120); } }); return i; };
  // Only the rows on screen exist in the page, so a very long file scrolls smoothly.
  function windowed(scroll, inner, size, top, make) {
    let a = -1, b = -1, count = 0;
    const draw = force => { const s = Math.max(0, Math.floor((scroll.scrollTop - top) / size) - 8), e = Math.min(count, Math.ceil((scroll.scrollTop + scroll.clientHeight) / size) + 8); if (!force && s === a && e === b) return; a = s; b = e; inner.querySelectorAll('[data-v]').forEach(x => x.remove()); const f = document.createDocumentFragment(); for (let i = s; i < e; i++) { const r = make(i); r.dataset.v = 1; r.style.top = top + i * size + 'px'; f.append(r); } inner.append(f); };
    draw.count = n => { count = n; inner.style.height = n * size + top + 'px'; draw(true); };
    scroll.addEventListener('scroll', () => draw(false), { passive: true }); return draw;
  }

  /* ---------- opening ---------- */
  function read(text) {
    const r = J.parse(text), s = J.suggest(r.value);
    return { root: r.value, format: r.format, notes: r.notes, stats: J.stats(r.value), sug: s, tables: s.tables.map(t => t.path) };
  }
  function openText(text, name, { keep = false } = {}) {
    let doc = null, error = null;
    try { doc = read(text); } catch (e) { if (!(e instanceof J.JsonError)) throw e; error = e; }
    const old = S;
    S = { text, name, error, ...(doc || { root: null, notes: [], stats: { values: 0 }, sug: { view: 'tree', why: '' }, tables: [] }), size: new Blob([text]).size, expanded: new Set(), sel: null, find: '', ti: 0, sort: null, filter: '', chart: null, dia: null, indent: '2', sortKeys: false, startDepth: true };
    if (doc) expandStart();
    $('landing').hidden = true; $('work').hidden = false; $('tabs').hidden = false; $('toggle-src').hidden = false; $('open-file').hidden = false; document.body.classList.add('open'); document.title = `${name} · JSON Viewer`;
    if (!keep) { const big = text.length > EDIT_LIMIT; $('code').value = big ? '' : text; $('code').disabled = big; $('code').placeholder = big ? 'This file is too large to edit here. All the views still work.' : ''; $('code').scrollTop = 0; if (error) { autoSource = autoSource || $('source').hidden; showSource(true); } else if (autoSource) { autoSource = false; showSource(false); } }
    if (!keep || (old && old.error) || !doc) view = S.sug.view;
    gutter(); render();
  }
  function expandStart() { let n = 0, level = [S.root]; while (level.length) { const next = []; for (const v of level) { if (!J.isBox(v)) continue; n += J.sizeOf(v); if (n > 120 && v !== S.root) return; S.expanded.add(v); for (const x of v.values()) if (J.isBox(x)) next.push(x); } level = next; } }
  async function openFile(f, extra) {
    if (!f) return;
    if (f.size > 400e6) return toast(`${f.name} is ${bytes(f.size)}. The viewer opens files up to 400 MB.`);
    if (f.size > 5e6) { toast(`Reading ${f.name}…`); await new Promise(r => setTimeout(r, 60)); }
    try {
      const b = new Uint8Array(await f.arrayBuffer()), enc = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8';
      openText(new TextDecoder(enc).decode(b), f.name); if (extra) toast(`Opened ${f.name}. Drop one file at a time to see the others.`);
    } catch (e) { console.error(e); toast(`${f.name} could not be opened: ${e.message}`); }
  }
  function goHome() { S = null; live = null; $('landing').hidden = false; $('work').hidden = true; $('tabs').hidden = true; $('toggle-src').hidden = true; $('open-file').hidden = true; $('paste').value = ''; $('view-paste').disabled = true; document.body.classList.remove('open'); document.title = 'JSON Viewer'; showSource(false); C.tip.hide(); }

  /* ---------- source pane ---------- */
  function showSource(on) { $('source').hidden = !on; $('toggle-src').setAttribute('aria-pressed', String(on)); if (S) { gutter(); if (live && live.resize) live.resize(); } }
  function gutter() {
    if (!S || $('source').hidden) return;
    const n = $('code').value.split('\n').length, bad = S.error ? S.error.line : 0, g = $('gutter'); g.replaceChildren();
    if ($('code').disabled) return;
    if (bad) g.append(Array.from({ length: bad - 1 }, (_, i) => i + 1 + '\n').join(''), h('b', {}, String(bad)), Array.from({ length: Math.max(0, n - bad) }, (_, i) => '\n' + (bad + i + 1)).join(''));
    else g.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
    g.scrollTop = $('code').scrollTop; const st = $('src-state'); st.textContent = S.error ? `Mistake on line ${bad}` : 'Edits show at once'; st.classList.toggle('bad', !!S.error);
  }
  let editT; $('code').addEventListener('input', () => { clearTimeout(editT); editT = setTimeout(() => S && openText($('code').value, S.name, { keep: true }), 300); });
  $('code').addEventListener('scroll', () => { $('gutter').scrollTop = $('code').scrollTop; });
  function jumpTo(pos) { showSource(true); const c = $('code'); if (c.disabled) return; c.focus(); c.setSelectionRange(pos, Math.min(c.value.length, pos + 1)); c.scrollTop = Math.max(0, (S.error.line - 6) * 19); }

  /* ---------- frame ---------- */
  function render() {
    C.tip.hide(); live = null;
    $('tabs').replaceChildren(...VIEWS.map(([id, label]) => { const off = S.error || (id === 'table' && !tablePaths().length) || (id === 'chart' && !tablePaths().length) || (id === 'diagram' && !J.isBox(S.root)); return h('button', { role: 'tab', id: 'tab-' + id, 'aria-selected': String(!S.error && view === id), class: off ? 'off' : '', disabled: !!S.error, onclick: () => go(id) }, label); }));
    const sum = $('summary'); sum.replaceChildren(h('strong', {}, S.name));
    if (!S.error) {
      sum.append(h('span', {}, `${S.format}, ${bytes(S.size)}, ${J.plural(S.stats.values, 'value')}, ${J.plural(S.stats.depth, 'level')} deep`), h('span', { class: 'why' }, S.sug.why));
      if (S.notes.length === 1) sum.append(h('details', { open: true }, h('summary', {}, 'Worth knowing'), h('p', {}, S.notes[0])));
      else if (S.notes.length) sum.append(h('details', {}, h('summary', {}, `Worth knowing (${S.notes.length})`), h('ul', {}, ...S.notes.map(n => h('li', {}, n)))));
    } else sum.append(h('span', {}, bytes(S.size)));
    const v = $('view'); v.replaceChildren(); $('inspector').hidden = true;
    if (S.error) return errorView(v);
    ({ tree: treeView, table: tableView, chart: chartView, diagram: diagramView, text: textView })[view](v);
    if (S.sel && view !== 'chart' && view !== 'text') inspect(S.sel.path, S.sel.value);
  }
  function go(id) { view = id; render(); $('tab-' + id).focus({ preventScroll: true }); }
  function errorView(v) {
    const e = S.error, pre = h('pre', {}, `${e.excerpt}\n`, h('b', {}, ' '.repeat(e.caret) + '^'));
    v.append(h('div', { class: 'scroll', style: 'display:flex' }, h('div', { class: 'error' }, h('h2', {}, `Line ${e.line}, character ${e.col}`), h('p', {}, e.message), S.text.trim() ? pre : null, S.text.trim() && !$('code').disabled ? h('button', { class: 'btn primary', onclick: () => jumpTo(e.pos) }, 'Go to the mistake') : null)));
  }
  const empty = (v, title, text, ...btn) => v.append(h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), ...btn));

  /* ---------- the strip under a selected value ---------- */
  function inspect(path, value) {
    S.sel = { path, value }; const box = $('inspector'), was = box.hidden; box.hidden = false; box.replaceChildren();
    const size = J.isBox(value) ? (J.isArr(value) ? J.plural(value.length, 'item') : J.plural(value.size, 'field')) : typeof value === 'string' ? `text, ${J.plural([...value].length, 'character')}` : { number: 'number', bigint: 'number', boolean: 'true or false', object: 'null' }[typeof value];
    const full = J.isBox(value) ? null : typeof value === 'string' ? value : J.brief(value, 1e6), line = h('div', { class: 'line' });
    if (path) line.append(h('code', {}, J.pathStr(path)));
    line.append(h('span', { class: 't-box' }, size), h('span', { class: 'gap' }));
    const btn = (t, f) => line.append(h('button', { class: 'btn small', onclick: f }, t));
    if (typeof value === 'string' && /^https?:\/\/\S+$/i.test(value)) line.append(h('a', { class: 'btn small', href: value, target: '_blank', rel: 'noopener noreferrer', style: 'text-decoration:none;color:inherit' }, 'Open link'));
    if (path && view !== 'tree') btn('Show in tree', () => { reveal(path); go('tree'); });
    if (J.isBox(value) && J.tableKind(value) && path) btn('Open as table', () => openTable(path, 'table'));
    if (J.isBox(value) && J.sizeOf(value) && path && view !== 'diagram') btn('Open as diagram', () => { S.dia = { mode: 'structure', path }; go('diagram'); });
    if (path) btn('Copy path', () => copy(J.pathStr(path), 'Path'));
    btn('Copy value', () => copy(J.isBox(value) ? J.stringify(value, 2) : full, 'Value'));
    box.append(line); if (full !== null) box.append(h('pre', { class: 't-' + J.typeOf(value) }, full.length > 20000 ? full.slice(0, 20000) + '…' : full === '' ? '(empty text)' : full));
    if (was && live && live.resize) live.resize();
  }

  /* ---------- tree ---------- */
  function reveal(path) { let v = S.root; S.expanded.add(v); for (const k of path.slice(0, -1)) { v = J.isMap(v) ? v.get(k) : v[k]; S.expanded.add(v); } S.goto = J.pathStr(path); }
  function treeView(v) {
    let rows, hits = [], total = 0, at = -1;
    const flat = () => { rows = [{ key: null, v: S.root, d: 0, up: null }]; if (J.isBox(S.root)) (function walk(p) { if (!S.expanded.has(p.v)) return; for (const [k, x] of p.v.entries()) { const r = { key: k, v: x, d: p.d + 1, up: p }; rows.push(r); if (J.isBox(x)) walk(r); } })(rows[0]); };
    const pathOf = r => { const p = []; for (; r.up; r = r.up) p.unshift(r.key); return p; };
    const count = h('span', { class: 'count' }), prev = h('button', { class: 'btn small', onclick: () => step(-1), hidden: true }, 'Previous'), next = h('button', { class: 'btn small', onclick: () => step(1), hidden: true }, 'Next');
    const box = searchBox('Find a name or value', S.find, q => { S.find = q.trim(); find(); }); box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } });
    const scroll = h('div', { class: 'scroll', tabindex: 0, role: 'tree', 'aria-label': 'JSON tree' }), inner = h('div', { class: 'tree' }); scroll.append(inner);
    v.append(h('div', { class: 'bar' }, box, count, prev, next, h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: expandAll }, 'Expand all'), h('button', { class: 'btn small', onclick: () => { S.expanded = new Set([S.root]); refresh(); scroll.scrollTop = 0; } }, 'Collapse all')), scroll);
    let sel = -1; const draw = windowed(scroll, inner, 26, 6, make);
    function make(i) {
      const r = rows[i], x = r.v, boxy = J.isBox(x), n = boxy ? J.sizeOf(x) : 0, on = S.expanded.has(x), q = S.find.toLowerCase();
      const e = h('div', { class: 'row' + (i === sel ? ' sel' : ''), role: 'treeitem', 'aria-level': r.d + 1, 'aria-selected': String(i === sel) }); if (n) e.setAttribute('aria-expanded', String(on));
      for (let k = 0; k < r.d; k++) e.append(h('span', { class: 'guide' }));
      const tw = h('button', { class: 'tw' + (on ? ' on' : ''), tabindex: -1, 'aria-label': on ? 'Collapse' : 'Expand' }); if (n) { tw.innerHTML = '<svg viewBox="0 0 10 10"><path d="M2 0l7 5-7 5z"/></svg>'; tw.onclick = ev => { ev.stopPropagation(); sel = i; toggle(i); }; } else tw.style.visibility = 'hidden'; e.append(tw);
      if (r.key !== null) { const k = h('span', { class: typeof r.key === 'number' ? 'idx' : 't-key' }); marked(k, String(r.key), typeof r.key === 'number' ? '' : q); e.append(k, h('span', { class: 'sep' }, ': ')); }
      if (boxy) e.append(h('span', { class: 't-box' }, J.isArr(x) ? `[${n.toLocaleString('en-US')}]` : `{${n.toLocaleString('en-US')}}`, on || !n ? '' : '  ' + J.brief(x, 90)));
      else { const s = h('span', { class: 't-' + J.typeOf(x) }); marked(s, J.brief(x, 400), q); e.append(s); }
      e.onclick = () => { sel = i; choose(); }; e.ondblclick = () => { if (n) toggle(i); }; return e;
    }
    function refresh() { flat(); draw.count(rows.length); }
    function toggle(i) { const x = rows[i].v; S.expanded.has(x) ? S.expanded.delete(x) : S.expanded.add(x); refresh(); choose(); }
    function choose() { draw(true); const r = rows[sel]; if (r) inspect(pathOf(r), r.v); }
    function show(i) { const y = 6 + i * 26, sc = scroll; if (y < sc.scrollTop + 30 || y > sc.scrollTop + sc.clientHeight - 60) sc.scrollTop = Math.max(0, y - sc.clientHeight / 2); draw(true); }
    function keys(e) {
      const r = rows[sel]; let k = sel;
      if (e.key === 'ArrowDown') k = Math.min(rows.length - 1, sel + 1); else if (e.key === 'ArrowUp') k = Math.max(0, sel - 1); else if (e.key === 'Home') k = 0; else if (e.key === 'End') k = rows.length - 1;
      else if (e.key === 'ArrowRight' && r) { if (J.isBox(r.v) && J.sizeOf(r.v)) { if (!S.expanded.has(r.v)) { e.preventDefault(); toggle(sel); scroll.focus(); return; } k = sel + 1; } }
      else if (e.key === 'ArrowLeft' && r) { if (S.expanded.has(r.v) && J.isBox(r.v)) { e.preventDefault(); toggle(sel); scroll.focus(); return; } if (r.up) k = rows.indexOf(r.up); } else return;
      e.preventDefault(); sel = k; choose(); show(k);
    }
    function expandAll() { if (S.stats.values > 300000) toast('This file is very large, so only the first levels were opened.'); let n = 0, level = [S.root]; while (level.length && n < 300000) { const nx = []; for (const x of level) if (J.isBox(x)) { S.expanded.add(x); n += J.sizeOf(x); for (const y of x.values()) if (J.isBox(y)) nx.push(y); if (n > 300000) break; } level = nx; } refresh(); }
    function find() {
      at = -1; const q = S.find; prev.hidden = next.hidden = !q; if (!q) { hits = []; count.textContent = ''; draw(true); return; }
      const r = J.search(S.root, q); hits = r.hits; total = r.total; count.textContent = total ? J.plural(total, 'match', 'matches') : 'No matches'; prev.hidden = next.hidden = !total; if (total) step(1); else draw(true);
    }
    function step(d) { if (!hits.length) return; at = (at + d + hits.length) % hits.length; count.textContent = `${(at + 1).toLocaleString('en-US')} of ${total.toLocaleString('en-US')}${total > hits.length ? ` (first ${hits.length.toLocaleString('en-US')} can be stepped through)` : ''}`; seek(hits[at]); }
    function seek(path) { if (!J.isBox(S.root)) return; reveal(path); S.goto = null; flat(); const want = path; let i = 0; for (let k = 0; k < want.length; k++) { i++; while (rows[i] && !(rows[i].d === k + 1 && rows[i].key === want[k])) i++; } refresh(); sel = i; show(i); choose(); }
    scroll.addEventListener('keydown', keys); refresh();
    if (S.goto) { const p = S.sel && S.sel.path; S.goto = null; if (p) requestAnimationFrame(() => p.length ? seek(p) : (sel = 0, choose())); } else if (S.find) find();
    live = { redraw: () => draw(true), resize: () => draw(true) };
  }

  /* ---------- table ---------- */
  const tablePaths = () => S.tables;
  const nameOf = p => p.length ? J.pathStr(p).slice(1).replace(/^\./, '') : 'Whole file';
  function openTable(path, where) { const key = J.pathStr(path); let i = S.tables.findIndex(p => J.pathStr(p) === key); if (i < 0) { S.tables.push(path); i = S.tables.length - 1; } pickTable(i); go(where); }
  function pickTable(i) { S.ti = +i; S.sort = null; S.filter = ''; S.chart = null; }
  function currentTable() { const p = tablePaths()[S.ti], key = J.pathStr(p); if (!S.cache || S.cache.key !== key) S.cache = { key, t: J.toTable(J.get(S.root, p), p) }; return S.cache.t; }
  const tableChooser = () => tablePaths().length > 1 ? picker('Data', tablePaths().map((p, i) => [i, nameOf(p)]), S.ti, i => { pickTable(i); render(); }) : null;
  function tableView(v) {
    if (!tablePaths().length) return empty(v, 'Nothing here lines up as a table', 'A table needs a list of similar records. The tree shows everything in this file.', h('button', { class: 'btn primary', onclick: () => go('tree') }, 'Open the tree'));
    const t = currentTable(), cols = t.cols, count = h('span', { class: 'count' }); let order;
    const box = searchBox('Filter rows', S.filter, q => { S.filter = q; arrange(); });
    v.append(h('div', { class: 'bar' }, tableChooser(), box, count, h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: () => copy(J.toCSV(t, order).replace(/\r\n/g, '\n'), 'Table') }, 'Copy as CSV'), h('button', { class: 'btn small', onclick: () => save(stem() + '.csv', '\ufeff' + J.toCSV(t, order), 'text/csv') }, 'Save CSV')));
    const holder = h('div', { style: 'display:contents' }); v.append(holder);
    const notes = [t.note, t.dropped ? `${J.plural(t.dropped, 'more column is', 'more columns are')} only in the Tree view.` : ''].filter(Boolean); if (notes.length) v.append(h('div', { class: 'note' }, notes.join(' ')));
    const show = x => x === undefined ? '' : J.isBox(x) ? (J.isArr(x) && x.length <= 4 && x.every(y => !J.isBox(y)) ? x.map(y => J.brief(y, 30).replace(/^"|"$/g, '')).join(', ') : J.isArr(x) ? `[${J.plural(x.length, 'item')}]` : `{${J.plural(x.size, 'field')}}`) : typeof x === 'string' ? x : J.brief(x, 60);
    const wide = cols.map((c, j) => { let w = Math.max(C.width(c.label, 13.5, 600) + 34, 64); for (let i = 0; i < Math.min(80, t.rows.length); i++) w = Math.max(w, C.width(show(t.rows[i][j]).slice(0, 60), 13.5) + 26); return Math.min(340, Math.ceil(w)); }), gn = 24 + String(t.rows.length).length * 8, totalW = wide.reduce((a, b) => a + b, gn);
    let selKey = '';
    function arrange() {
      const q = S.filter.trim().toLowerCase(); order = [...t.rows.keys()];
      if (q) order = order.filter(i => t.rows[i].some(x => x !== undefined && (J.isBox(x) ? J.stringify(x, 0) : String(x)).toLowerCase().includes(q)));
      if (S.sort) { const { j, d } = S.sort, c = cols[j], none = x => x === undefined || x === null; order.sort((a, b) => { const x = t.rows[a][j], y = t.rows[b][j]; if (none(x) || none(y)) return none(x) - none(y) || a - b; return d * J.compare(x, y, c) || a - b; }); }
      count.textContent = q ? `${order.length.toLocaleString('en-US')} of ${J.plural(t.rows.length, 'row')}` : `${J.plural(t.rows.length, 'row')}, ${J.plural(cols.length, 'column')}`; paint();
    }
    let sc, draw;
    function paint() {
      const x = sc ? sc.scrollLeft : 0; sc = h('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': 'Table' }); const grid = h('div', { class: 'grid', role: 'table', 'aria-rowcount': order.length, style: `min-width:${totalW}px` });
      grid.append(h('div', { class: 'ghead', role: 'row' }, h('div', { class: 'gn gh', style: `width:${gn}px;cursor:default` }), ...cols.map((c, j) => { const on = S.sort && S.sort.j === j; return h('button', { class: 'gh', role: 'columnheader', title: `Sort by ${c.label}`, 'aria-sort': on ? (S.sort.d > 0 ? 'ascending' : 'descending') : 'none', style: `width:${wide[j]}px${c.type === 'number' ? ';text-align:right' : ''}`, onclick: () => { S.sort = !on ? { j, d: 1 } : S.sort.d > 0 ? { j, d: -1 } : null; arrange(); } }, h('b', {}, c.label), h('span', {}, on ? (S.sort.d > 0 ? '↑ ' : '↓ ') : '', c.type === 'nested' ? 'list or object' : c.type)); })));
      sc.append(grid); holder.replaceChildren(sc);
      if (!order.length) grid.append(h('div', { class: 'empty', style: 'position:sticky;left:0' }, h('p', {}, 'No rows match this filter.')));
      const q = S.filter.trim().toLowerCase();
      draw = windowed(sc, grid, 32, 46, i => {
        const r = order[i], e = h('div', { class: 'gr', role: 'row' }, h('div', { class: 'gc gn', style: `width:${gn}px` }, String(r + 1)));
        cols.forEach((c, j) => { const x = t.rows[r][j], key = r + ':' + j, d = h('div', { class: 'gc' + (c.type === 'number' ? ' n' : '') + (key === selKey ? ' sel' : '') + (x === null ? ' t-null' : typeof x === 'boolean' ? ' t-boolean' : J.isBox(x) ? ' t-box' : ''), role: 'cell', style: `width:${wide[j]}px`, onclick: () => { selKey = key; draw(true); if (x === undefined) { S.sel = null; $('inspector').hidden = true; } else inspect(cols[j].path === null ? t.path.concat(t.rowKeys[r]) : t.cellPath(r, j), cols[j].path === null ? J.get(S.root, t.path.concat(t.rowKeys[r])) : x); } }); marked(d, show(x).slice(0, 300), q); e.append(d); }); return e;
      }); draw.count(order.length); sc.scrollLeft = x;
    }
    arrange(); live = { resize: () => draw(true) };
  }

  /* ---------- chart ---------- */
  function chartView(v) {
    const none = (title, text) => empty(v, title, text, h('button', { class: 'btn primary', onclick: () => go(tablePaths().length ? 'table' : 'tree') }, tablePaths().length ? 'Open the table' : 'Open the tree'));
    if (!tablePaths().length) return none('Nothing here to chart', 'A chart needs a list of numbers, or records that share the same fields.');
    const t = currentTable(), cols = t.cols; S.chart = S.chart || J.suggestChart(t);
    if (!S.chart) { if (tablePaths().length > 1) v.append(h('div', { class: 'bar' }, tableChooser())); return none('No numbers to chart in this part', 'None of its columns hold measurements or groups that repeat.'); }
    const s = S.chart, ix = f => cols.map((c, j) => [j, c.label]).filter(([j]) => f(cols[j])), nums = ix(c => c.type === 'number'), axis = ix(c => ['number', 'date', 'year'].includes(c.type)), cats = ix(c => c.type !== 'empty' && c.type !== 'nested'), groups = ix(c => ['text', 'yes/no', 'mixed'].includes(c.type) && c.distinct > 1 && c.distinct < t.rows.length);
    const set = p => { S.chart = { ...S.chart, ...p }; render(); };
    const type = id => {
      const n = { type: id }, first = (list, not) => (list.find(([j]) => cols[j].measure && j !== not) || list.find(([j]) => j !== not) || [-1])[0], ok = (list, j) => list.some(e => e[0] === j), y = s.ys.length && ok(nums, s.ys[0]) ? s.ys[0] : first(nums);
      if (id === 'bar') { n.ys = y >= 0 ? [y] : []; if (y < 0) n.agg = 'count'; n.x = ok(cats, s.x) && s.x !== y ? s.x : (groups[0] || cats.find(([j]) => j !== y) || cats[0])[0]; }
      else if (id === 'hist') { n.x = y; n.ys = [y]; }
      else { n.x = ok(axis, s.x) && s.x !== y ? s.x : ((axis.find(([j]) => cols[j].ordered && j !== y) || [first(axis, y)])[0]); n.ys = [y]; n.agg = s.agg === 'count' ? 'mean' : s.agg; if (n.x < 0) return toast('This needs two columns of numbers or dates.'); }
      set(n);
    };
    const types = [['bar', 'Bars']]; if (axis.length > 1 && nums.length) types.push(['line', 'Line'], ['scatter', 'Dots']); if (nums.length) types.push(['hist', 'Spread']);
    const bar = h('div', { class: 'bar' }, tableChooser(), seg(types, s.type, type, 'Kind of chart'));
    const AG = Object.entries(J.AGGNAME);
    if (s.type === 'bar') { bar.append(picker('Bars for', cats, s.x, j => set({ x: +j })), picker('showing', AG.filter(([k]) => k === 'count' || nums.length), s.ys.length ? s.agg : 'count', a => set({ agg: a, ys: s.ys.length ? s.ys : [nums[0] ? nums[0][0] : -1].filter(j => j >= 0) }))); if (s.agg !== 'count' && s.ys.length) bar.append(picker('of', nums, s.ys[0], j => set({ ys: [+j] }))); bar.append(picker('Order', [['value', 'Largest first'], ['file', 'As in the file']], s.sort, x => set({ sort: x }))); }
    if (s.type === 'line' || s.type === 'scatter') {
      bar.append(picker('Across', axis, s.x, j => set({ x: +j })));
      if (s.type === 'line' && s.split < 0 && nums.length > 1) { const opts = nums.filter(([j]) => j !== s.x); if (opts.length <= 8) { const ch = h('span', { class: 'chips' }, h('span', { style: 'color:var(--dim)' }, 'Up')); for (const [j, l] of opts) { const on = s.ys.includes(j); ch.append(h('button', { class: 'btn small', 'aria-pressed': String(on), onclick: () => { const ys = on ? s.ys.filter(y => y !== j) : opts.map(o => o[0]).filter(o => o === j || s.ys.includes(o)); if (ys.length) set({ ys }); } }, l)); } bar.append(ch); } else bar.append(picker('Up', opts, s.ys[0], j => set({ ys: [+j] }))); }
      else bar.append(picker('Up', nums, s.ys[0], j => set({ ys: [+j] })));
      if (groups.length) bar.append(picker('Split by', [[-1, 'Nothing'], ...groups], s.split, j => set({ split: +j, ys: [s.ys[0]] })));
      const log = h('input', { type: 'checkbox', checked: s.log, onchange: () => set({ log: log.checked }) }); bar.append(h('label', {}, log, 'Log scale'));
    }
    if (s.type === 'hist') bar.append(picker('Spread of', nums, s.x, j => set({ x: +j, ys: [+j] })));
    const d = J.chartData(t, s); d.log = s.log && s.type !== 'bar' && s.type !== 'hist';
    const pic = kind => saveSVG(C.draw(d, Math.max(640, plot.clientWidth - 24), Math.max(400, plot.clientHeight - 8), C.PAL.light), stem() + '-chart', kind);
    if (d.repeats && s.type === 'line') bar.append(picker('Repeats', AG.filter(([k]) => k !== 'count'), s.agg, a => set({ agg: a })));
    bar.append(h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: () => pic('png') }, 'Save PNG'), h('button', { class: 'btn small', onclick: () => pic('svg') }, 'Save SVG')); v.append(bar);
    const plot = h('div', { id: 'plot', style: 'overflow-y:auto' }); v.append(plot); if (d.notes.length) v.append(h('div', { class: 'note' }, d.notes.join(' ')));
    const paint = () => { C.tip.hide(); plot.replaceChildren(C.draw(d, Math.max(280, plot.clientWidth - 24), Math.max(260, plot.clientHeight - 12))); }; paint(); live = { redraw: paint, resize: paint };
  }

  /* ---------- diagram ---------- */
  function diagramView(v) {
    if (!J.isBox(S.root) || !J.sizeOf(S.root)) return empty(v, 'Nothing to draw', 'A diagram needs an object or a list with something in it.');
    const net = S.sug.network, d = S.dia = S.dia || { mode: net ? 'network' : 'structure', path: [] }, count = h('span', { class: 'count' }), key = h('span', { class: 'chips' }), box = h('div', { class: 'canvas' });
    const bar = h('div', { class: 'bar' }); if (net) bar.append(seg([['network', 'Network'], ['structure', 'Structure']], d.mode, m => { S.dia = { mode: m, path: [] }; render(); }, 'Kind of diagram'));
    if (d.path.length) bar.append(h('span', {}, 'From ', h('code', { style: 'font:13px var(--mono)' }, J.pathStr(d.path))), h('button', { class: 'btn small', onclick: () => { S.dia = { mode: 'structure', path: [] }; render(); } }, 'Show whole file'));
    let g; const b = (t, f, label) => h('button', { class: 'btn small', onclick: f, 'aria-label': label || t, title: label || t }, t);
    bar.append(count, key, h('span', { class: 'gap' }), b('−', () => g.zoom(1 / 1.25), 'Zoom out'), b('+', () => g.zoom(1.25), 'Zoom in'), b('Fit', () => g.fit()), b('Save PNG', () => saveSVG(g.svg(), stem() + '-diagram', 'png')), b('Save SVG', () => saveSVG(g.svg(), stem() + '-diagram', 'svg'))); v.append(bar, box);
    let items = []; const hooks = { select: (path, value) => inspect(path, value), count: t => { count.textContent = t; }, legend: l => { items = l; } };
    const keyDraw = () => key.replaceChildren(...items.map(i => h('span', { style: 'display:inline-flex;align-items:center;gap:6px;color:var(--dim);margin-left:6px' }, h('i', { style: `width:10px;height:10px;border-radius:50%;background:${i.slot < 0 ? C.palette().other : C.palette().series[i.slot]}` }), i.name)));
    g = d.mode === 'network' ? window.Diagram.network(box, net, hooks) : window.Diagram.structure(box, J.get(S.root, d.path), d.path, hooks); keyDraw(); if (g.note) v.append(h('div', { class: 'note' }, g.note));
    live = { redraw: () => { g.redraw(); keyDraw(); }, resize: null };
  }

  /* ---------- text ---------- */
  function textView(v) {
    const min = S.indent === 'min', pad = min ? 0 : S.indent === 'tab' ? '\t' : +S.indent, text = J.stringify(S.root, pad, S.sortKeys), sort = h('input', { type: 'checkbox', checked: S.sortKeys, onchange: () => { S.sortKeys = sort.checked; render(); } });
    v.append(h('div', { class: 'bar' }, seg([['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tabs'], ['min', 'Compact']], S.indent, i => { S.indent = i; render(); }, 'Layout'), h('label', {}, sort, 'Sort names A to Z'), h('span', { class: 'count' }, bytes(new Blob([text]).size)), h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: () => copy(text, 'JSON') }, 'Copy JSON'), h('button', { class: 'btn small', onclick: () => save(stem() + (min ? '.min.json' : '.formatted.json'), text, 'application/json') }, 'Save JSON')));
    const scroll = h('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': 'Formatted JSON' }), inner = h('div', { class: 'text' }); scroll.append(inner); v.append(scroll);
    const TOK = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d[\d.eE+-]*)|(true|false)|(null)|[^"\dtfn-]+|./g;
    const colour = (e, line) => { if (line.length > 4000) { e.append(line.slice(0, 4000) + '…'); return; } for (const m of line.matchAll(TOK)) { const c = m[1] ? (m[2] !== undefined ? 't-key' : 't-string') : m[3] ? 't-number' : m[4] ? 't-boolean' : m[5] ? 't-null' : 't-box'; e.append(h('span', { class: c }, m[1] || m[0])); if (m[2]) e.append(h('span', { class: 't-box' }, m[2])); } };
    if (min) { inner.append(h('pre', {}, text.length > 200000 ? text.slice(0, 200000) + '…' : text)); if (text.length > 200000) v.append(h('div', { class: 'note' }, 'Only the start is shown. Copy and Save give all of it.')); return; }
    const lines = text.split('\n'); let longest = 0; for (const l of lines) longest = Math.max(longest, Math.min(4000, l.length + (pad === '\t' ? 7 * (l.length - l.trimStart().length) : 0))); inner.style.minWidth = `calc(${longest}ch + 90px)`;
    const draw = windowed(scroll, inner, 20, 8, i => { const e = h('span'); colour(e, lines[i]); return h('div', { class: 'ln' }, h('span', { class: 'no' }, String(i + 1)), e); }); draw.count(lines.length); live = { resize: () => draw(true) };
  }

  /* ---------- wiring ---------- */
  $('home').onclick = goHome; $('browse').onclick = $('open-file').onclick = () => $('file').click(); $('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
  $('toggle-src').onclick = () => showSource($('source').hidden);
  document.querySelectorAll('[data-theme-set]').forEach(b => b.onclick = () => window.setTheme(b.dataset.themeSet)); addEventListener('themechange', () => { if (live && live.redraw) live.redraw(); });
  const paste = $('paste'), openPaste = () => { if (paste.value.trim()) openText(paste.value, 'Pasted JSON'); };
  paste.addEventListener('input', () => { $('view-paste').disabled = !paste.value.trim(); }); paste.addEventListener('paste', () => setTimeout(openPaste, 0)); paste.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) openPaste(); }); $('view-paste').onclick = openPaste;
  document.addEventListener('paste', e => { if (/^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement.tagName)) return; const f = e.clipboardData.files[0], t = e.clipboardData.getData('text'); if (f) openFile(f); else if (t.trim()) openText(t, 'Pasted JSON'); });
  let depth = 0; const hasFile = e => { const t = [...(e.dataTransfer?.types || [])]; return t.includes('Files') || (t.includes('text/plain') && e.target.tagName !== 'TEXTAREA'); };   // moving text inside a text box stays an ordinary drag
  addEventListener('dragenter', e => { if (hasFile(e)) { e.preventDefault(); depth++; $('overlay').hidden = false; } }); addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); }); addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) $('overlay').hidden = true; });
  addEventListener('drop', e => { depth = 0; $('overlay').hidden = true; if (!hasFile(e)) return; e.preventDefault(); const f = e.dataTransfer.files; if (f.length) openFile(f[0], f.length > 1); else { const t = e.dataTransfer.getData('text/plain'); if (t.trim()) openText(t, 'Dropped text'); } });
  let rs; addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(() => live && live.resize && live.resize(), 80); });
  $('tabs').addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const i = VIEWS.findIndex(x => x[0] === view); go(VIEWS[(i + d + VIEWS.length) % VIEWS.length][0]); } });
  $('samples').append(...window.SAMPLES.map(s => h('button', { class: 'btn small', onclick: () => openText(s.text, s.file) }, s.name)));

  /* ---------- the same five records as text, table, chart and tree ---------- */
  (function morph() {
    const box = $('morph'), data = [['north', 42], ['east', 27], ['south', 35], ['west', 18], ['centre', 31]], CH = 8.43, T = ['Text', 'Table', 'Chart', 'Tree']; const put = (e, x, y, o = 1) => { e.style.transform = `translate(${x}px, ${y}px)`; e.style.opacity = o; };
    const svg = C.el('svg', { viewBox: '0 0 470 170' }); C.el('path', { d: data.map((_, i) => `M22 85C70 85 70 ${17 + i * 34} 118 ${17 + i * 34}`).join('') }, svg); C.el('circle', { cx: 20, cy: 85, r: 5, style: 'fill:var(--accent)' }, svg); box.append(svg);
    const rows = data.map(([l, n]) => { const r = { l, n, a: h('span', { class: 'pun' }, '{ "site": "'), lab: h('span', { class: 'lab' }, l), b: h('span', { class: 'pun' }, '", "count": '), val: h('span', { class: 'val' }, String(n)), c: h('span', { class: 'pun' }, ' },'), bar: h('span', { class: 'mbar' }), rule: h('span', { class: 'rule' }) }; box.append(r.rule, r.bar, r.a, r.lab, r.b, r.val, r.c); return r; });
    const steps = h('div', { class: 'steps' }, ...T.map(t => h('span', {}, t))); box.append(steps); let k = 0;
    function show() { steps.childNodes.forEach((s, i) => s.classList.toggle('on', i === k)); svg.style.opacity = k === 3 ? 0.6 : 0; rows.forEach((r, i) => { const y = i * 34 + 6, A = 11 * CH, B = A + r.l.length * CH, D = B + 12 * CH; put(r.a, 0, y, k ? 0 : 1); put(r.b, B, y, k ? 0 : 1); put(r.c, D + 2 * CH, y, k ? 0 : 1); put(r.lab, [A, 12, 0, 128][k], y); put(r.val, [D, 250, 70 + r.n * 7 + 10, 230][k], y); put(r.rule, 0, y + 27, k === 1 ? 1 : 0); put(r.bar, 70, y + 4, k === 2 ? 1 : 0); r.bar.style.width = k === 2 ? r.n * 7 + 'px' : '0'; }); }
    show(); if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => { if (!document.hidden && !$('landing').hidden) { k = (k + 1) % 4; show(); } }, 3000);
  })();
})();
