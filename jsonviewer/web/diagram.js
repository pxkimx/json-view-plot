/* Two diagrams on one pan-and-zoom canvas: linked cards for nested data, and a network for nodes and links. */
(function () {
  'use strict';
  const J = window.JV, { el, clip, width, tip, palette } = window.Charts;

  function canvas(box) {
    const svg = el('svg', { role: 'group' }, null), g = el('g', {}, svg); box.append(svg);
    const v = { x: 0, y: 0, k: 1 }; let drag = null, moved = false;
    const set = () => g.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`);
    const zoom = (f, cx, cy) => { const b = box.getBoundingClientRect(); cx ??= b.width / 2; cy ??= b.height / 2; const k = Math.min(4, Math.max(0.05, v.k * f)); v.x = cx - (cx - v.x) * k / v.k; v.y = cy - (cy - v.y) * k / v.k; v.k = k; set(); };
    box.addEventListener('wheel', e => { e.preventDefault(); const b = box.getBoundingClientRect(); if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 100 && !e.deltaX) zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - b.left, e.clientY - b.top); else { v.x -= e.deltaX; v.y -= e.deltaY; set(); } }, { passive: false });
    box.addEventListener('pointerdown', e => { moved = false; if (e.button || e.target.closest('[data-grab]')) return; drag = [e.clientX - v.x, e.clientY - v.y, e.clientX, e.clientY]; });
    box.addEventListener('pointermove', e => { if (!drag) return; if (!moved && Math.hypot(e.clientX - drag[2], e.clientY - drag[3]) < 4) return; if (!moved) { moved = true; box.setPointerCapture(e.pointerId); box.classList.add('drag'); } v.x = e.clientX - drag[0]; v.y = e.clientY - drag[1]; set(); });
    const up = () => { drag = null; box.classList.remove('drag'); }; box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    return { svg, g, zoom, view: v, set, wasDrag: () => moved,
      fit(x0, y0, x1, y1, max = 1.15, min = 0.05) { const b = box.getBoundingClientRect(), k = Math.max(min, Math.min(max, (b.width - 50) / (x1 - x0), (b.height - 50) / (y1 - y0))); v.k = k; const h = (y1 - y0) * k, w = (x1 - x0) * k; v.x = w > b.width - 50 ? 25 - x0 * k : (b.width - w) / 2 - x0 * k; v.y = (b.height - h) / 2 - y0 * k; set(); } };
  }

  /* ---------- nested data as linked cards ---------- */
  const COLORS = { string: ['#1c6b3c', '#8fd6a4'], number: ['#1c5bb0', '#8dbdff'], boolean: ['#9a4508', '#f3ab74'], null: ['#6a6f78', '#9ea8b3'], array: ['#51625f', '#9ab1ad'], object: ['#51625f', '#9ab1ad'] };
  const MONO = 'ui-monospace, "SF Mono", Menlo, monospace', LINE = 19, FIELDS = 9, FIRST = 6, MORE = 20;

  function structure(box, root, base, hooks) {
    const c = canvas(box), open = new Set(), shown = new Map(); let selected = null, bounds;
    const kidsOf = v => [...v.entries()].filter(([, x]) => J.isBox(x) && J.sizeOf(x));
    (function start() { let level = [root], cards = 1; open.add(root); while (level.length && cards < 45) { const next = []; for (const v of level) { const k = kidsOf(v).slice(0, FIRST); if (cards + k.length > 60) continue; open.add(v); cards += k.length; next.push(...k.map(e => e[1])); } level = next; } })();

    function card(v, key, path) {
      const kids = kidsOf(v), kidSet = new Set(kids.map(e => e[0]));
      const plain = [...v.entries()].filter(([k]) => !kidSet.has(k)), max = shown.get(v) || FIRST;
      const n = { v, key, path, kids: [], total: kids.length, open: open.has(v), title: key === null ? (J.isArr(v) ? 'List' : 'Object') : typeof key === 'number' ? `[${key}]` : key, count: J.isArr(v) ? `${v.length} item${v.length === 1 ? '' : 's'}` : '' };
      n.fields = plain.slice(0, FIELDS).map(([k, x]) => ({ k: J.isArr(v) ? '' : String(k), t: J.isArr(x) ? '[ ]' : J.isMap(x) ? '{ }' : J.brief(x, 60), type: J.typeOf(x) }));
      n.rest = plain.length - n.fields.length;
      const mono = s => s.length * 7.25;
      n.w = Math.min(290, Math.max(110, width(n.title, 13, 600) + width(n.count, 12) + 62, ...n.fields.map(f => mono(f.k) + mono(f.t) + 36)));
      n.h = 30 + (n.fields.length ? n.fields.length * LINE + 10 : 0) + (n.rest ? LINE : 0);
      if (n.open) { n.kids = kids.slice(0, max).map(([k, x]) => card(x, k, path.concat(k))); if (kids.length > max) n.kids.push({ more: kids.length - max, v, w: 120, h: 28, kids: [] }); }
      return n;
    }
    function layout(rootCard) {
      const colW = []; (function w(n, d) { colW[d] = Math.max(colW[d] || 0, n.w); n.kids.forEach(k => w(k, d + 1)); })(rootCard, 0);
      const colX = [0]; colW.forEach((w, i) => colX[i + 1] = colX[i] + w + 62);
      const span = n => n.span = Math.max(n.h + 14, n.kids.reduce((s, k) => s + span(k), 0)); span(rootCard);
      let maxX = 0; (function put(n, d, y) { n.x = colX[d]; n.y = y + (n.span - n.h) / 2; maxX = Math.max(maxX, n.x + n.w); const sum = n.kids.reduce((s, k) => s + k.span, 0); let at = y + (n.span - sum) / 2; for (const k of n.kids) { put(k, d + 1, at); at += k.span; } })(rootCard, 0, 0);
      return [0, 0, maxX, rootCard.span];
    }
    function draw(anchor) {
      const p = palette(), dark = p.surface !== '#ffffff', top = card(root, null, base), before = anchor && anchor.pos;
      bounds = layout(top); c.g.replaceChildren(); const wires = el('g', { fill: 'none', stroke: p.axis, 'stroke-width': 1.5 }, c.g); let count = 0, moved = null;
      (function go(n) {
        for (const k of n.kids) { const x1 = n.x + n.w, y1 = n.y + 15, x2 = k.x, y2 = k.y + 15, m = (x1 + x2) / 2; el('path', { d: `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}` }, wires); }
        if (n.more) {
          const g = el('g', { class: 'card', tabindex: 0, role: 'button', transform: `translate(${n.x} ${n.y})` }, c.g);
          el('rect', { class: 'body', width: n.w, height: n.h, rx: 14, fill: p.surface, stroke: p.axis, 'stroke-dasharray': '4 3' }, g); el('text', { x: n.w / 2, y: 19, 'text-anchor': 'middle', fill: p.dim, 'font-size': 12.5 }, g, `Show ${Math.min(MORE, n.more)} of ${n.more.toLocaleString('en-US')} more`);
          act(g, () => { shown.set(n.v, (shown.get(n.v) || FIRST) + MORE); draw(); }); return;
        }
        count++; const g = el('g', { class: 'card' + (selected === n.v ? ' sel' : ''), tabindex: 0, role: 'button', transform: `translate(${n.x} ${n.y})`, 'aria-label': `${n.title} ${n.count}` }, c.g);
        el('rect', { class: 'body', width: n.w, height: n.h, rx: 9, fill: p.surface, stroke: p.axis }, g);
        el('path', { d: `M0 ${n.fields.length || n.rest ? 30 : 21}V9Q0 0 9 0H${n.w - 9}Q${n.w} 0 ${n.w} 9V${n.fields.length || n.rest ? 30 : 21}${n.fields.length || n.rest ? '' : `Q${n.w} 30 ${n.w - 9} 30H9Q0 30 0 21`}Z`, fill: dark ? '#58d8c1' : '#0b6f63', 'fill-opacity': dark ? 0.16 : 0.1 }, g);
        const right = n.total ? 26 : 10; el('text', { x: 11, y: 20, fill: p.ink, 'font-size': 13, 'font-weight': 600 }, g, clip(n.title, n.w - 26 - right - width(n.count, 12), 13, 600)); el('text', { x: n.w - right, y: 20, 'text-anchor': 'end', fill: p.dim, 'font-size': 12 }, g, n.count);
        n.fields.forEach((f, i) => { const y = 30 + 18 + i * LINE, t = el('text', { x: 11, y, 'font-size': 12, 'font-family': MONO }, g), chars = Math.floor((n.w - 22) / 7.25), k = f.k ? (f.k.length > chars - 6 ? f.k.slice(0, Math.max(4, chars - 7)) + '…' : f.k) + ' ' : ''; if (k) el('tspan', { fill: p.dim }, t, k); const room = Math.max(3, chars - k.length); el('tspan', { fill: COLORS[f.type][+dark] }, t, f.t.length > room ? f.t.slice(0, room - 1) + '…' : f.t); });
        if (n.rest) el('text', { x: 11, y: 30 + 18 + n.fields.length * LINE, fill: p.dim, 'font-size': 12 }, g, `and ${n.rest.toLocaleString('en-US')} more`);
        if (n.total) { const t = el('g', { 'data-toggle': 1 }, g); el('rect', { x: n.w - 24, y: 3, width: 24, height: 24, fill: 'transparent' }, t); el('path', { d: n.open ? `M${n.w - 17} 15h9` : `M${n.w - 17} 15h9m-4.5-4.5v9`, stroke: p.ink, 'stroke-width': 1.6, 'stroke-linecap': 'round' }, t); }
        act(g, () => { selected = n.v; if (n.total) open.has(n.v) ? open.delete(n.v) : open.add(n.v); hooks.select(n.path, n.v); draw({ v: n.v, pos: [n.x, n.y] }); });
        if (anchor && anchor.v === n.v) { moved = [n.x, n.y]; anchor.g = g; }
        n.kids.forEach(go);
      })(top);
      if (before && moved) { c.view.x += (before[0] - moved[0]) * c.view.k; c.view.y += (before[1] - moved[1]) * c.view.k; c.set(); anchor.g.focus({ preventScroll: true }); }
      hooks.count(J.plural(count, 'card'));
    }
    const act = (g, f) => { g.addEventListener('click', () => { if (!c.wasDrag()) f(); }); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } }); };
    draw(); const fit = (min = 0.55) => c.fit(...bounds, 1.15, min); fit();
    return { redraw: () => draw(), fit: () => fit(0.05), start: () => fit(), zoom: c.zoom, svg: () => picture(c, bounds) };
  }

  /* ---------- nodes and links ---------- */
  let arrows = 0;                                                // two networks on one page need their own arrowheads
  function network(box, net, hooks) {
    const c = canvas(box), CAP = 500, all = net.nodes; let keep = all.map((n, i) => i);
    if (all.length > CAP) keep = keep.sort((a, b) => all[b].deg - all[a].deg).slice(0, CAP);
    const ix = new Map(keep.map((k, i) => [k, i])), N = keep.map((k, i) => { const a = i * 2.39996, r = 16 * Math.sqrt(i + 0.5); return { ...all[k], x: r * Math.cos(a), y: r * Math.sin(a), vx: 0, vy: 0 }; });
    const E = net.links.filter(l => ix.has(l.s) && ix.has(l.t) && l.s !== l.t).map(l => ({ a: N[ix.get(l.s)], b: N[ix.get(l.t)], label: l.label }));
    const groups = new Map(); for (const n of N) if (n.group !== null) groups.set(n.group, (groups.get(n.group) || 0) + 1);
    const order = [...groups.keys()], top = order.length <= 3 ? order : [...groups].sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]);
    let heat = 1, frame = 0; const near = new Map(N.map(n => [n, new Set([n])])); for (const e of E) { near.get(e.a).add(e.b); near.get(e.b).add(e.a); }
    const maxDeg = Math.max(1, ...N.map(n => n.deg)), R = n => 7 + 9 * Math.sqrt(n.deg / maxDeg);
    function step() {
      for (let i = 0; i < N.length; i++) { const a = N[i]; for (let j = i + 1; j < N.length; j++) { const b = N[j]; let dx = a.x - b.x, dy = a.y - b.y, d = dx * dx + dy * dy; if (d > 360000) continue; if (d < 1) { dx = 0.5 + i % 3; dy = 0.5; d = 1; } const f = 2600 / d * heat; a.vx += dx * f / 8; a.vy += dy * f / 8; b.vx -= dx * f / 8; b.vy -= dy * f / 8; } a.vx -= a.x * 0.012 * heat; a.vy -= a.y * 0.012 * heat; }
      for (const e of E) { const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1, f = (d - 95) / d * 0.35 * heat / Math.sqrt(Math.min(e.a.deg, e.b.deg) || 1); e.a.vx += dx * f; e.a.vy += dy * f; e.b.vx -= dx * f; e.b.vy -= dy * f; }
      for (const n of N) { if (!n.pin) { const s = Math.min(1, 40 / (Math.hypot(n.vx, n.vy) || 1)); n.x += n.vx * s; n.y += n.vy * s; } n.vx *= 0.55; n.vy *= 0.55; }
      heat *= 0.985;
    }
    const box4 = () => { let a = Infinity, b = Infinity, x = -Infinity, y = -Infinity; for (const n of N) { const w = Math.min(90, width(n.label) / 2); a = Math.min(a, n.x - w - 8); x = Math.max(x, n.x + w + 8); b = Math.min(b, n.y - 22); y = Math.max(y, n.y + 38); } return [a, b, x, y]; };
    let parts = []; const arrow = 'arrow' + ++arrows;
    function build() {
      const p = palette(); c.g.replaceChildren(); const id = arrow; const defs = el('defs', {}, c.g), m = el('marker', { id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' }, defs); el('path', { d: 'M0 0L8 4L0 8z', fill: p.dim }, m);
      const color = n => n.group === null ? p.series[0] : top.includes(n.group) ? p.series[top.indexOf(n.group)] : p.other;
      const lines = E.map(e => ({ e, l: el('path', { stroke: p.axis, 'stroke-width': 1.5, fill: 'none', ...(net.directed ? { 'marker-end': `url(#${id})` } : {}) }, c.g) }));
      const dots = N.map(n => {
        const g = el('g', { class: 'mark', 'data-grab': 1, tabindex: 0, role: 'button', 'aria-label': n.label, style: 'cursor:pointer' }, c.g);
        el('circle', { r: Math.max(13, R(n)), fill: 'transparent' }, g); el('circle', { r: R(n), fill: color(n), stroke: p.surface, 'stroke-width': 2 }, g);
        const t = el('text', { y: R(n) + 15, 'text-anchor': 'middle', 'font-size': 12, fill: p.ink, stroke: p.surface, 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, g, clip(n.label, 150)); if (N.length > 120 && n.deg < maxDeg * 0.3) t.setAttribute('visibility', 'hidden');
        const lift = on => { c.svg.classList.toggle('lift', on); dots.forEach(o => o.g.classList.toggle('up', on && near.get(n).has(o.n))); lines.forEach(o => { const mine = o.e.a === n || o.e.b === n; o.l.setAttribute('stroke', on && mine ? p.ink : p.axis); o.l.setAttribute('opacity', on && !mine ? 0.3 : 1); }); };
        const tell = (x, y) => tip.show(x, y, n.group === null ? '' : n.group, [{ color: color(n), value: n.label, label: J.plural(n.deg, 'link') }]);
        g.addEventListener('pointerenter', () => lift(true)); g.addEventListener('pointerleave', () => { if (!n.pin) { lift(false); tip.hide(); } }); g.addEventListener('focus', () => { lift(true); }); g.addEventListener('blur', () => { lift(false); tip.hide(); });
        g.addEventListener('pointerdown', e => { n.pin = true; g.setPointerCapture(e.pointerId); }); g.addEventListener('pointermove', e => { if (n.pin) { const b = box.getBoundingClientRect(); n.x = (e.clientX - b.left - c.view.x) / c.view.k; n.y = (e.clientY - b.top - c.view.y) / c.view.k; tip.hide(); place(); } else tell(e.clientX, e.clientY); });
        const up = () => { n.pin = false; }; g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
        g.addEventListener('click', () => { if (n.data) hooks.select(null, n.data); });
        return { n, g };
      });
      parts = [lines, dots]; place();
    }
    function place() {
      const [lines, dots] = parts;
      for (const { e, l } of lines) { const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1, ra = R(e.a) + 1, rb = R(e.b) + (net.directed ? 5 : 1); l.setAttribute('d', `M${(e.a.x + dx / d * ra).toFixed(1)} ${(e.a.y + dy / d * ra).toFixed(1)}L${(e.b.x - dx / d * rb).toFixed(1)} ${(e.b.y - dy / d * rb).toFixed(1)}`); }
      for (const { n, g } of dots) g.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`);
    }
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; for (let i = 0; i < (calm ? 300 : 90); i++) step();
    build(); const fit = () => c.fit(...box4(), 1.6); fit();
    const tick = () => { if (!box.isConnected || heat < 0.02) return; step(); place(); if (heat > 0.05) fit(); frame = requestAnimationFrame(tick); };
    if (!calm) { let stop = () => { heat = Math.min(heat, 0.049); }; box.addEventListener('pointerdown', stop, { once: true }); box.addEventListener('wheel', stop, { once: true, passive: true }); frame = requestAnimationFrame(tick); }
    hooks.count(`${J.plural(N.length, 'node')}, ${J.plural(E.length, 'link')}`);
    hooks.legend(order.length > 1 ? top.map((name, i) => ({ name, slot: i })).concat(order.length > 3 ? [{ name: 'Other', slot: -1 }] : []) : []);
    return { redraw: build, fit, start: fit, zoom: c.zoom, svg: () => picture(c, box4()), note: all.length > CAP ? `Showing the ${CAP} nodes with the most links, of ${all.length.toLocaleString('en-US')}.` : '' };
  }

  function picture(c, [x0, y0, x1, y1]) {                       // a copy to save, always on a plain background
    const p = palette(), W = Math.ceil(x1 - x0 + 40), H = Math.ceil(y1 - y0 + 40), svg = el('svg', { xmlns: 'http://www.w3.org/2000/svg', width: W, height: H, viewBox: `${x0 - 20} ${y0 - 20} ${W} ${H}`, 'font-family': window.Charts.FONT });
    el('rect', { x: x0 - 20, y: y0 - 20, width: W, height: H, fill: p.surface }, svg); const g = c.g.cloneNode(true); g.removeAttribute('transform'); svg.append(g); return svg;
  }
  window.Diagram = { structure, network };
})();
