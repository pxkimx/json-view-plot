/* Runs before the page is drawn, so a remembered dark look never flashes light first.
   Toolbox Launcher can hand over its own choice, by address (?appearance=dark) or by message. */
(function () {
  const root = document.documentElement, ok = t => t === 'light' || t === 'dark';
  window.setTheme = t => { if (!ok(t)) return; root.dataset.theme = t; try { localStorage.setItem('json-viewer-theme', t); } catch (e) { /* not remembered */ } dispatchEvent(new Event('themechange')); };
  let t = new URLSearchParams(location.search).get('appearance');
  if (ok(t)) return window.setTheme(t);
  try { t = localStorage.getItem('json-viewer-theme'); if (ok(t)) root.dataset.theme = t; } catch (e) { /* storage is off: keep the default */ }
})();
addEventListener('message', e => { const m = e.data; if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(e.origin) && m && m.type === 'toolbox-appearance') window.setTheme(m.appearance); });
