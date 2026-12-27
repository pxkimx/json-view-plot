(function () {
  'use strict';
  const J = window.JV, C = window.Charts, $ = id => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) { const v = props[k]; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e && k !== 'role' && !k.startsWith('aria')) e[k] = v; else e.setAttribute(k, v); } e.append(...kids.filter(x => x !== null && x !== undefined && x !== false)); return e; };
  const EDIT_LIMIT = 2e6;
  const VIEWS = [['tree', 'Tree'], ['table', 'Table'], ['chart', 'Chart'], ['diagram', 'Diagram'], ['text', 'Text'], ['compare', 'Compare']];
  let S = null;                 // the open document
  let autoSource = false;       // the source pane opened itself because of a mistake
  const MAX_PANES = 6;
  let paneId = 0, panes = [], active = null, layout = null;   // layout: a pane, or { dir, kids, sizes } holding panes and further splits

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
  function read(text, name, was) {
    const r = J.read(text, name, was), g = J.suggest(r.value);
    return { root: r.value, format: r.format, delimited: !!r.delimited, notes: r.notes, stats: J.stats(r.value), sug: g, tables: g.tables.map(t => ({ path: t.path, all: !!t.all })) };
  }
  function openText(text, name, { keep = false } = {}) {
    let doc = null, error = null; const old = S;
    try { doc = read(text, name, keep && old && old.delimited && !/^\s*[[{]/.test(text)); } catch (e) { if (!(e instanceof J.JsonError)) throw e; error = e; }
    if (doc && doc.delimited && name === 'Pasted JSON') name = 'Pasted table';
    S = { text, name, error, ...(doc || { root: null, notes: [], stats: { values: 0 }, sug: { view: 'tree', why: '' }, tables: [], delimited: !!(keep && old && old.delimited) }), size: new Blob([text]).size, sel: null, other: keep && old ? old.other : null, cmp: keep && old ? old.cmp : { by: '', within: '' }, unseen: !doc && (!keep || !old || old.unseen) };
    if (!panes.length) { layout = active = addPane('tree'); arrange(); }
    if (doc) { for (const P of panes) fresh(P, keep); if (!keep || old.unseen) { const twin = panes.find((P, i) => i && P.view === S.sug.view); if (twin) twin.view = panes[0].view; panes[0].view = S.sug.view; activate(panes[0]); } }
    $('landing').hidden = true; $('work').hidden = false; $('tabs').hidden = false; $('toggle-src').hidden = false; $('open-file').hidden = false; document.body.classList.add('open'); document.title = `${name} · JSON View & Plot`;
    if (!keep) { const big = text.length > EDIT_LIMIT; $('code').value = big ? '' : text; $('code').disabled = big; $('code').placeholder = big ? 'This file is too large to edit here. All the views still work.' : ''; $('code').scrollTop = 0; if (error) { autoSource = autoSource || $('source').hidden; showSource(true); } else if (autoSource) { autoSource = false; showSource(false); } }
    gutter(); render();
  }
  // What one pane remembers. After an edit it keeps its chart, sorting and filter if the table still has the same columns.
  function fresh(P, keep) {
    const was = keep && P.cache ? { where: P.cache.e.where, ti: P.ti, chart: P.chart, sort: P.sort, filter: P.filter, lookup: P.lookup, sig: P.cache.t.cols.map(c => c.label).join('\n') } : null;
    Object.assign(P, { expanded: new Set(), find: '', ti: 0, sort: null, filter: '', chart: null, dia: null, goto: null, cache: null, lookup: '', fitAt: 0, dkind: 'all', dfind: '' }); expandStart(P);
    if (was && S.tables[was.ti]) { P.ti = was.ti; if (currentTable(P).cols.map(c => c.label).join('\n') === was.sig) { S.tables[was.ti].where = was.where; Object.assign(P, { chart: was.chart, sort: was.sort, filter: was.filter, lookup: was.lookup }); } else { P.ti = 0; P.cache = null; } }
  }
  function expandStart(P) { let n = 0, level = [S.root]; while (level.length) { const next = []; for (const v of level) { if (!J.isBox(v)) continue; n += J.sizeOf(v); if (n > 120 && v !== S.root) return; P.expanded.add(v); for (const x of v.values()) if (J.isBox(x)) next.push(x); } level = next; } }
  async function readFile(f) {
    if (!f) return null;
    if (f.size > 400e6) { toast(`${f.name} is ${bytes(f.size)}. The viewer opens files up to 400 MB.`); return null; }
    if (f.size > 5e6) { toast(`Reading ${f.name}…`); await new Promise(r => setTimeout(r, 60)); }
    try {
      const b = new Uint8Array(await f.arrayBuffer()), enc = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8';
      return { text: new TextDecoder(enc).decode(b), name: f.name };
    } catch (e) { console.error(e); toast(`${f.name} could not be opened: ${e.message}`); return null; }
  }
  // One file opens. Two are compared. With `second`, the file joins the one already open.
  async function openFiles(files, second) {
    files = [...files]; const a = await readFile(files[0]); if (!a) return;
    if (second && S && !S.error) return compareWith(a.text, a.name);
    openText(a.text, a.name); if (files.length < 2) return;
    if (S.error) return toast(`Correct ${a.name} first, then compare it.`);
    const b = await readFile(files[1]); if (b) { compareWith(b.text, b.name); if (files.length > 2) toast('The first two files are compared.'); }
  }
  function goHome() { S = null; for (const P of panes) { P.live = null; P.body.replaceChildren(); } $('landing').hidden = false; $('work').hidden = true; $('tabs').hidden = true; $('toggle-src').hidden = true; $('open-file').hidden = true; $('paste').value = ''; $('view-paste').disabled = true; document.body.classList.remove('open'); document.title = 'JSON View & Plot'; showSource(false); C.tip.hide(); }

  /* ---------- source pane ---------- */
  function showSource(on) { $('source').hidden = !on; $('src-size').hidden = !on; $('toggle-src').setAttribute('aria-pressed', String(on)); if (S) gutter(); }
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
  const usable = id => id === 'table' || id === 'chart' ? S.tables.length > 0 : id === 'diagram' ? J.isBox(S.root) : true;
  function drawTabs(focus) {
    $('tabs').replaceChildren(...VIEWS.map(([id, label]) => h('button', { role: 'tab', id: 'tab-' + id, 'aria-selected': String(!S.error && active.view === id), class: S.error || !usable(id) ? 'off' : '', disabled: !!S.error, onclick: () => go(id, active, true) }, label)));
    const bar = $('tabs'), at = $('tab-' + active.view); if (at.offsetLeft < bar.scrollLeft || at.offsetLeft + at.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = at.offsetLeft - 20;
    if (focus) at.focus({ preventScroll: true });
  }
  function render() {
    C.tip.hide(); drawTabs();
    const sum = $('summary'); sum.replaceChildren(h('strong', {}, S.name));
    if (!S.error) {
      sum.append(h('span', {}, `${S.format}, ${bytes(S.size)}, ${J.plural(S.stats.values, 'value')}, ${J.plural(S.stats.depth, 'level')} deep`), h('span', { class: 'why' }, S.other && !S.other.error ? `Compared with ${S.other.name}.` : S.sug.why), presets());
      if (S.notes.length === 1) sum.append(h('details', { open: true }, h('summary', {}, 'Worth knowing'), h('p', {}, S.notes[0])));
      else if (S.notes.length) sum.append(h('details', {}, h('summary', {}, `Worth knowing (${S.notes.length})`), h('ul', {}, ...S.notes.map(n => h('li', {}, n)))));
    } else sum.append(h('span', {}, bytes(S.size)));
    $('inspector').hidden = true; $('fault').hidden = !S.error; $('layout').hidden = !!S.error; $('fault').replaceChildren();
    if (S.error) { for (const P of panes) P.live = null; return errorView($('fault')); }
    panes.forEach(renderPane);
  }
  function renderPane(P) {
    C.tip.hide(); P.live = null; P.body.replaceChildren(); P.pick.value = P.view; P.el.setAttribute('aria-label', VIEWS.find(x => x[0] === P.view)[1]);
    ({ tree: treeView, table: tableView, chart: chartView, diagram: diagramView, text: textView, compare: compareView })[P.view](P.body, P);
    if (panes.every(Q => Q.view === 'chart' || Q.view === 'text')) $('inspector').hidden = true;
  }
  function go(id, P = active, focus = false) { P.view = id; activate(P); renderPane(P); drawTabs(focus); }
  // Shows a view in the pane that already has it, or else in this one.
  const paneFor = (id, P) => panes.find(Q => Q.view === id) || P;

  /* ---------- panes ---------- */
  const ICON = { right: 'M2.5 3.5h11v9h-11zM8 3.5v9', below: 'M2.5 3.5h11v9h-11zM2.5 8h11', close: 'M4 4l8 8M12 4l-8 8', one: 'M2.5 3.5h11v9h-11z', three: 'M2.5 3.5h11v9h-11zM8 3.5v9M8 8h5.5', four: 'M2.5 3.5h11v9h-11zM8 3.5v9M2.5 8h11' };
  const iconBtn = (icon, label, on, extra = {}) => { const b = h('button', { class: 'icon', title: label, 'aria-label': label, onclick: on, ...extra }); C.el('path', { d: ICON[icon] }, C.el('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, b)); return b; };
  const isPane = n => !n.kids;

  // Redraws the panes whose size has changed. Browsers report sizes late, or not at all while a page is hidden, so our own changes call this too.
  function resized() { for (const P of panes) { const now = P.body.clientWidth + 'x' + P.body.clientHeight; if (now === P.size || !P.body.clientWidth) continue; P.size = now; if (P.live && P.live.resize) P.live.resize(); } }
  function addPane(view) {
    const P = { id: ++paneId, view, live: null, options: null, indent: '2', sortKeys: false };
    P.pick = h('select', { 'aria-label': 'View in this pane', onchange: () => go(P.pick.value, P) }, ...VIEWS.map(([v, t]) => h('option', { value: v }, t)));
    const head = h('div', { class: 'pane-head', title: 'Drag onto another pane to swap the two' }, P.pick, h('span', { class: 'gap' }), iconBtn('right', 'Split to the right', () => split(P, 'row')), iconBtn('below', 'Split below', () => split(P, 'col')), iconBtn('close', 'Close this pane', () => closePane(P)));
    P.body = h('div', { class: 'pane-body' }); P.el = h('section', { class: 'pane' }, head, P.body);
    P.el.addEventListener('pointerdown', () => activate(P), true); P.el.addEventListener('focusin', () => activate(P)); swapByDrag(P, head);
    new ResizeObserver(resized).observe(P.body);
    panes.push(P); return P;
  }
  function activate(P) { if (active === P && P.el.classList.contains('active')) return; active = P; for (const Q of panes) Q.el.classList.toggle('active', Q === P); if (S && !S.error) for (const b of $('tabs').children) b.setAttribute('aria-selected', String(b.id === 'tab-' + P.view)); }

  // Puts the panes on the page as the layout says. Taking an element out loses its scroll position, so that is put back.
  function arrange() {
    const at = [...$('layout').querySelectorAll('.scroll')].map(e => [e, e.scrollTop, e.scrollLeft]);
    const build = n => { if (isPane(n)) return n.el; const box = h('div', { class: 'split in-' + n.dir }), kids = n.kids.map(build); kids.forEach((k, i) => { if (i) box.append(divider(n, i, kids)); k.style.flex = `${n.sizes[i]} 1 0px`; box.append(k); }); return box; };
    const top = build(layout); top.style.flex = '1 1 0px'; $('layout').replaceChildren(top); $('layout').classList.toggle('many', panes.length > 1);
    for (const [e, y, x] of at) { e.scrollTop = y; e.scrollLeft = x; } resized(); if (S && !S.error) { const p = $('summary').querySelector('.presets'); if (p) p.replaceWith(presets()); }
  }
  function divider(node, i, kids) {
    const row = node.dir === 'row', e = h('div', { class: 'divider', role: 'separator', tabindex: 0, 'aria-orientation': row ? 'vertical' : 'horizontal', 'aria-label': 'Resize the panes', title: 'Drag to resize. Double-click for equal sizes.' });
    const px = k => row ? kids[k].offsetWidth : kids[k].offsetHeight, both = () => node.sizes[i - 1] + node.sizes[i];
    const set = part => { const sum = both(), room = px(i - 1) + px(i) || 1, min = Math.min(0.45, (row ? 170 : 130) / room), p = Math.max(min, Math.min(1 - min, part)); node.sizes[i - 1] = sum * p; node.sizes[i] = sum * (1 - p); kids[i - 1].style.flex = `${node.sizes[i - 1]} 1 0px`; kids[i].style.flex = `${node.sizes[i]} 1 0px`; say(); resized(); };
    const say = () => e.setAttribute('aria-valuenow', String(Math.round(node.sizes[i - 1] / both() * 100))); say();
    e.addEventListener('pointerdown', ev => { if (ev.button) return; ev.preventDefault(); e.setPointerCapture(ev.pointerId); e.classList.add('on'); const b = kids[i - 1].getBoundingClientRect(), start = row ? b.left : b.top, room = px(i - 1) + px(i), off = (row ? ev.clientX : ev.clientY) - (row ? b.right : b.bottom);
      const move = m => set(((row ? m.clientX : m.clientY) - off - start) / room), up = () => { e.classList.remove('on'); e.removeEventListener('pointermove', move); }; e.addEventListener('pointermove', move); e.addEventListener('pointerup', up, { once: true }); e.addEventListener('pointercancel', up, { once: true }); });
    e.addEventListener('dblclick', () => set(0.5));
    e.addEventListener('keydown', ev => { const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[ev.key]; if (!d) return; ev.preventDefault(); set(node.sizes[i - 1] / both() + d * 0.03); }); return e;
  }
  const holder = (P, n = layout) => isPane(n) ? null : n.kids.includes(P) ? n : n.kids.map(k => holder(P, k)).find(Boolean) || null;
  // A new pane starts with a view that is not on screen yet and that suits this file.
  function nextView(P) { const shown = panes.map(Q => Q.view); return [S.other ? 'compare' : S.sug.view, S.sug.view, 'chart', 'table', 'tree', 'text', 'diagram'].find(v => !shown.includes(v) && usable(v)) || P.view; }
  function split(P, dir) {
    if (panes.length >= MAX_PANES) return toast(`There is room for ${MAX_PANES} panes.`);
    const N = addPane(nextView(P)), up = holder(P); fresh(N); N.ti = P.ti;
    if (up && up.dir === dir) { const i = up.kids.indexOf(P); up.sizes[i] /= 2; up.sizes.splice(i + 1, 0, up.sizes[i]); up.kids.splice(i + 1, 0, N); }
    else { const n = { dir, kids: [P, N], sizes: [1, 1] }; if (up) up.kids[up.kids.indexOf(P)] = n; else layout = n; }
    arrange(); renderPane(N); activate(N); drawTabs();
  }
  function closePane(P) {
    const up = holder(P); if (!up) return; const i = up.kids.indexOf(P); up.kids.splice(i, 1); up.sizes.splice(i, 1); panes.splice(panes.indexOf(P), 1);
    if (up.kids.length === 1) { const only = up.kids[0], over = holder(up); if (over) { const k = over.kids.indexOf(up); if (!isPane(only) && only.dir === over.dir) { const sum = only.sizes.reduce((a, b) => a + b, 0); over.kids.splice(k, 1, ...only.kids); over.sizes.splice(k, 1, ...only.sizes.map(z => z / sum * over.sizes[k])); } else over.kids[k] = only; } else layout = only; }
    C.tip.hide(); arrange(); if (active === P) activate(panes[0]); drawTabs();
  }
  function preset(k) {
    const want = { one: 1, right: 2, below: 2, three: 3, four: 4 }[k], before = new Set(panes), keep = [active, ...panes.filter(P => P !== active)].slice(0, want);
    panes = keep.slice(); while (panes.length < want) { const N = addPane(nextView(active)); fresh(N); N.ti = active.ti; }
    const [a, b, c, d] = panes, two = (dir, ...kids) => ({ dir, kids, sizes: kids.map(() => 1) });
    layout = k === 'one' ? a : k === 'right' ? two('row', a, b) : k === 'below' ? two('col', a, b) : k === 'three' ? two('row', a, two('col', b, c)) : two('row', two('col', a, c), two('col', b, d));
    arrange(); panes.filter(P => !before.has(P)).forEach(renderPane); activate(a); drawTabs();
  }
  function presets() {
    const now = isPane(layout) ? 'one' : panes.length === 2 ? (layout.dir === 'row' ? 'right' : 'below') : panes.length === 3 && layout.kids.length === 2 && layout.dir === 'row' && isPane(layout.kids[0]) ? 'three' : panes.length === 4 && layout.kids.length === 2 && layout.dir === 'row' && layout.kids.every(k => !isPane(k)) ? 'four' : '';
    return h('span', { class: 'presets', role: 'group', 'aria-label': 'Panes' }, 'Panes', ...[['one', 'One pane'], ['right', 'Two side by side'], ['below', 'Two stacked'], ['three', 'Three panes'], ['four', 'Four panes']].map(([k, t]) => iconBtn(k, t, () => preset(k), { 'aria-pressed': String(k === now) })));
  }
  function swapByDrag(P, head) {
    head.addEventListener('pointerdown', e => {
      if (e.button || e.target.closest('button, select')) return; e.preventDefault(); head.setPointerCapture(e.pointerId); let to = null, moved = false;
      const mark = Q => { for (const X of panes) X.el.classList.toggle('target', X === Q); to = Q; };
      const move = m => { if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 6) return; moved = true; P.el.classList.add('moving'); mark(panes.find(Q => { const b = Q.el.getBoundingClientRect(); return Q !== P && m.clientX >= b.left && m.clientX <= b.right && m.clientY >= b.top && m.clientY <= b.bottom; }) || null); };
      const end = ok => { head.removeEventListener('pointermove', move); P.el.classList.remove('moving'); const Q = to; mark(null); if (ok && Q) { const a = holder(P), b = holder(Q), i = a.kids.indexOf(P), j = b.kids.indexOf(Q); a.kids[i] = Q; b.kids[j] = P; arrange(); } };
      const up = () => { head.removeEventListener('pointercancel', stop); end(true); }, stop = () => { head.removeEventListener('pointerup', up); end(false); };
      head.addEventListener('pointermove', move); head.addEventListener('pointerup', up, { once: true }); head.addEventListener('pointercancel', stop, { once: true });
    });
  }
  function errorView(v) {
    const e = S.error, pre = h('pre', {}, `${e.excerpt}\n`, h('b', {}, ' '.repeat(e.caret) + '^'));
    v.append(h('div', { class: 'scroll', style: 'display:flex' }, h('div', { class: 'error' }, h('h2', {}, `Line ${e.line}, character ${e.col}`), h('p', {}, e.message), S.text.trim() ? pre : null, S.text.trim() && !$('code').disabled ? h('button', { class: 'btn primary', onclick: () => jumpTo(e.pos) }, 'Go to the mistake') : null)));
  }
  const empty = (v, title, text, ...btn) => v.append(h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), ...btn));

  /* ---------- the strip under a selected value ---------- */
  function inspect(path, value, P, pair) {
    S.sel = { path, value }; const box = $('inspector'), was = box.hidden; box.hidden = false; box.replaceChildren();
    const size = J.isBox(value) ? (J.isArr(value) ? J.plural(value.length, 'item') : J.plural(value.size, 'field')) : typeof value === 'string' ? `text, ${J.plural([...value].length, 'character')}` : { number: 'number', bigint: 'number', boolean: 'true or false', object: 'null' }[typeof value];
    const full = J.isBox(value) ? null : typeof value === 'string' ? value : J.brief(value, 1e6), line = h('div', { class: 'line' });
    if (path) line.append(h('code', {}, J.pathStr(path))); else if (pair) line.append(h('code', {}, J.placeText(pair.where)));
    line.append(h('span', { class: 't-box' }, size), h('span', { class: 'gap' }));
    const btn = (t, f) => line.append(h('button', { class: 'btn small', onclick: f }, t));
    if (typeof value === 'string' && /^https?:\/\/\S+$/i.test(value)) line.append(h('a', { class: 'btn small', href: value, target: '_blank', rel: 'noopener noreferrer', style: 'text-decoration:none;color:inherit' }, 'Open link'));
    if (path && P.view !== 'tree') btn('Show in tree', () => { const Q = paneFor('tree', P); reveal(path, Q); go('tree', Q); });
    if (J.isBox(value) && J.tableKind(value) && path) btn('Open as table', () => openTable(path, 'table', paneFor('table', P)));
    if (J.isBox(value) && J.sizeOf(value) && path && P.view !== 'diagram') btn('Open as diagram', () => { const Q = paneFor('diagram', P); Q.dia = { mode: 'structure', path }; go('diagram', Q); });
    if (path) btn('Copy path', () => copy(J.pathStr(path), 'Path'));
    btn('Copy value', () => copy(J.isBox(value) ? J.stringify(value, 2) : full, 'Value'));
    box.append(line);
    if (pair) { const say = x => { const s = J.isBox(x) ? J.stringify(x, 2) : typeof x === 'string' ? x || '(empty text)' : J.brief(x, 1e6); return s.length > 20000 ? s.slice(0, 20000) + '…' : s; }; const both = h('div', { class: 'both' }); for (const [name, k, not] of [[S.name, 'x', 'second'], [S.other.name, 'y', 'first']]) both.append(h('div', {}, h('span', {}, name), pair.kind === not ? h('em', {}, 'not there') : h('pre', { class: 't-' + J.typeOf(pair[k]) }, say(pair[k])))); box.append(both); }
    else if (full !== null) box.append(h('pre', { class: 't-' + J.typeOf(value) }, full.length > 20000 ? full.slice(0, 20000) + '…' : full === '' ? '(empty text)' : full));
    if (path) for (const Q of panes) if (Q !== P && Q.live && Q.live.follow) Q.live.follow(path);   // the other panes show the same place
  }

  /* ---------- tree ---------- */
  function reveal(path, P) { let v = S.root; P.expanded.add(v); for (const k of path.slice(0, -1)) { v = J.isMap(v) ? v.get(k) : v[k]; P.expanded.add(v); } P.goto = J.pathStr(path); }
  function treeView(v, P) {
    let rows, hits = [], total = 0, at = -1;
    const flat = () => { rows = [{ key: null, v: S.root, d: 0, up: null }]; if (J.isBox(S.root)) (function walk(p) { if (!P.expanded.has(p.v)) return; for (const [k, x] of p.v.entries()) { const r = { key: k, v: x, d: p.d + 1, up: p }; rows.push(r); if (J.isBox(x)) walk(r); } })(rows[0]); };
    const pathOf = r => { const p = []; for (; r.up; r = r.up) p.unshift(r.key); return p; };
    const count = h('span', { class: 'count' }), prev = h('button', { class: 'btn small', onclick: () => step(-1), hidden: true }, 'Previous'), next = h('button', { class: 'btn small', onclick: () => step(1), hidden: true }, 'Next');
    const box = searchBox('Find a name or value', P.find, q => { P.find = q.trim(); find(); }); box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } });
    const scroll = h('div', { class: 'scroll', tabindex: 0, role: 'tree', 'aria-label': 'JSON tree' }), inner = h('div', { class: 'tree' }); scroll.append(inner);
    v.append(h('div', { class: 'bar' }, box, count, prev, next, h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: expandAll }, 'Expand all'), h('button', { class: 'btn small', onclick: () => { P.expanded = new Set([S.root]); refresh(); scroll.scrollTop = 0; } }, 'Collapse all')), scroll);
    let sel = -1; const draw = windowed(scroll, inner, 26, 6, make);
    function make(i) {
      const r = rows[i], x = r.v, boxy = J.isBox(x), n = boxy ? J.sizeOf(x) : 0, on = P.expanded.has(x), q = P.find.toLowerCase();
      const e = h('div', { class: 'row' + (i === sel ? ' sel' : ''), role: 'treeitem', 'aria-level': r.d + 1, 'aria-selected': String(i === sel) }); if (n) e.setAttribute('aria-expanded', String(on));
      for (let k = 0; k < r.d; k++) e.append(h('span', { class: 'guide' }));
      const tw = h('button', { class: 'tw' + (on ? ' on' : ''), tabindex: -1, 'aria-label': on ? 'Collapse' : 'Expand' }); if (n) { tw.innerHTML = '<svg viewBox="0 0 10 10"><path d="M2 0l7 5-7 5z"/></svg>'; tw.onclick = ev => { ev.stopPropagation(); sel = i; toggle(i); }; } else tw.style.visibility = 'hidden'; e.append(tw);
      if (r.key !== null) { const k = h('span', { class: typeof r.key === 'number' ? 'idx' : 't-key' }); marked(k, String(r.key), typeof r.key === 'number' ? '' : q); e.append(k, h('span', { class: 'sep' }, ': ')); }
      if (boxy) e.append(h('span', { class: 't-box' }, J.isArr(x) ? `[${n.toLocaleString('en-US')}]` : `{${n.toLocaleString('en-US')}}`, on || !n ? '' : '  ' + J.brief(x, 90)));
      else { const s = h('span', { class: 't-' + J.typeOf(x) }); marked(s, J.brief(x, 400), q); e.append(s); }
      e.onclick = () => { sel = i; choose(); }; e.ondblclick = () => { if (n) toggle(i); }; return e;
    }
    function refresh() { flat(); draw.count(rows.length); }
    function toggle(i) { const x = rows[i].v; P.expanded.has(x) ? P.expanded.delete(x) : P.expanded.add(x); refresh(); choose(); }
    function choose(quiet) { draw(true); const r = rows[sel]; if (r && !quiet) inspect(pathOf(r), r.v, P); }
    function show(i) { const y = 6 + i * 26, sc = scroll; if (y < sc.scrollTop + 30 || y > sc.scrollTop + sc.clientHeight - 60) sc.scrollTop = Math.max(0, y - sc.clientHeight / 2); draw(true); }
    function keys(e) {
      const r = rows[sel]; let k = sel;
      if (e.key === 'ArrowDown') k = Math.min(rows.length - 1, sel + 1); else if (e.key === 'ArrowUp') k = Math.max(0, sel - 1); else if (e.key === 'Home') k = 0; else if (e.key === 'End') k = rows.length - 1;
      else if (e.key === 'ArrowRight' && r) { if (J.isBox(r.v) && J.sizeOf(r.v)) { if (!P.expanded.has(r.v)) { e.preventDefault(); toggle(sel); scroll.focus(); return; } k = sel + 1; } }
      else if (e.key === 'ArrowLeft' && r) { if (P.expanded.has(r.v) && J.isBox(r.v)) { e.preventDefault(); toggle(sel); scroll.focus(); return; } if (r.up) k = rows.indexOf(r.up); } else return;
      e.preventDefault(); sel = k; choose(); show(k);
    }
    function expandAll() { if (S.stats.values > 300000) toast('This file is very large, so only the first levels were opened.'); let n = 0, level = [S.root]; while (level.length && n < 300000) { const nx = []; for (const x of level) if (J.isBox(x)) { P.expanded.add(x); n += J.sizeOf(x); for (const y of x.values()) if (J.isBox(y)) nx.push(y); if (n > 300000) break; } level = nx; } refresh(); }
    function find() {
      at = -1; const q = P.find; prev.hidden = next.hidden = !q; if (!q) { hits = []; count.textContent = ''; draw(true); return; }
      const r = J.search(S.root, q); hits = r.hits; total = r.total; count.textContent = total ? J.plural(total, 'match', 'matches') : 'No matches'; prev.hidden = next.hidden = !total; if (total) step(1); else draw(true);
    }
    function step(d) { if (!hits.length) return; at = (at + d + hits.length) % hits.length; count.textContent = `${(at + 1).toLocaleString('en-US')} of ${total.toLocaleString('en-US')}${total > hits.length ? ` (first ${hits.length.toLocaleString('en-US')} can be stepped through)` : ''}`; seek(hits[at]); }
    function seek(path, quiet) { if (!J.isBox(S.root)) return; reveal(path, P); P.goto = null; flat(); const want = path; let i = 0; for (let k = 0; k < want.length; k++) { i++; while (rows[i] && !(rows[i].d === k + 1 && rows[i].key === want[k])) i++; } refresh(); sel = i; show(i); choose(quiet); }
    scroll.addEventListener('keydown', keys); refresh();
    if (P.goto) { const p = S.sel && S.sel.path; P.goto = null; if (p) requestAnimationFrame(() => p.length ? seek(p) : (sel = 0, choose())); } else if (P.find) find();
    P.live = { redraw: () => draw(true), resize: () => draw(true), follow: path => { if (path.length) seek(path, true); } };
  }

  /* ---------- table ---------- */
  const nameOf = t => (t.path.length ? J.pathStr(t.path).slice(1).replace(/^\./, '') : t.all ? 'Data sets' : 'Whole file') + (t.all ? ', together' : '');
  function openTable(path, where, P) { const key = J.pathStr(path); let i = S.tables.findIndex(t => !t.all && J.pathStr(t.path) === key); if (i < 0) { S.tables.push({ path, all: false }); i = S.tables.length - 1; } pickTable(i, P); go(where, P); }
  function pickTable(i, P) { P.ti = +i; P.sort = null; P.filter = ''; P.chart = null; P.lookup = ''; P.fitAt = 0; }
  function currentTable(P) { const e = S.tables[P.ti]; if (!P.cache || P.cache.e !== e) P.cache = { e, t: J.tableAt(S.root, e.path, e.all) }; return P.cache.t; }
  const tableChooser = P => S.tables.length > 1 ? picker('Data', S.tables.map((t, i) => [i, nameOf(t)]), P.ti, i => { pickTable(i, P); renderPane(P); }) : null;
  // Ranges of numbers or dates belong to the data, so every pane that shows this table or a chart of it uses the same ones.
  const whereOf = P => S.tables[P.ti].where || (S.tables[P.ti].where = []);
  const sameData = P => panes.filter(Q => Q !== P && Q.ti === P.ti && (Q.view === 'table' || Q.view === 'chart'));
  function filterPicker(P, t) {
    const where = whereOf(P), left = t.cols.map((c, j) => [j, c.label]).filter(([j]) => J.filterable(t.cols[j]) && !where.some(f => f.j === j)); if (!left.length) return null;
    return picker('Filter', [['', where.length ? 'Add another…' : 'By number or date…'], ...left], '', j => { where.push({ j: +j, from: '', to: '' }); renderPane(P); sameData(P).forEach(renderPane); const f = P.body.querySelectorAll('.filters .cond'); if (f.length) f[f.length - 1].querySelector('input').focus(); });
  }
  function filterStrip(P, t, changed) {
    const where = whereOf(P); if (!where.length) return null;
    const entry = S.tables[P.ti], ext = entry.ext = entry.ext || {}, state = h('span', { class: 'count', role: 'status' }), checks = []; let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!strip.isConnected) return; changed(); sameData(P).forEach(renderPane); }, t.rows.length > 5e4 ? 350 : 140); };
    const drop = list => { for (const f of list) where.splice(where.indexOf(f), 1); renderPane(P); sameData(P).forEach(renderPane); };
    const conds = where.map(f => {
      const c = t.cols[f.j], date = c.type === 'date', x = ext[f.j] = ext[f.j] || J.extent(t, f.j), clock = date && x.timed && x.hi - x.lo < 3 * 864e5, iso = v => new Date(v).toISOString().slice(0, clock ? 16 : 10).replace('T', ' ');
      const lo = date ? iso(x.lo) : String(+x.lo.toPrecision(6)), hi = date ? iso(x.hi) : String(+x.hi.toPrecision(6));
      const field = (k, hint) => { const i = h('input', { type: date ? (clock ? 'datetime-local' : 'date') : 'text', value: f[k] || '', 'aria-label': `${c.label} ${k}`, oninput: () => { f[k] = i.value; later(); } }); if (date) { if (clock) i.step = 1; } else { i.inputMode = 'decimal'; i.placeholder = hint; } return i; };
      const from = field('from', lo), to = field('to', hi); checks.push(() => { const b = J.bounds(c, f); for (const [i, bad] of [[from, b.badFrom || b.turned], [to, b.badTo || b.turned]]) { i.classList.toggle('bad', bad); i.setAttribute('aria-invalid', String(bad)); } return b.badFrom || b.badTo ? `${c.label}: that is not a number.` : b.turned ? `${c.label}: the first value is larger than the second.` : ''; });
      return h('span', { class: 'cond' + (date ? ' date' : ''), title: `${c.label} runs from ${lo} to ${hi}${date && x.zoned ? ', in UTC' : ''}` }, h('b', {}, c.label), from, 'to', to, date && x.zoned ? h('span', {}, 'UTC') : null, h('button', { class: 'x', 'aria-label': `Remove the filter on ${c.label}`, title: 'Remove this filter', onclick: () => drop([f]) }, '×'));
    });
    const strip = h('div', { class: 'bar filters' }, ...conds, state, where.length > 1 ? h('button', { class: 'btn small', onclick: () => drop([...where]) }, 'Clear filters') : null);
    strip.tell = (r, rows) => { const wrong = checks.map(f => f()).filter(Boolean); state.textContent = wrong[0] || (r.keep ? `${rows === undefined ? '' : `${rows.toLocaleString('en-US')} of ${J.plural(t.rows.length, 'row')}`}${r.blank ? `${rows === undefined ? '' : ', '}${J.plural(r.blank, 'row')} with no value left out` : ''}` : rows === undefined ? '' : `All ${J.plural(t.rows.length, 'row')}`); };
    return strip;
  }
  function tableView(v, P) {
    if (!S.tables.length) return empty(v, 'Nothing here lines up as a table', 'A table needs a list of similar records. The tree shows everything in this file.', h('button', { class: 'btn primary', onclick: () => go('tree', P) }, 'Open the tree'));
    const t = currentTable(P), cols = t.cols, count = h('span', { class: 'count' }); let order;
    const box = searchBox('Filter rows', P.filter, q => { P.filter = q; arrange(); });
    const strip = filterStrip(P, t, () => arrange());
    v.append(h('div', { class: 'bar' }, tableChooser(P), box, filterPicker(P, t), count, h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: () => copy(J.toCSV(t, order).replace(/\r\n/g, '\n'), 'Table') }, 'Copy as CSV'), h('button', { class: 'btn small', onclick: () => save(stem() + '.csv', '\ufeff' + J.toCSV(t, order), 'text/csv') }, 'Save CSV')));
    if (strip) v.append(strip); const holder = h('div', { style: 'display:contents' }); v.append(holder);
    const notes = [t.note, t.dropped ? `${J.plural(t.dropped, 'more column is', 'more columns are')} only in the Tree view.` : ''].filter(Boolean); if (notes.length) v.append(h('div', { class: 'note' }, notes.join(' ')));
    const show = x => x === undefined ? '' : J.isBox(x) ? (J.isArr(x) && x.length <= 4 && x.every(y => !J.isBox(y)) ? x.map(y => J.brief(y, 30).replace(/^"|"$/g, '')).join(', ') : J.isArr(x) ? `[${J.plural(x.length, 'item')}]` : `{${J.plural(x.size, 'field')}}`) : typeof x === 'string' ? x : J.brief(x, 60);
    const wide = cols.map((c, j) => { let w = Math.max(C.width(c.label, 13.5, 600) + 34, 64); for (let i = 0; i < Math.min(80, t.rows.length); i++) w = Math.max(w, C.width(show(t.rows[i][j]).slice(0, 60), 13.5) + 26); return Math.min(340, Math.ceil(w)); }), gn = 24 + String(t.rows.length).length * 8, totalW = wide.reduce((a, b) => a + b, gn);
    let selKey = '', selRow = -1;
    function arrange() {
      const q = P.filter.trim().toLowerCase(), f = J.filterRows(t, whereOf(P)); order = f.keep || [...t.rows.keys()]; if (strip) strip.tell(f);
      if (q) order = order.filter(i => t.rows[i].some(x => x !== undefined && (J.isBox(x) ? J.stringify(x, 0) : String(x)).toLowerCase().includes(q)));
      if (P.sort) { const { j, d } = P.sort, c = cols[j], none = x => x === undefined || x === null; order.sort((a, b) => { const x = t.rows[a][j], y = t.rows[b][j]; if (none(x) || none(y)) return none(x) - none(y) || a - b; return d * J.compare(x, y, c) || a - b; }); }
      count.textContent = q || f.keep ? `${order.length.toLocaleString('en-US')} of ${J.plural(t.rows.length, 'row')}` : `${J.plural(t.rows.length, 'row')}, ${J.plural(cols.length, 'column')}`; paint();
    }
    let sc, draw;
    function paint() {
      const x = sc ? sc.scrollLeft : 0; sc = h('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': 'Table' }); const grid = h('div', { class: 'grid', role: 'table', 'aria-rowcount': order.length, style: `min-width:${totalW}px` });
      grid.append(h('div', { class: 'ghead', role: 'row' }, h('div', { class: 'gn gh', style: `width:${gn}px;cursor:default` }), ...cols.map((c, j) => { const on = P.sort && P.sort.j === j; return h('button', { class: 'gh', role: 'columnheader', title: `Sort by ${c.label}`, 'aria-sort': on ? (P.sort.d > 0 ? 'ascending' : 'descending') : 'none', style: `width:${wide[j]}px${c.type === 'number' ? ';text-align:right' : ''}`, onclick: () => { P.sort = !on ? { j, d: 1 } : P.sort.d > 0 ? { j, d: -1 } : null; arrange(); } }, h('b', {}, c.label), h('span', {}, on ? (P.sort.d > 0 ? '↑ ' : '↓ ') : '', c.type === 'nested' ? 'list or object' : c.type)); })));
      sc.append(grid); holder.replaceChildren(sc);
      if (!order.length) grid.append(h('div', { class: 'empty', style: 'position:sticky;left:0' }, h('p', {}, 'No rows match.')));
      const q = P.filter.trim().toLowerCase();
      draw = windowed(sc, grid, 32, 46, i => {
        const r = order[i], e = h('div', { class: 'gr' + (r === selRow ? ' sel' : ''), role: 'row' }, h('div', { class: 'gc gn', style: `width:${gn}px` }, String(r + 1)));
        cols.forEach((c, j) => { const x = t.rows[r][j], key = r + ':' + j, d = h('div', { class: 'gc' + (c.type === 'number' ? ' n' : '') + (key === selKey ? ' sel' : '') + (x === null ? ' t-null' : typeof x === 'boolean' ? ' t-boolean' : J.isBox(x) ? ' t-box' : ''), role: 'cell', style: `width:${wide[j]}px`, onclick: () => { selKey = key; selRow = r; draw(true); if (x === undefined) { S.sel = null; $('inspector').hidden = true; return; } const at = cols[j].path === null ? t.rowPath(r) : t.cellPath(r, j); inspect(at, J.get(S.root, at), P); } }); marked(d, show(x).slice(0, 300), q); e.append(d); }); return e;
      }); draw.count(order.length); sc.scrollLeft = x;
    }
    // Another pane chose something: mark its row here, if it is in this table.
    const follow = path => {
      const under = q => q.every((k, i) => path[i] === k); let r = -1;
      if (t.kind === 'series') r = t.rows.findIndex((_, i) => under(t.cellPath(i, 1)) || (under(t.rowPath(i)) && t.rowPath(i).length > t.path.length)); else if (under(t.path) && path.length > t.path.length) r = t.rowKeys.indexOf(path[t.path.length + (t.kind === 'columns' ? 1 : 0)]);
      if (r < 0) return; selRow = r; selKey = ''; const i = order.indexOf(r); if (i >= 0 && (46 + i * 32 < sc.scrollTop + 46 || 46 + i * 32 > sc.scrollTop + sc.clientHeight - 32)) sc.scrollTop = Math.max(0, i * 32 - sc.clientHeight / 2); draw(true);
    };
    arrange(); P.live = { resize: () => draw(true), follow };
  }

  /* ---------- chart ---------- */
  function chartView(v, P) {
    const none = (title, text) => empty(v, title, text, h('button', { class: 'btn primary', onclick: () => go(S.tables.length ? 'table' : 'tree', P) }, S.tables.length ? 'Open the table' : 'Open the tree'));
    if (!S.tables.length) return none('Nothing here to chart', 'A chart needs a list of numbers, or records that share the same fields.');
    const whole = currentTable(P), cols = whole.cols; P.chart = P.chart || J.suggestChart(whole);
    if (!P.chart) { if (S.tables.length > 1) v.append(h('div', { class: 'bar' }, tableChooser(P))); return none('No numbers to chart in this part', 'None of its columns hold measurements or groups that repeat.'); }
    const s = P.chart, ix = f => cols.map((c, j) => [j, c.label]).filter(([j]) => f(cols[j])), nums = ix(c => c.type === 'number'), axis = ix(c => ['number', 'date', 'year'].includes(c.type)), cats = ix(c => c.type !== 'empty' && c.type !== 'nested'), groups = ix(c => ['text', 'yes/no', 'mixed'].includes(c.type) && c.distinct > 1 && c.distinct < whole.rows.length), strip = filterStrip(P, whole, () => build());
    const set = p => { P.chart = { ...P.chart, ...p }; renderPane(P); };
    const type = id => {
      const n = { type: id }, first = (list, not) => (list.find(([j]) => cols[j].measure && j !== not) || list.find(([j]) => j !== not) || [-1])[0], ok = (list, j) => list.some(e => e[0] === j), y = s.ys.length && ok(nums, s.ys[0]) ? s.ys[0] : first(nums);
      if (id === 'bar') { n.ys = y >= 0 ? [y] : []; if (y < 0) n.agg = 'count'; n.x = ok(cats, s.x) && s.x !== y ? s.x : (groups[0] || cats.find(([j]) => j !== y) || cats[0])[0]; }
      else if (id === 'hist') { n.x = y; n.ys = [y]; }
      else { n.x = ok(axis, s.x) && s.x !== y ? s.x : ((axis.find(([j]) => cols[j].ordered && j !== y) || [first(axis, y)])[0]); n.ys = [y]; n.agg = s.agg === 'count' ? 'mean' : s.agg; if (n.x < 0) return toast('This needs two columns of numbers or dates.'); }
      set(n);
    };
    build();
    function build() {                                             // the filter strip stays in place, so typing in it is not interrupted
    for (const x of [...v.children]) if (x !== strip) x.remove();
    const sieve = J.filterRows(whole, whereOf(P)), t = J.subset(whole, sieve.keep); if (strip) strip.tell(sieve, t.rows.length);
    const types = [['bar', 'Bars']]; if (axis.length > 1 && nums.length) types.push(['line', 'Line'], ['scatter', 'Dots']); if (nums.length) types.push(['hist', 'Spread']);
    const small = () => P.body.clientWidth < 640 || P.body.clientHeight < 430, narrow = small(), open = P.options ?? !narrow, more = [], AG = Object.entries(J.AGGNAME), xy = s.type === 'line' || s.type === 'scatter';
    if (s.type === 'bar') { more.push(picker('Bars for', cats, s.x, j => set({ x: +j, err: undefined })), picker('showing', AG.filter(([k]) => k === 'count' || nums.length), s.ys.length ? s.agg : 'count', a => set({ agg: a, ys: s.ys.length ? s.ys : [nums[0] ? nums[0][0] : -1].filter(j => j >= 0) }))); if (s.agg !== 'count' && s.ys.length) more.push(picker('of', nums, s.ys[0], j => set({ ys: [+j], err: undefined }))); more.push(picker('Order', [['value', 'Largest first'], ['file', 'As in the file']], s.sort, x => set({ sort: x }))); }
    if (xy) {
      more.push(picker('Across', axis, s.x, j => set({ x: +j, err: undefined })));
      if (s.type === 'line' && s.split < 0 && nums.length > 1) { const opts = nums.filter(([j]) => j !== s.x); if (opts.length <= 8) { const ch = h('span', { class: 'chips' }, h('span', { style: 'color:var(--dim)' }, 'Up')); for (const [j, l] of opts) { const on = s.ys.includes(j); ch.append(h('button', { class: 'btn small', 'aria-pressed': String(on), onclick: () => { const ys = on ? s.ys.filter(y => y !== j) : opts.map(o => o[0]).filter(o => o === j || s.ys.includes(o)); if (ys.length) set({ ys, err: undefined }); } }, l)); } more.push(ch); } else more.push(picker('Up', opts, s.ys[0], j => set({ ys: [+j], err: undefined }))); }
      else more.push(picker('Up', nums, s.ys[0], j => set({ ys: [+j], err: undefined })));
      if (groups.length) more.push(picker('Split by', [[-1, 'Nothing'], ...groups], s.split, j => set({ split: +j, ys: [s.ys[0]] })));
    }
    if (s.type === 'hist') more.push(picker('Spread of', nums, s.x, j => set({ x: +j, ys: [+j] })));
    const d = J.chartData(t, s); d.log = s.log && xy;
    if (d.repeats && s.type === 'line') more.push(picker('Repeats', AG.filter(([k]) => k !== 'count'), s.agg, a => set({ agg: a })));
    if (s.type !== 'hist' && s.ys.length && s.agg !== 'count') {
      const now = s.err === undefined ? J.errorOf(t, s.ys[0]) : s.err, choices = [[-1, 'None'], ...nums.filter(([j]) => !s.ys.includes(j) && j !== s.x)]; if (d.repeats && s.agg === 'mean') choices.push(['sd', 'SD of repeats'], ['sem', 'SEM of repeats']);
      if (choices.length > 1) more.push(picker('Error bars', choices, now, e => set({ err: e === 'sd' || e === 'sem' ? e : +e })));
    }
    if (xy) {
      const kinds = [['none', 'None'], ['line', 'Straight line'], ['zero', 'Line through zero'], ['inv', 'Line weighted by 1/x']]; if (t.spec && t.spec.fit || t.fits && t.fits.size) kinds.splice(1, 0, ['file', 'As in the file']);
      if (cols[s.x].type === 'number') more.push(picker('Fit', kinds, J.fitKind(t, s), k => set({ fit: k, type: k === 'none' ? s.type : 'scatter' })));
      const log = h('input', { type: 'checkbox', checked: s.log, onchange: () => set({ log: log.checked }) }); more.push(h('label', {}, log, 'Log scale'));
    }
    more.push(filterPicker(P, whole));
    const pic = kind => saveSVG(C.draw(d, Math.max(640, plot.clientWidth - 24), Math.max(400, plot.clientHeight - 8), C.PAL.light), stem() + '-chart', kind);
    const bar = h('div', { class: 'bar' }, tableChooser(P), seg(types, s.type, type, 'Kind of chart'), ...(open ? more : []), h('span', { class: 'gap' }), narrow || P.options !== null ? h('button', { class: 'btn small', 'aria-pressed': String(open), onclick: () => { P.options = !open; renderPane(P); } }, 'Options') : null, h('button', { class: 'btn small', onclick: () => pic('png') }, 'Save PNG'), h('button', { class: 'btn small', onclick: () => pic('svg') }, 'Save SVG'));
    const plot = h('div', { id: 'plot' + P.id, class: 'plot' }); v.prepend(bar); if (strip && !strip.isConnected) v.append(strip); v.append(plot);
    if (d.fits && d.fits.length && t.rows.length) v.append(lookup(P, d, J.nameOf(cols[s.x]), J.nameOf(cols[s.ys[0]]), () => paint()));
    if (d.notes.length) v.append(h('div', { class: 'note' }, d.notes.join(' ')));
    const paint = () => { C.tip.hide(); if (!t.rows.length) return plot.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'No rows match the filter.'))); plot.replaceChildren(C.draw(d, Math.max(260, plot.clientWidth - 24), Math.max(190, plot.clientHeight - 12), undefined, row => { const at = t.rowPath(row); inspect(at, J.get(S.root, at), P); })); }; paint(); P.live = { redraw: paint, resize: () => { if (P.options === null && small() !== narrow && !v.contains(document.activeElement)) renderPane(P); else paint(); } };
    }
  }
  // Reads unknowns off the fitted line: type measured y values, get x.
  function lookup(P, d, xName, yName, repaint) {
    const out = h('span', { class: 'chips' }), list = () => (P.lookup.match(/[+-]?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)?(?:\.\d+)?(?:e[+-]?\d+)?/gi) || []).map(x => x.replace(/,/g, '')).filter(x => /\d/.test(x)).map(Number).filter(Number.isFinite);
    P.fitAt = Math.min(P.fitAt, d.fits.length - 1); let found = [];
    const sig = x => String(+x.toPrecision(6)), show = () => {
      const fit = d.fits[P.fitAt]; found = list().slice(0, 200).map(y => J.readX(fit, y)).filter(Boolean); d.marks = found.slice(0, 12);
      out.replaceChildren(...found.map(r => h('span', { class: 'found' + (r.inside ? '' : ' out'), title: r.inside ? '' : 'Outside the range of the points the line rests on' }, `${sig(r.y)} → `, h('b', {}, sig(r.x)), r.inside ? '' : ' (outside the points)')));
      if (found.length) out.append(h('button', { class: 'btn small', onclick: () => copy([[yName, xName, 'within the points'].join('\t'), ...found.map(r => [r.y, r.x, r.inside ? 'yes' : 'no'].join('\t'))].join('\n'), 'Results') }, 'Copy results'));
    };
    const box = h('input', { type: 'search', value: P.lookup, placeholder: 'Type values, with spaces between', oninput: () => { P.lookup = box.value; show(); repaint(); } }); show();
    return h('div', { class: 'bar calc' }, h('label', {}, `Find ${xName} from ${yName}`, box), d.fits.length > 1 ? picker('using', d.fits.map((f, i) => [i, f.name || 'All points']), P.fitAt, i => { P.fitAt = +i; show(); repaint(); }) : null, out, h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: () => copy(d.fits.map(f => (f.name ? f.name + ': ' : '') + f.text).join('\n'), 'Equation') }, d.fits.length > 1 ? 'Copy equations' : 'Copy equation'));
  }

  /* ---------- diagram ---------- */
  function diagramView(v, P) {
    if (!J.isBox(S.root) || !J.sizeOf(S.root)) return empty(v, 'Nothing to draw', 'A diagram needs an object or a list with something in it.');
    const net = S.sug.network, d = P.dia = P.dia || { mode: net ? 'network' : 'structure', path: [] }, count = h('span', { class: 'count' }), key = h('span', { class: 'chips' }), box = h('div', { class: 'canvas' });
    const bar = h('div', { class: 'bar' }); if (net) bar.append(seg([['network', 'Network'], ['structure', 'Structure']], d.mode, m => { P.dia = { mode: m, path: [] }; renderPane(P); }, 'Kind of diagram'));
    if (d.path.length) bar.append(h('span', {}, 'From ', h('code', { style: 'font:13px var(--mono)' }, J.pathStr(d.path))), h('button', { class: 'btn small', onclick: () => { P.dia = { mode: 'structure', path: [] }; renderPane(P); } }, 'Show whole file'));
    let g; const b = (t, f, label) => h('button', { class: 'btn small', onclick: f, 'aria-label': label || t, title: label || t }, t);
    bar.append(count, key, h('span', { class: 'gap' }), b('−', () => g.zoom(1 / 1.25), 'Zoom out'), b('+', () => g.zoom(1.25), 'Zoom in'), b('Fit', () => g.fit()), b('Save PNG', () => saveSVG(g.svg(), stem() + '-diagram', 'png')), b('Save SVG', () => saveSVG(g.svg(), stem() + '-diagram', 'svg'))); v.append(bar, box);
    let items = []; const hooks = { select: (path, value) => inspect(path, value, P), count: t => { count.textContent = t; }, legend: l => { items = l; } };
    const keyDraw = () => key.replaceChildren(...items.map(i => h('span', { style: 'display:inline-flex;align-items:center;gap:6px;color:var(--dim);margin-left:6px' }, h('i', { style: `width:10px;height:10px;border-radius:50%;background:${i.slot < 0 ? C.palette().other : C.palette().series[i.slot]}` }), i.name)));
    g = d.mode === 'network' ? window.Diagram.network(box, net, hooks) : window.Diagram.structure(box, J.get(S.root, d.path), d.path, hooks); keyDraw(); if (g.note) v.append(h('div', { class: 'note' }, g.note));
    let touched = false; for (const n of ['wheel', 'pointerdown']) box.addEventListener(n, () => { touched = true; }, { passive: true }); bar.addEventListener('click', () => { touched = true; });
    P.live = { redraw: () => { g.redraw(); keyDraw(); }, resize: () => { if (!touched) g.start(); } };
  }

  /* ---------- text ---------- */
  function textView(v, P) {
    const min = P.indent === 'min', pad = min ? 0 : P.indent === 'tab' ? '\t' : +P.indent, text = J.stringify(S.root, pad, P.sortKeys), sort = h('input', { type: 'checkbox', checked: P.sortKeys, onchange: () => { P.sortKeys = sort.checked; renderPane(P); } });
    v.append(h('div', { class: 'bar' }, seg([['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tabs'], ['min', 'Compact']], P.indent, i => { P.indent = i; renderPane(P); }, 'Layout'), h('label', {}, sort, 'Sort names A to Z'), h('span', { class: 'count' }, bytes(new Blob([text]).size)), h('span', { class: 'gap' }), h('button', { class: 'btn small', onclick: () => copy(text, 'JSON') }, 'Copy JSON'), h('button', { class: 'btn small', onclick: () => save(stem() + (min ? '.min.json' : '.formatted.json'), text, 'application/json') }, 'Save JSON')));
    const scroll = h('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': 'Formatted JSON' }), inner = h('div', { class: 'text' }); scroll.append(inner); v.append(scroll);
    const TOK = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d[\d.eE+-]*)|(true|false)|(null)|[^"\dtfn-]+|./g;
    const colour = (e, line) => { if (line.length > 4000) { e.append(line.slice(0, 4000) + '…'); return; } for (const m of line.matchAll(TOK)) { const c = m[1] ? (m[2] !== undefined ? 't-key' : 't-string') : m[3] ? 't-number' : m[4] ? 't-boolean' : m[5] ? 't-null' : 't-box'; e.append(h('span', { class: c }, m[1] || m[0])); if (m[2]) e.append(h('span', { class: 't-box' }, m[2])); } };
    if (min) { inner.append(h('pre', {}, text.length > 200000 ? text.slice(0, 200000) + '…' : text)); if (text.length > 200000) v.append(h('div', { class: 'note' }, 'Only the start is shown. Copy and Save give all of it.')); return; }
    const lines = text.split('\n'); let longest = 0; for (const l of lines) longest = Math.max(longest, Math.min(4000, l.length + (pad === '\t' ? 7 * (l.length - l.trimStart().length) : 0))); inner.style.minWidth = `calc(${longest}ch + 90px)`;
    const draw = windowed(scroll, inner, 20, 8, i => { const e = h('span'); colour(e, lines[i]); return h('div', { class: 'ln' }, h('span', { class: 'no' }, String(i + 1)), e); }); draw.count(lines.length); P.live = { resize: () => draw(true) };
  }

  /* ---------- comparing with a second file ---------- */
  const short = (s, n = 26) => s.length <= n ? s : s.slice(0, Math.ceil(n / 2) - 1) + '…' + s.slice(-(Math.floor(n / 2)));
  function compareWith(text, name) {
    let o; try { const r = J.read(text, name); if (r.delimited && name === 'Pasted JSON') name = 'Pasted table'; o = { text, name, root: r.value }; } catch (e) { if (!(e instanceof J.JsonError)) throw e; o = { text, name, error: e }; }
    if (o.name === S.name) o.name = o.name.replace(/(\.[^.]+)?$/, ' (2)$1');
    S.other = o; S.cmp = { by: '', within: '' }; S.diffed = null; for (const P of panes) { P.dkind = 'all'; P.dfind = ''; }
    const P = paneFor('compare', active); P.view = 'compare'; activate(P); render();
  }
  function swapFiles() {
    const a = S, b = S.other, cmp = S.cmp, views = panes.map(P => P.view), at = active; openText(b.text, b.name); S.other = { text: a.text, name: a.name, root: a.root }; S.cmp = cmp;
    panes.forEach((P, i) => { P.view = views[i]; }); activate(at); render();
  }
  function difference() {
    const key = S.cmp.by + '\n' + S.cmp.within, n = J.typedNumber(S.cmp.within); if (S.diffed && S.diffed.key === key && S.diffed.other === S.other) return S.diffed.r;
    const r = J.diff(S.root, S.other.root, { by: S.cmp.by, within: typeof n === 'number' && n > 0 ? n : 0 }); S.diffed = { key, other: S.other, r }; return r;
  }
  function compareView(v, P) {
    const o = S.other;
    if (!o || o.error) {
      const box = h('textarea', { spellcheck: false, placeholder: 'Or paste the second one here', 'aria-label': 'Paste the second file' }); box.addEventListener('paste', () => setTimeout(() => { if (box.value.trim()) compareWith(box.value, 'Pasted JSON'); }, 0));
      const use = h('button', { class: 'btn', onclick: () => { if (box.value.trim()) compareWith(box.value, 'Pasted JSON'); else box.focus(); } }, 'Compare');
      return v.append(h('div', { class: 'scroll', style: 'display:flex' }, h('div', { class: 'empty second' }, h('h2', {}, o ? `${o.name} could not be read` : 'Compare with a second file'), h('p', {}, o ? `Line ${o.error.line}, character ${o.error.col}: ${o.error.message}` : `See what changed between ${S.name} and another JSON or CSV file. You can also drop the file here.`), h('button', { class: 'btn primary', onclick: () => chooseFile(true) }, 'Choose file…'), box, use)));
    }
    const small = () => P.body.clientWidth < 640, narrow = small(), open = P.options ?? !narrow, r = difference(), A = S.name, B = o.name, kinds = { all: r.items.length + r.more, changed: r.changed, first: r.first, second: r.second };
    const again = () => { for (const Q of panes) if (Q.view === 'compare') renderPane(Q); };
    const find = searchBox('Find in the differences', P.dfind, q => { P.dfind = q; list(); }), count = h('span', { class: 'count', role: 'status' }), n = J.typedNumber(S.cmp.within);
    const auto = r.matched.find(m => m.by), options = [['', !S.cmp.by && auto ? `Automatic (${auto.by.join(' and ')})` : 'Automatic'], ['order', 'Position in the list'], ...r.fields.slice(0, 60).map(k => [k, k])];
    let timer; const within = h('input', { type: 'text', inputMode: 'decimal', class: 'tiny' + (Number.isNaN(n) || n < 0 ? ' bad' : ''), value: S.cmp.within, placeholder: '0', 'aria-label': 'Treat numbers as equal within', oninput: () => { clearTimeout(timer); timer = setTimeout(() => { S.cmp.within = within.value; const at = within.selectionStart, had = document.activeElement === within; again(); if (had) { const i = P.body.querySelector('.tiny'); i.focus(); i.setSelectionRange(at, at); } }, 350); } });
    const bar = h('div', { class: 'bar' }, seg([['all', `All ${kinds.all.toLocaleString('en-US')}`], ['changed', `Changed ${kinds.changed.toLocaleString('en-US')}`], ['first', `Only in ${narrow ? 'first' : short(A, 20)} ${kinds.first.toLocaleString('en-US')}`], ['second', `Only in ${narrow ? 'second' : short(B, 20)} ${kinds.second.toLocaleString('en-US')}`]], P.dkind, k => { P.dkind = k; renderPane(P); }, 'Which differences'), kinds.all ? find : null, count,
      ...(open ? [r.matched.length ? picker('Match rows by', options, S.cmp.by, b => { S.cmp.by = b; again(); }) : null, h('label', { title: 'Numbers no further apart than this count as equal' }, 'Equal within', within)] : []), h('span', { class: 'gap' }), narrow || P.options !== null ? h('button', { class: 'btn small', 'aria-pressed': String(open), onclick: () => { P.options = !open; renderPane(P); } }, 'Options') : null, ...(open ? [h('button', { class: 'btn small', onclick: swapFiles }, 'Swap files'), h('button', { class: 'btn small', onclick: () => chooseFile(true) }, 'Other file…')] : []),
      ...(kinds.all && open ? [h('button', { class: 'btn small', onclick: () => copy(J.diffCSV(shown, A, B).replace(/\r\n/g, '\n'), 'Differences') }, 'Copy as CSV'), h('button', { class: 'btn small', onclick: () => save(`${stem()}-compared.csv`, '\ufeff' + J.diffCSV(shown, A, B), 'text/csv') }, 'Save CSV')] : []));
    const holder = h('div', { style: 'display:contents' }), notes = [], values = x => J.plural(x, 'value');
    if (kinds.all) notes.push(`${values(r.same)} ${r.same === 1 ? 'is' : 'are'} the same in both files.`);
    if (auto) notes.push(`Rows are matched by ${[...new Set(r.matched.filter(m => m.by).map(m => m.by.join(' and ')))].slice(0, 4).join(', ')}.`);
    if (r.moved) notes.push('Some rows stand in a different order; that is not counted as a difference.');
    if (kinds.all && S.cmp.by !== 'order' && r.matched.some(m => !m.by)) notes.push('Lists without a field that names each item are matched in order, allowing for items added or removed.');
    if (r.close) notes.push(`${J.plural(r.close, 'number')} not quite equal, but within ${S.cmp.within.trim()}.`);
    if (r.more) notes.push(`Only the first ${r.items.length.toLocaleString('en-US')} differences are listed.`);
    v.append(bar, holder); if (notes.length) v.append(h('div', { class: 'note' }, notes.join(' ')));
    let shown = r.items, sel = -1, draw = null, scroll;
    if (!kinds.all) { holder.append(h('div', { class: 'empty' }, h('h2', {}, 'No differences'), h('p', {}, `${A} and ${B} hold the same ${values(r.same)}${r.close ? `, allowing for ${S.cmp.within.trim()} between numbers` : ''}. The order of names inside an object does not count.`))); return; }
    const pct = p => { const x = Math.abs(p * 100); return `${p < 0 ? '−' : '+'}${x >= 1000 ? Math.round(x).toLocaleString('en-US') : +x.toPrecision(3)}%`; };
    const how = e => { if (e.kind !== 'changed') return `only in ${e.kind} file`; const c = J.change(e.x, e.y); if (c) return `${c.by < 0 ? '−' : '+'}${J.fmt(Math.abs(c.by))}${c.part === null ? '' : ` (${pct(c.part)})`}`; const s = x => ({ string: 'text', boolean: 'true/false', array: 'list' })[J.typeOf(x)] || J.typeOf(x); return s(e.x) !== s(e.y) ? `${s(e.x)} → ${s(e.y)}` : 'changed'; };
    function list() {
      const q = P.dfind.trim().toLowerCase(), hit = x => x !== undefined && (J.isBox(x) ? J.stringify(x, 0) : String(x)).toLowerCase().includes(q); sel = -1;
      shown = r.items.filter(e => (P.dkind === 'all' || e.kind === P.dkind) && (!q || J.placeText(e.where).toLowerCase().includes(q) || hit(e.x) || hit(e.y))); count.textContent = q ? J.plural(shown.length, 'match', 'matches') : '';
      scroll = h('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': 'Differences' }); const grid = h('div', { class: 'diff', role: 'table', 'aria-rowcount': shown.length }); scroll.append(grid); holder.replaceChildren(scroll);
      grid.append(h('div', { class: 'dh', role: 'row' }, ...['Place', A, B, 'Difference'].map(t => h('span', { role: 'columnheader', title: t }, t)))); if (!shown.length) { grid.append(h('div', { class: 'empty', style: 'position:relative' }, h('p', {}, 'Nothing in this group.'))); return; }
      draw = windowed(scroll, grid, 30, 36, i => {
        const e = shown[i], cell = (x, not) => not ? h('span', { class: 'none', role: 'cell' }, 'not there') : (() => { const c = h('span', { class: 't-' + (J.isBox(x) ? 'box' : J.typeOf(x)), role: 'cell' }); marked(c, J.brief(x, 160), q); return c; })(), place = h('span', { class: 'place', role: 'cell', title: J.placeText(e.where) }); marked(place, J.placeText(e.where), q);
        return h('div', { class: `dr ${e.kind}${i === sel ? ' sel' : ''}`, role: 'row', onclick: () => choose(i) }, place, cell(e.x, e.kind === 'second'), cell(e.y, e.kind === 'first'), h('span', { class: 'how', role: 'cell' }, how(e)));
      }); draw.count(shown.length); scroll.addEventListener('keydown', ev => { const d = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0; if (!d) return; ev.preventDefault(); choose(Math.max(0, Math.min(shown.length - 1, sel + d))); seen(); });
    }
    const seen = () => { const y = 36 + sel * 30; if (y < scroll.scrollTop + 36 || y > scroll.scrollTop + scroll.clientHeight - 30) scroll.scrollTop = Math.max(0, y - scroll.clientHeight / 2); draw(true); };
    function choose(i) { sel = i; draw(true); const e = shown[i]; inspect(e.a, e.a ? e.x : e.y, P, e); }
    const follow = path => { if (!path.length) return; const i = shown.findIndex(e => e.a && path.every((k, n) => e.a[n] === k)); sel = i; if (i >= 0) seen(); else if (draw) draw(true); };
    list(); P.live = { resize: () => { if (small() !== narrow && !v.contains(document.activeElement)) renderPane(P); else if (draw) draw(true); }, follow };
  }

  /* ---------- wiring ---------- */
  let second = false; const chooseFile = as => { second = as; $('file').multiple = !as; $('file').click(); };
  $('home').onclick = goHome; $('browse').onclick = $('open-file').onclick = () => chooseFile(false); $('file').onchange = e => { openFiles([...e.target.files], second); e.target.value = ''; };
  $('toggle-src').onclick = () => showSource($('source').hidden);
  document.querySelectorAll('[data-theme-set]').forEach(b => b.onclick = () => window.setTheme(b.dataset.themeSet)); addEventListener('themechange', () => { for (const P of panes) if (P.live && P.live.redraw) P.live.redraw(); });
  const paste = $('paste'), openPaste = () => { if (paste.value.trim()) openText(paste.value, 'Pasted JSON'); };
  paste.addEventListener('input', () => { $('view-paste').disabled = !paste.value.trim(); }); paste.addEventListener('paste', () => setTimeout(openPaste, 0)); paste.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) openPaste(); }); $('view-paste').onclick = openPaste;
  document.addEventListener('paste', e => { if (/^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement.tagName)) return; const f = e.clipboardData.files[0], t = e.clipboardData.getData('text'); const join = S && !S.error && active.view === 'compare' && !S.other; if (t.trim() && !(f && /\.(json|csv|tsv|txt)/i.test(f.name))) (join ? compareWith : openText)(t, 'Pasted JSON'); else if (f && /^image\//.test(f.type)) toast('That is a picture. Copy the JSON or the cells as text.'); else if (f) openFiles([...e.clipboardData.files], join); });   // Excel puts a picture of the cells beside their text
  let depth = 0; const hasFile = e => { const t = [...(e.dataTransfer?.types || [])]; return t.includes('Files') || (t.includes('text/plain') && e.target.tagName !== 'TEXTAREA'); };   // moving text inside a text box stays an ordinary drag
  // With a file open, the left half of the window opens what is dropped and the right half compares it.
  const joins = e => !!S && !S.error && e.clientX > innerWidth / 2, aim = e => { const two = !!S && !S.error; $('drop-join').hidden = !two; $('drop-open').classList.toggle('on', two && !joins(e)); $('drop-join').classList.toggle('on', joins(e)); };
  addEventListener('dragenter', e => { if (hasFile(e)) { e.preventDefault(); depth++; aim(e); if (S) $('drop-join').textContent = `Compare with ${short(S.name, 30)}`; $('overlay').hidden = false; } }); addEventListener('dragover', e => { if (hasFile(e)) { e.preventDefault(); aim(e); } }); addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) $('overlay').hidden = true; });
  addEventListener('drop', e => { depth = 0; $('overlay').hidden = true; if (!hasFile(e)) return; e.preventDefault(); const f = [...e.dataTransfer.files], join = joins(e); if (f.length) openFiles(f, join && f.length === 1); else { const t = e.dataTransfer.getData('text/plain'); if (t.trim()) (join ? compareWith : openText)(t, 'Dropped text'); } });
  $('src-size').addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); const d = $('src-size'); d.setPointerCapture(e.pointerId); d.classList.add('on'); const left = $('source').getBoundingClientRect().left, off = e.clientX - $('source').getBoundingClientRect().right, move = m => wide(m.clientX - off - left), up = () => { d.classList.remove('on'); d.removeEventListener('pointermove', move); }; d.addEventListener('pointermove', move); d.addEventListener('pointerup', up, { once: true }); d.addEventListener('pointercancel', up, { once: true }); });
  const wide = px => { $('source').style.width = Math.max(200, Math.min($('panes').clientWidth - 260, px)) + 'px'; };
  $('src-size').addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); wide($('source').offsetWidth + d * 24); } }); $('src-size').addEventListener('dblclick', () => { $('source').style.width = ''; });
  $('tabs').addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const i = VIEWS.findIndex(x => x[0] === active.view); go(VIEWS[(i + d + VIEWS.length) % VIEWS.length][0], active, true); } });
  $('samples').append(...window.SAMPLES.map(s => h('button', { class: 'btn small', onclick: () => { openText(s.text, s.file); if (s.with) compareWith(s.with.text, s.with.file); } }, s.name)));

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
