/* Draws chart data from core.js as SVG. Names in the data are only ever set as text, never as HTML. */
(function () {
  'use strict';
  const J = window.JV, NS = 'http://www.w3.org/2000/svg';
  const PAL = {
    light: { surface: '#ffffff', ink: '#14211f', dim: '#51625f', grid: '#e6ebea', axis: '#b9c5c2', series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], other: '#8b9794' },
    dark: { surface: '#13201e', ink: '#e7f1ef', dim: '#9ab1ad', grid: '#24332f', axis: '#48605b', series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'], other: '#7f918d' },
  };
  const palette = () => PAL[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];
  const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
  const el = (tag, at, parent, text) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text !== undefined) e.textContent = text; if (parent) parent.appendChild(e); return e; };
  const pen = document.createElement('canvas').getContext('2d');
  const width = (s, px = 12, w = 400) => { pen.font = `${w} ${px}px ${FONT}`; return pen.measureText(s).width; };
  const clip = (s, max, px, w) => { if (width(s, px, w) <= max) return s; let a = 0, b = s.length; while (a < b) { const m = (a + b + 1) >> 1; if (width(s.slice(0, m) + '…', px, w) <= max) a = m; else b = m - 1; } return s.slice(0, a) + '…'; };

  const tipEl = document.getElementById('tip');
  const tip = {
    show(x, y, head, rows) {
      tipEl.replaceChildren();
      if (head) { const h = document.createElement('div'); h.className = 'h'; h.textContent = head; tipEl.append(h); }
      for (const r of rows) {
        const d = document.createElement('div'); d.className = 'r';
        if (r.color) { const i = document.createElement('i'); i.style.background = r.color; d.append(i); }
        const b = document.createElement('b'); b.textContent = r.value; const s = document.createElement('span'); s.textContent = r.label || ''; d.append(b, s); tipEl.append(d);
      }
      tipEl.hidden = false;
      const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
      tipEl.style.left = Math.max(6, x + 16 + w > innerWidth ? x - w - 12 : x + 16) + 'px';
      tipEl.style.top = Math.max(6, Math.min(innerHeight - h - 6, y + 14)) + 'px';
    },
    hide() { tipEl.hidden = true; },
  };

  function hover(svg, mark, head, rows) {
    const on = (x, y) => { svg.classList.add('lift'); mark.classList.add('up'); tip.show(x, y, head, rows); };
    const off = () => { svg.classList.remove('lift'); mark.classList.remove('up'); tip.hide(); };
    mark.setAttribute('tabindex', '0'); mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', [head, ...rows.map(r => `${r.label || ''} ${r.value}`)].join(', '));
    mark.addEventListener('pointermove', e => on(e.clientX, e.clientY)); mark.addEventListener('pointerleave', off);
    mark.addEventListener('focus', () => { const b = mark.getBoundingClientRect(); on(b.right, b.top); }); mark.addEventListener('blur', off);
  }

  // A shape with rounded corners only at the end of the bar.
  const barPath = (x0, x1, y, h) => { const r = Math.min(4, Math.abs(x1 - x0), h / 2), s = x1 >= x0 ? 1 : -1; return `M${x0} ${y}H${x1 - s * r}Q${x1} ${y} ${x1} ${y + r}V${y + h - r}Q${x1} ${y + h} ${x1 - s * r} ${y + h}H${x0}Z`; };

  // Colour alone does not tell eight groups apart, so each group of dots also has its own shape.
  const SHAPES = [(x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`, (x, y, r) => `M${x} ${y - 1.25 * r}L${x + 1.2 * r} ${y + 0.9 * r}H${x - 1.2 * r}Z`, (x, y, r) => `M${x - 0.9 * r} ${y - 0.9 * r}h${1.8 * r}v${1.8 * r}h${-1.8 * r}Z`, (x, y, r) => `M${x} ${y - 1.35 * r}L${x + 1.35 * r} ${y}L${x} ${y + 1.35 * r}L${x - 1.35 * r} ${y}Z`, (x, y, r) => `M${x} ${y + 1.25 * r}L${x + 1.2 * r} ${y - 0.9 * r}H${x - 1.2 * r}Z`, (x, y, r) => { const a = 0.42 * r, b = 1.25 * r; return `M${x - a} ${y - b}h${2 * a}v${b - a}h${b - a}v${2 * a}h${a - b}v${b - a}h${-2 * a}v${a - b}h${a - b}v${-2 * a}h${b - a}Z`; }];
  const shape = (i, x, y, r) => SHAPES[i % SHAPES.length](+x.toFixed(1), +y.toFixed(1), r);

  function legend(svg, items, x, y, max, p, line) {
    let cx = x;
    for (const it of items) {
      const label = clip(it.name, 170, 12), w = width(label) + 32;
      if (cx + w > x + max && cx > x) { cx = x; y += 18; }
      if (line) el('path', { d: `M${cx} ${y - 4}h16`, stroke: it.color, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, svg);
      else el('path', { d: shape(it.i || 0, cx + 7, y - 4, 4.5), fill: it.color }, svg);
      el('text', { x: cx + 22, y, fill: p.dim, 'font-size': 12 }, svg, label); cx += w + 8;
    }
    return y + 10;
  }

  function draw(d, W, H, p = palette(), pick = null) {
    const svg = el('svg', { xmlns: NS, width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'font-family': FONT, role: 'group', 'aria-label': d.title });
    const bg = el('rect', { width: W, height: H, fill: p.surface }, svg);
    el('text', { x: 14, y: 26, fill: p.ink, 'font-size': 16, 'font-weight': 600 }, svg, clip(d.title, W - 28, 16, 600));
    const slot = i => d.series && d.series[i].slot !== undefined ? d.series[i].slot : i;   // a filter may have emptied the groups before this one
    const colorOf = (name, i) => name === 'Other' && i === (d.series || d.groups).length - 1 && slot(i) > 0 ? p.other : p.series[slot(i)];

    const pm = e => e ? ` ± ${J.fmt(e)}` : '';
    if (d.type === 'bar') {
      if (!d.bars.length) return svg;
      const bars = d.bars, top = d.named ? 68 : 46, lw = Math.min(W * 0.36, Math.max(d.named ? width(d.groupLabel, 13, 500) + 4 : 0, ...bars.map(b => width(b.label, 13))) + 4);
      const row = Math.max(24, Math.min(40, (H - top - 12) / bars.length)), th = Math.min(24, row * 0.64);
      const need = Math.max(H, top + row * bars.length + 12);
      svg.setAttribute('height', need); svg.setAttribute('viewBox', `0 0 ${W} ${need}`); bg.setAttribute('height', need);
      const lo = Math.min(0, ...bars.map(b => b.value - (b.e || 0))), hi = Math.max(0, ...bars.map(b => b.value + (b.e || 0))), val = b => J.fmt(b.value);
      const vw = Math.max(...bars.map(b => width(val(b), 12, 500))) + 12, x0 = 14 + lw + 12 + (lo < 0 ? vw : 0), x1 = W - 16 - vw;
      const sx = v => hi === lo ? x0 : x0 + (v - lo) / (hi - lo) * (x1 - x0), z = sx(0);
      if (d.named) {
        el('text', { x: 14, y: 56, fill: p.ink, 'font-size': 13, 'font-weight': 500 }, svg, clip(d.groupLabel, z - 28, 13, 500));
        el('text', { x: z, y: 56, fill: p.ink, 'font-size': 13, 'font-weight': 500 }, svg, clip(d.xLabel, W - z - 14, 13, 500));
      }
      bars.forEach((b, i) => {
        const y = top + i * row, g = el('g', { class: 'mark' }, svg);
        el('rect', { x: 0, y, width: W, height: row, fill: 'transparent' }, g);
        el('text', { x: 14 + lw, y: y + row / 2 + 4.5, 'text-anchor': 'end', fill: p.ink, 'font-size': 13 }, g, clip(b.label, lw, 13));
        el('path', { d: barPath(z, sx(b.value), y + (row - th) / 2, th), fill: p.series[0] }, g);
        if (b.e) { const a = sx(b.value - b.e), c = sx(b.value + b.e), m = y + row / 2; el('path', { d: `M${a} ${m}H${c}M${a} ${m - 4}v8M${c} ${m - 4}v8`, stroke: p.ink, 'stroke-width': 1.5, fill: 'none' }, g); }
        el('text', { x: sx(b.value + (b.value < 0 ? -1 : 1) * (b.e || 0)) + (b.value < 0 ? -7 : 7), y: y + row / 2 + 4, 'text-anchor': b.value < 0 ? 'end' : 'start', fill: p.dim, 'font-size': 12, 'font-weight': 500 }, g, val(b));
        hover(svg, g, b.label, [{ color: p.series[0], value: val(b) + pm(b.e), label: d.xLabel }].concat(d.repeats ? [{ value: J.plural(b.n, 'row'), label: 'behind this bar' }] : []));
      });
      el('path', { d: `M${z} ${top - 4}V${top + row * bars.length + 2}`, stroke: p.axis }, svg);
      return svg;
    }

    /* line, scatter and histogram share a pair of axes */
    let top = 46;
    const names = d.type === 'line' ? d.series.map(s => s.name) : d.groups || [];
    const there = d.type === 'scatter' && new Set(d.points.map(q => q.g));
    if (names.length > 1 || d.grouped) top = legend(svg, names.map((name, i) => ({ name, i, color: colorOf(name, i) })).filter(n => !there || there.has(n.name)), 14, 50, W - 28, p, d.type === 'line') + 12;
    const pts = d.type === 'line' ? d.series.flatMap(s => s.points.filter(q => q.y !== null)) : d.type === 'scatter' ? d.points : d.bins.map(b => ({ x: b.x0, y: b.n }));
    if (!pts.length) { el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: p.dim, 'font-size': 14 }, svg, 'There are no values to draw with these choices.'); return svg; }
    const span = a => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
    let [ylo, yhi] = span(pts.flatMap(q => q.e ? [q.y + q.e, d.log && q.y - q.e <= 0 ? q.y : q.y - q.e] : [q.y])), [xlo, xhi] = d.type === 'hist' ? [d.bins[0].x0, d.bins[d.bins.length - 1].x1] : span(pts.map(q => q.x));
    if (d.type === 'hist') ylo = 0;
    if (d.type === 'line' && !d.log && ylo > 0 && ylo < yhi * 0.6) ylo = 0;
    if (ylo === yhi && !d.log) { const k = Math.abs(ylo) || 1; if (ylo >= 0) ylo = 0; else yhi = 0; if (ylo === yhi) yhi = k; }
    let yt = d.log ? J.logTicks(ylo, yhi) : J.ticks(ylo, yhi, Math.max(3, Math.min(7, (H - top) / 70)));
    if (d.type === 'hist') yt = yt.filter(Number.isInteger);
    ylo = d.log ? Math.min(ylo, yt[0]) : yt[0]; yhi = Math.max(yhi, yt[yt.length - 1]);
    const compact = Math.max(Math.abs(ylo), Math.abs(yhi)) >= 10000, yl = yt.map(v => J.fmtTick(v, compact));
    const L = (d.yLabel ? 40 : 22) + Math.max(...yl.map(s => width(s))), ends = d.type === 'line' && names.length > 1 && names.length <= 4;
    const R = ends ? Math.min(150, Math.max(...names.map(s => width(s, 12, 500))) + 24) : 26;
    const yTop = top + 10, B = H - 52, X0 = L, X1 = W - R;
    if (d.yLabel) el('text', { x: 0, y: 0, transform: `translate(20 ${(yTop + B) / 2}) rotate(-90)`, 'text-anchor': 'middle', fill: p.ink, 'font-size': 13, 'font-weight': 500 }, svg, clip(d.yLabel, B - yTop + 20, 13, 500));
    const time = d.xType === 'date';
    let xt;
    if (time) { if (xlo === xhi) { xlo -= 43200000; xhi += 43200000; } xt = J.timeTicks(xlo, xhi, Math.max(2, Math.floor((X1 - X0) / 95))); }
    else {
      const whole = d.xType === 'year';
      let v = J.ticks(xlo, xhi, Math.max(2, Math.min(9, (X1 - X0) / 85)));
      if (whole) v = v.filter(Number.isInteger);
      if (d.type === 'scatter' || xlo === xhi) { xlo = Math.min(xlo, v[0]); xhi = Math.max(xhi, v[v.length - 1]); }
      if (xlo === xhi) { xlo -= 1; xhi += 1; }
      const big = Math.max(Math.abs(xlo), Math.abs(xhi)) >= 1e6;
      xt = v.filter(x => x >= xlo - 1e-9 && x <= xhi + 1e-9).map(x => ({ x, label: whole ? String(x) : J.fmtTick(x, big) }));
    }
    const sx = v => X0 + (v - xlo) / (xhi - xlo) * (X1 - X0);
    const sy = d.log ? v => B - (Math.log10(v) - Math.log10(ylo)) / (Math.log10(yhi) - Math.log10(ylo)) * (B - yTop) : v => B - (v - ylo) / (yhi - ylo) * (B - yTop);
    yt.forEach((v, i) => { const y = sy(v); el('path', { d: `M${X0} ${y}H${X1}`, stroke: v === 0 || (d.log && !i) ? p.axis : p.grid }, svg); el('text', { x: X0 - 8, y: y + 4, 'text-anchor': 'end', fill: p.dim, 'font-size': 12 }, svg, yl[i]); });
    let edge = -Infinity;
    for (const t of xt) { const x = sx(t.x), w = width(t.label) / 2; if (x - w < edge + 10 || x + w > W - 2) continue; edge = x + w; el('path', { d: `M${x} ${B}v5`, stroke: p.axis }, svg); el('text', { x, y: B + 19, 'text-anchor': 'middle', fill: p.dim, 'font-size': 12 }, svg, t.label); }
    if (ylo !== 0 && !d.log) el('path', { d: `M${X0} ${B}H${X1}`, stroke: p.axis }, svg);
    el('text', { x: (X0 + X1) / 2, y: B + 40, 'text-anchor': 'middle', fill: p.ink, 'font-size': 13, 'font-weight': 500 }, svg, clip(d.xLabel + (time && d.zoned ? ' (UTC)' : ''), X1 - X0, 13, 500));
    const xText = q => q.raw !== undefined && typeof q.raw === 'string' ? q.raw : time ? new Date(q.x).toISOString().replace('.000Z', 'Z') : d.xType === 'year' ? String(q.x) : J.fmt(q.x);

    // Text on the plot keeps a rim of the background, so a line behind it does not cross the letters.
    const over = (at, text) => el('text', { fill: p.ink, 'font-size': 12, stroke: p.surface, 'stroke-width': 4, 'stroke-linejoin': 'round', 'paint-order': 'stroke', 'pointer-events': 'none', ...at }, svg, text);
    const taken = [], hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const equations = [], fits = d.fits || [];
    fits.forEach((fit, i) => {
      const f = x => fit.slope * x + fit.intercept, who = fit.name ? names.indexOf(fit.name) : -1, ink = who < 0 ? p.dim : colorOf(fit.name, who); let path = '', open = false;
      for (let i = 0; i <= 400; i++) { const x = xlo + (xhi - xlo) * i / 400, y = f(x), ok = y >= ylo - (yhi - ylo) * 1e-9 && y <= yhi + (yhi - ylo) * 1e-9 && (!d.log || y > 0); if (ok) path += `${open ? 'L' : 'M'}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`; open = ok; }
      if (path) {
        el('path', { d: path, class: 'fit', fill: 'none', stroke: ink, 'stroke-width': 2, 'stroke-linejoin': 'round', ...(d.type === 'line' ? { 'stroke-dasharray': '6 5' } : {}) }, svg);
        if (fits.length > 1) { const text = clip(`${fit.name}: ${fit.text}`, X1 - X0 - 40, 12, 500), y = yTop + 14 + i * 18; equations.push({ x: X0 + 28, y, text, ink }); taken.push([X0 + 6, y - 12, X0 + 32 + width(text, 12, 500), y + 4]); return; }
        const inside = x => x >= xlo && x <= xhi && f(x) >= ylo && f(x) <= yhi && (!d.log || f(x) > 0);
        const at = [fit.near, ...[0.6, 0.5, 0.4, 0.3, 0.7, 0.2, 0.8].map(k => xlo + (xhi - xlo) * k)].find(x => x !== null && inside(x));
        if (at !== undefined) {
          const left = (fit.slope >= 0) !== fit.below, w = width(fit.text, 13, 500), y = sy(f(at)) + (fit.below ? 20 : -10);
          const x = Math.max(X0 + 4, Math.min(W - 6 - w, sx(at) + (left ? -w - 6 : 6)));
          equations.push({ x, y, text: fit.text }); taken.push([x, y - 12, x + w, y + 4]);
        }
      }
    });
    const equationText = () => { for (const q of equations) { if (q.ink) el('path', { d: `M${q.x - 20} ${q.y - 4}h14`, stroke: q.ink, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, svg); over({ x: q.x, y: q.y, 'font-size': q.ink ? 12 : 13, 'font-weight': 500 }, q.text); } };
    const whisker = (parent, x, q, ink) => { if (!q.e) return; const a = sy(Math.min(yhi, q.y + q.e)), low = q.y - q.e, b = d.log && low <= 0 ? B : sy(low); el('path', { d: `M${x} ${a}V${b}M${x - 4} ${a}h8${d.log && low <= 0 ? '' : `M${x - 4} ${b}h8`}`, stroke: ink, 'stroke-width': 1.5, fill: 'none' }, parent); };
    // Values looked up on the fitted line: from the y axis across to the line, then down to x.
    const lookups = () => { for (const m of d.marks || []) { if (m.x < xlo || m.x > xhi || m.y < ylo || m.y > yhi || (d.log && m.y <= 0)) continue; const x = sx(m.x), y = sy(m.y); el('path', { d: `M${X0} ${y}H${x}V${B}`, stroke: p.ink, 'stroke-width': 1.25, 'stroke-dasharray': '2 4', fill: 'none' }, svg); el('path', { d: shape(3, x, y, 5), fill: p.surface, stroke: p.ink, 'stroke-width': 2 }, svg); const text = +m.x.toPrecision(4) + '', w = width(text, 12, 500), left = x + 8 + w > W - 4; over({ x: left ? x - 8 - w : x + 8, y: B - 7, 'font-weight': 500 }, text); } };

    if (d.type === 'hist') {
      d.bins.forEach(b => {
        const x = sx(b.x0) + 1, w = Math.max(1, sx(b.x1) - sx(b.x0) - 2), y = sy(b.n), h = B - y, g = el('g', { class: 'mark' }, svg), r = Math.min(4, w / 2, h);
        el('rect', { x, y: yTop, width: w, height: B - yTop, fill: 'transparent' }, g);
        if (b.n) el('path', { d: `M${x} ${B}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${B}Z`, fill: p.series[0] }, g);
        hover(svg, g, `${J.fmt(b.x0)} up to ${J.fmt(b.x1)}`, [{ color: p.series[0], value: J.plural(b.n, 'row'), label: '' }]);
      });
      return svg;
    }
    if (d.type === 'scatter') {
      const many = d.points.length > 400, r = many ? 3 : 4.5, g = el('g', {}, svg);
      const gi = new Map(names.map((n, i) => [n, colorOf(n, i)]));
      const place = d.points.map(q => ({ q, x: sx(q.x), y: sy(q.y), i: Math.max(0, names.indexOf(q.g)), c: gi.get(q.g) || p.series[0] }));
      if (!many) for (const o of place) whisker(g, o.x, o.q, o.c);
      for (const o of place) el('path', { d: shape(o.i, o.x, o.y, r), fill: o.c, 'fill-opacity': many ? 0.55 : 0.9, stroke: p.surface, 'stroke-width': many ? 0 : 1.5 }, g);
      equationText(); lookups();
      const dots = place.map(o => [o.x - r - 1, o.y - r - 1, o.x + r + 1, o.y + r + 1]);
      place.forEach((o, i) => {
        if (!o.q.label) return;
        const text = clip(o.q.label, 180, 12), w = width(text), s = o.q.spot, h = /left/.test(s) ? -1 : /right/.test(s) ? 1 : 0, v = /above|top|upper/.test(s) ? -1 : /below|bottom|under|lower/.test(s) ? 1 : 0;
        // The place the file asks for comes first; another side is used only when that one is already occupied.
        for (const [a, b] of [[h, v || (h ? 0 : -1)], [-1, -1], [1, 1], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
          const x = o.x + (a < 0 ? -w - (b ? 5 : 10) : a > 0 ? (b ? 5 : 10) : -w / 2), y = o.y + (b < 0 ? -10 : b > 0 ? 19 : 4), box = [x - 2, y - 11, x + w + 2, y + 3];
          if (box[0] < X0 || box[2] > W - 2 || box[1] < top - 8 || box[3] > B || taken.some(k => hits(k, box)) || dots.some((k, j) => j !== i && hits(k, box))) continue;
          taken.push(box); over({ x, y }, text); return;
        }
      });
      const ring = el('circle', { r: r + 3, fill: 'none', stroke: p.ink, 'stroke-width': 1.5, visibility: 'hidden' }, svg);
      const pad = el('rect', { x: X0, y: yTop - 8, width: X1 - X0 + 8, height: B - yTop + 14, fill: 'transparent' }, svg);
      pad.addEventListener('pointermove', e => {
        const b = svg.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
        let best = null, bd = 26 * 26; for (const o of place) { const k = (o.x - mx) ** 2 + (o.y - my) ** 2; if (k < bd) { bd = k; best = o; } }
        if (!best) { ring.setAttribute('visibility', 'hidden'); tip.hide(); return; }
        ring.setAttribute('cx', best.x); ring.setAttribute('cy', best.y); ring.setAttribute('visibility', 'visible');
        tip.show(e.clientX, e.clientY, best.q.g || `Row ${best.q.row + 1}`, [{ value: J.fmt(best.q.y) + pm(best.q.e), label: d.yLabel }, { value: xText(best.q), label: d.xLabel }]);
      });
      pad.addEventListener('pointerleave', () => { ring.setAttribute('visibility', 'hidden'); tip.hide(); });
      if (pick) pad.addEventListener('click', e => { const b = svg.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top; let best = null, bd = 26 * 26; for (const o of place) { const k = (o.x - mx) ** 2 + (o.y - my) ** 2; if (k < bd) { bd = k; best = o; } } if (best) pick(best.q.row); });
      return svg;
    }

    /* line */
    const xsAll = [...new Set(d.series.flatMap(s => s.points.map(q => q.x)))].sort((a, b) => a - b);
    const last = [];
    d.series.forEach((s, i) => {
      const c = colorOf(s.name, i);
      // Far more points than pixels: keep the first, lowest, highest and last of each pixel column, so peaks survive.
      let q = s.points;
      if (q.length > (X1 - X0) * 4) { const cols = new Map(); for (const o of q) { const k = Math.round(sx(o.x)); let a = cols.get(k); if (!a) cols.set(k, a = [o, o, o, o]); if (o.y !== null) { if (a[1].y === null || o.y < a[1].y) a[1] = o; if (a[2].y === null || o.y > a[2].y) a[2] = o; } a[3] = o; } q = [...cols.values()].flatMap(a => [...new Set(a)].sort((m, n) => m.x - n.x)); }
      let path = '', open = false; const lone = [];
      q.forEach((o, k) => { if (o.y === null) { open = false; return; } path += `${open ? 'L' : 'M'}${sx(o.x).toFixed(1)} ${sy(o.y).toFixed(1)}`; if (!open && (k + 1 >= q.length || q[k + 1].y === null)) lone.push(o); open = true; });
      el('path', { d: path, fill: 'none', stroke: c, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
      const filled = s.points.filter(o => o.y !== null);
      if (filled.length * 6 <= X1 - X0) for (const o of filled) whisker(svg, sx(o.x), o, c);
      for (const o of filled.length * 16 <= X1 - X0 ? filled : lone) el('circle', { cx: sx(o.x), cy: sy(o.y), r: 4, fill: c, stroke: p.surface, 'stroke-width': 2 }, svg);
      const e = filled[filled.length - 1]; if (e) last.push({ name: s.name, y: sy(e.y), x: sx(e.x) });
    });
    if (ends) { last.sort((a, b) => a.y - b.y); if (last.every((o, i) => !i || o.y - last[i - 1].y >= 15)) for (const o of last) el('text', { x: o.x + 10, y: o.y + 4, fill: p.ink, 'font-size': 12, 'font-weight': 500 }, svg, clip(o.name, R - 14, 12, 500)); }
    equationText(); lookups();
    const cross = el('g', { visibility: 'hidden' }, svg), rule = el('path', { stroke: p.dim }, cross), dots = d.series.map((s, i) => el('circle', { r: 5, fill: colorOf(s.name, i), stroke: p.surface, 'stroke-width': 2 }, cross));
    const maps = d.series.map(s => new Map(s.points.map(q => [q.x, q])));
    const pad = el('rect', { x: X0 - 6, y: yTop, width: X1 - X0 + 12, height: B - yTop, fill: 'transparent', tabindex: 0, role: 'img', 'aria-label': d.title + '. Use the left and right arrow keys to read the values.' }, svg);
    let cur = 0;
    const show = (k, cx, cy) => {
      cur = Math.max(0, Math.min(xsAll.length - 1, k)); const x = xsAll[cur], px = sx(x); let any = null;
      rule.setAttribute('d', `M${px} ${yTop}V${B}`); cross.setAttribute('visibility', 'visible');
      const rows = []; d.series.forEach((s, i) => { const q = maps[i].get(x), ok = q && q.y !== null; if (q) any = q; dots[i].setAttribute('visibility', ok ? 'inherit' : 'hidden'); if (ok) { dots[i].setAttribute('cx', px); dots[i].setAttribute('cy', sy(q.y)); rows.push({ color: colorOf(s.name, i), value: J.fmt(q.y) + pm(q.e), label: s.name }); } });
      const b = svg.getBoundingClientRect(); tip.show(cx ?? b.left + px, cy ?? b.top + yTop, `${d.xLabel === J.POSITION ? 'Position' : d.xLabel}: ${xText(any)}`, rows.length ? rows : [{ value: 'No value', label: '' }]);
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.hide(); };
    pad.addEventListener('pointermove', e => {
      const v = xlo + (e.clientX - svg.getBoundingClientRect().left - X0) / (X1 - X0) * (xhi - xlo);
      let a = 0, b = xsAll.length - 1; while (a < b) { const m = (a + b) >> 1; if (xsAll[m] < v) a = m + 1; else b = m; }
      if (a > 0 && v - xsAll[a - 1] < xsAll[a] - v) a--; show(a, e.clientX, e.clientY);
    });
    pad.addEventListener('pointerleave', hide); pad.addEventListener('blur', hide); pad.addEventListener('focus', () => show(cur));
    pad.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); show(cur + (e.key === 'ArrowRight' ? 1 : -1)); } });
    return svg;
  }
  window.Charts = { draw, el, width, clip, tip, palette, PAL, FONT };
})();
