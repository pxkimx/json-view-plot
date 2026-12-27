/* The backdrop: a data tree that keeps branching across the window, with values travelling along its links. */
(function () {
  const cv = document.getElementById('bg'), g = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const GLYPH = ['{ }', '[ ]', '" "', '1.5', 'true', 'null', ':', '42'];
  let W, H, nodes, links, t0 = performance.now(), last = 0;
  function build() {
    const r = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; g.setTransform(r, 0, 0, r, 0, 0);
    nodes = []; links = [];
    const cols = Math.max(4, Math.round(W / 190));
    let prev = [];
    for (let c = 0; c <= cols; c++) {
      const count = Math.min(9, 1 + Math.floor(c * 1.3)), row = [];
      for (let i = 0; i < count; i++) {
        const n = { x: -30 + c * (W + 60) / cols + Math.random() * 40, y: H * (i + 0.5) / count + (Math.random() - 0.5) * 60, p: Math.random() * 7, d: c, s: GLYPH[Math.floor(Math.random() * GLYPH.length)] };
        nodes.push(n); row.push(n);
        if (prev.length) links.push({ a: prev[Math.floor(i * prev.length / count)], b: n, k: Math.random(), v: 0.05 + Math.random() * 0.08 });
      }
      prev = row;
    }
  }
  const at = (n, t) => [n.x + Math.sin(t / 2600 + n.p) * 9, n.y + Math.cos(t / 3100 + n.p * 2) * 11];
  function draw(now) {
    const t = still.matches ? 9000 : now - t0;
    const dark = document.documentElement.dataset.theme === 'dark';
    const ink = dark ? '110,214,196' : '11,111,99';
    g.clearRect(0, 0, W, H);
    for (const l of links) {
      const grow = Math.min(1, Math.max(0, (t - l.a.d * 420) / 900)); if (!grow) continue;
      const [x1, y1] = at(l.a, t), [x2, y2] = at(l.b, t), mx = (x1 + x2) / 2;
      const q = (u) => { const w = 1 - u; return [w * w * w * x1 + 3 * w * w * u * mx + 3 * w * u * u * mx + u * u * u * x2, w * w * w * y1 + 3 * w * w * u * y1 + 3 * w * u * u * y2 + u * u * u * y2]; };
      g.strokeStyle = `rgba(${ink},${dark ? 0.17 : 0.15})`; g.lineWidth = 1; g.beginPath(); g.moveTo(x1, y1);
      for (let s = 1; s <= 18; s++) { const [x, y] = q(grow * s / 18); g.lineTo(x, y); }
      g.stroke();
      if (grow === 1 && !still.matches) {
        const u = (l.k + t / 1000 * l.v) % 1, [x, y] = q(u);
        g.fillStyle = dark ? `rgba(255,198,92,${0.55 * Math.sin(u * Math.PI)})` : `rgba(214,120,10,${0.5 * Math.sin(u * Math.PI)})`; g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill();
      }
    }
    g.font = '11px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const n of nodes) {
      const a = Math.min(1, Math.max(0, (t - n.d * 420 - 500) / 600)); if (!a) continue;
      const [x, y] = at(n, t); g.fillStyle = `rgba(${ink},${a * (dark ? 0.5 : 0.42)})`; g.fillText(n.s, x, y - 10); g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill();
    }
  }
  function loop(now) { if (!document.hidden && now - last > 33) { last = now; draw(now); } if (!still.matches) requestAnimationFrame(loop); }
  build(); requestAnimationFrame(loop);
  addEventListener('resize', () => { build(); draw(performance.now()); });
  new MutationObserver(() => draw(performance.now())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
})();
