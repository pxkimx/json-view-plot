// node tests/test_core.js
const assert = require('node:assert/strict'), test = require('node:test');
const J = require('../jsonviewer/web/core.js');
const p = t => J.parse(t).value, err = t => { try { J.parse(t); } catch (e) { return e; } assert.fail('no error for ' + t); };
const plain = v => J.isMap(v) ? Object.fromEntries([...v].map(([k, x]) => [k, plain(x)])) : Array.isArray(v) ? v.map(plain) : v;

test('strict JSON agrees with JSON.parse, and writing it back round-trips', () => {
  const docs = ['{}', '[]', '0', '-0.5e-3', 'true', 'null', '""', '"\\u00e9\\n\\t\\"\\\\\\/ \\ud83d\\ude00"', '[1,2,[3,{"a":[]}]]', '{"a":{"b":[1,null,false]},"c":"x"}', ' \r\n[ 1 , 2 ] '];
  for (const d of docs) { assert.deepEqual(plain(p(d)), JSON.parse(d)); for (const ind of [0, 2, '\t']) assert.equal(J.stringify(p(d), ind), JSON.stringify(JSON.parse(d), null, ind)); }
});
test('random documents round-trip', () => {
  let s = 7; const R = n => (s = (s * 48271) % 2147483647) % n;
  const mk = d => { const k = R(d > 4 ? 5 : 7); return k === 0 ? R(1e6) / 7 : k === 1 ? 'k"\\\n\u2028é' + R(99) : k === 2 ? R(2) === 1 : k === 3 ? null : k === 4 ? -R(1e9) : k === 5 ? Array.from({ length: R(5) }, () => mk(d + 1)) : Object.fromEntries(Array.from({ length: R(5) }, (_, i) => ['x' + i + R(9), mk(d + 1)])); };
  for (let i = 0; i < 500; i++) { const o = mk(0), t = JSON.stringify(o, null, R(3)); assert.deepEqual(plain(p(t)), o); assert.equal(J.stringify(p(t), 2), JSON.stringify(o, null, 2)); }
});
test('file order, long ids and odd names survive', () => {
  assert.equal(J.stringify(p('{"10":1,"2":2,"__proto__":3}'), 0), '{"10":1,"2":2,"__proto__":3}');
  assert.equal(J.stringify(p('[12345678901234567890, 9007199254740993]'), 0), '[12345678901234567890,9007199254740993]');
  assert.match(J.parse('[12345678901234567890]').notes[0], /Every digit is kept/);
});
test('loose input is read and reported', () => {
  const r = J.parse("// c\n{a: 1, 'b': [1,2,], /* x */ \"c\": None,}");
  assert.deepEqual(plain(r.value), { a: 1, b: [1, 2], c: null });
  assert.match(r.notes.join(), /2 comments, 2 trailing commas/);
  assert.deepEqual(plain(p('```json\n{"a":1}\n```')), { a: 1 });
  assert.deepEqual(plain(p('const data = {"a":1};')), { a: 1 });
  assert.deepEqual(plain(p('"{\\"a\\":1}"')), { a: 1 });
  assert.equal(p('"{not json"'), '{not json');
  assert.match(J.parse('{"a":1,"a":2}').notes.join(), /twice/);
  assert.equal(J.stringify(p('[NaN, 1e400]'), 0), '[null,null]');
});
test('JSON Lines', () => {
  const r = J.parse('{"a":1}\n{"a":2}\n\n{"a":3}\n');
  assert.equal(r.format, 'JSON Lines'); assert.equal(r.value.length, 3);
  assert.equal(err('{"a":1}\n{"a":2\n').line, 2);
});
test('mistakes are placed exactly', () => {
  const at = (t, l, c, re) => { const e = err(t); assert.deepEqual([e.line, e.col], [l, c], t + ' → ' + e.message); assert.match(e.message, re); assert.equal(e.excerpt[e.caret] ?? '', t.split('\n')[l - 1][c - 1] ?? ''); };
  at('{"a":1\n "b":2}', 2, 2, /comma is missing/);
  at('{"a" 1}', 1, 6, /colon/);
  at('{"a":"x\n}', 1, 6, /not closed/);
  at('{\n "a":[1,2\n}', 3, 1, /should be a \]/);
  at('{"a":1', 1, 1, /ends before/);
  at('[1,,2]', 1, 4, /extra comma/);
  at('{"a":hello}', 1, 6, /needs quotes/);
  at('{"a":1}}', 1, 8, /nothing for it to close/);
  at('[007]', 1, 2, /start with an extra 0/);
  at('["\\x"]', 1, 3, /escape/);
  at('[1] x'.replace('[1]', '5'), 1, 3, /more text follows/);
  assert.match(err('  ').message, /nothing here/);
  assert.match(err('['.repeat(5000)).message, /nested more/);
  const long = err('["' + 'x'.repeat(300) + '" 5]'); assert.equal(long.excerpt[long.caret], '5');
});
test('tables from every shape', () => {
  const T = t => { const v = p(t); return J.toTable(v); };
  let t = T('[{"a":1,"b":{"c":2,"d":[1]}},{"a":3,"e":"x"}]');
  assert.deepEqual(t.cols.map(c => c.label), ['a', 'b.c', 'b.d', 'e']); assert.deepEqual(t.cellPath(0, 1), [0, 'b', 'c']);
  t = T('[["x","y"],[1,2],[3,4]]'); assert.deepEqual(t.cols.map(c => c.label), ['x', 'y']); assert.equal(t.rows.length, 2); assert.deepEqual(t.cellPath(0, 1), [1, 1]);
  t = T('{"d":["a","b"],"v":[1,2],"title":"q"}'); assert.equal(t.kind, 'columns'); assert.deepEqual(t.rows, [['a', 1], ['b', 2]]); assert.deepEqual(t.cellPath(1, 1), ['v', 1]); assert.match(t.note, /1 other field/);
  t = T('{"u1":{"n":1},"u2":{"n":2}}'); assert.equal(t.kind, 'keyed'); assert.deepEqual(t.cellPath(1, 1), ['u2', 'n']);
  t = T('{"a":1,"b":2}'); assert.equal(t.kind, 'pairs'); assert.deepEqual(t.cellPath(1, 1), ['b']);
  assert.equal(T('{"a":1,"b":[{"c":1}]}'), null);
});
test('column types', () => {
  const types = t => Object.fromEntries(J.toTable(p(t)).cols.map(c => [c.label, c.id ? 'id' : c.type]));
  assert.deepEqual(types('[{"d":"2026-01-02","n":"1.5","z":"007","y":true,"userId":4,"created_at":1700000000,"year":2020},{"d":"2026-02-28T10:00:00Z","n":"2","z":"010","y":false,"userId":5,"created_at":1700000100,"year":2021}]'),
    { d: 'date', n: 'number', z: 'text', y: 'yes/no', userId: 'id', created_at: 'date', year: 'year' });
  assert.ok(Number.isNaN(J.dateMs('2026-02-30'))); assert.equal(J.dateMs('2026-01-01T02:00:00+02:00'), Date.UTC(2026, 0, 1));
});
test('CSV quotes what it must', () => {
  assert.equal(J.toCSV(J.toTable(p('[{"a":"x,\\"y\\"","b":null},{"a":"l1\\nl2","b":[1,2]}]'))), 'a,b\r\n"x,""y""",\r\n"l1\nl2","[1,2]"\r\n');
});
test('the view fits the data', () => {
  const v = t => J.suggest(p(t)).view;
  assert.equal(v('[{"date":"2026-01-01","n":1},{"date":"2026-01-02","n":2},{"date":"2026-01-03","n":4}]'), 'chart');
  assert.equal(v('{"apples":3,"pears":5,"figs":1}'), 'chart');
  assert.equal(v('[3,1,4,1,5]'), 'chart');
  assert.equal(v('[{"id":1,"name":"a","mail":"x"},{"id":2,"name":"b","mail":"y"}]'), 'table');
  assert.equal(v('[{"id":7,"when":"2026-01-01","n":1},{"id":8,"when":"2026-01-02","n":2},{"id":9,"when":"2026-01-03","n":2},{"id":12,"when":"2026-01-04","n":2}]'), 'table');
  assert.equal(v('{"nodes":[{"id":"a"},{"id":"b"}],"links":[{"source":"a","target":"b"}]}'), 'diagram');
  assert.equal(v('{"name":"r","children":[{"name":"x","children":[{"name":"y"}]},{"name":"z"}]}'), 'diagram');
  assert.equal(v('{"name":"app","version":"1","server":{"port":80,"tls":{"on":true}},"tags":["a","b"]}'), 'tree');
  assert.equal(v('5'), 'tree'); assert.equal(v('{}'), 'tree'); assert.equal(v('[]'), 'tree');
});
test('chart numbers', () => {
  const t = J.toTable(p('[{"g":"a","v":1},{"g":"a","v":3},{"g":"b","v":10},{"g":"b","v":null}]'));
  const s = J.suggestChart(t); assert.equal(s.type, 'bar');
  let d = J.chartData(t, s); assert.deepEqual(d.bars, [{ label: 'b', value: 10, n: 1, e: null }, { label: 'a', value: 2, n: 2, e: null }]); assert.equal(d.title, 'Average v by g'); assert.match(d.notes[0], /1 row/);
  d = J.chartData(t, { ...s, agg: 'sum' }); assert.equal(d.bars[1].value, 4);
  const h = J.toTable(p(JSON.stringify(Array.from({ length: 200 }, (_, i) => (i * 37) % 101))));
  d = J.chartData(h, { type: 'hist', x: 1, ys: [1] }); assert.equal(d.bins.reduce((a, b) => a + b.n, 0), 200);
  for (const b of d.bins) assert.equal(b.n, Array.from({ length: 200 }, (_, i) => (i * 37) % 101).filter(v => v >= b.x0 && v < b.x1).length);
  const w = J.toTable(p('[{"t":"2026-01-01","s":"x","y":1},{"t":"2026-01-01","s":"z","y":2},{"t":"2026-01-02","s":"x","y":3},{"t":"2026-01-03","s":"x","y":null},{"t":"2026-01-02","s":"z","y":3}]'));
  d = J.chartData(w, J.suggestChart(w)); assert.deepEqual(d.series.map(q => [q.name, q.points.map(r => r.y)]), [['x', [1, 3, null]], ['z', [2, 3]]]);
});
test('a file that describes its own chart is drawn as it says', () => {
  const chart = o => { const r = p(typeof o === 'string' ? o : JSON.stringify(o)), g = J.suggest(r), t = J.tableAt(r, g.tables[0].path), s = J.suggestChart(t); return { view: g.view, t, s, d: J.chartData(t, s) }; };
  const pts = [{ x: 0, y: 0, label_position: 'above right' }, { x: 1, y: 21, label_position: 'left of' }, { x: 2, y: 40, label_position: 'above' }];
  const cal = { diagram: { title: 'Curve', axes: { x: { label: 'Concentration', units: 'mg/L' }, y: { label: 'Peak area', units: 'counts' } }, points: pts, best_fit_line: { equation: 'y = 20.2 x', slope: { value: 20.2, units: 'u' }, intercept: { value: 0 }, label_position: 'below the line near x = 1.5' } } };
  let c = chart(cal);
  assert.deepEqual([c.view, c.d.type, c.d.title, c.d.xLabel, c.d.yLabel], ['chart', 'scatter', 'Curve', 'Concentration (mg/L)', 'Peak area (counts)']);
  assert.deepEqual(c.d.fits, [{ slope: 20.2, intercept: 0, text: 'y = 20.2 x', below: true, near: 1.5, name: '', range: [0, 2] }]);
  assert.deepEqual(c.d.points.map(q => [q.label, q.spot]), [['(0, 0)', 'above right'], ['(1, 21)', 'left of'], ['(2, 40)', 'above']]);
  // Other columns keep their own names: the file's title and line are not about them.
  const swapped = J.chartData(c.t, { ...c.s, x: 1, ys: [0] }); assert.equal(swapped.title, 'Concentration against Peak area'); assert.deepEqual(swapped.fits, []);
  // Labels written other ways.
  const data = [{ x: 1, y: 5 }, { x: 2, y: 7 }, { x: 3, y: 6 }], labels = o => { const q = chart(o); return [q.view, q.d.type, q.d.xLabel, q.d.yLabel]; };
  assert.deepEqual(labels({ xlabel: 'Time (h)', ylabel: 'OD', data }), ['chart', 'line', 'Time (h)', 'OD']);
  assert.deepEqual(labels({ data, x_axis: { title: 'Time', unit: 'h' }, y_axis: 'OD' }), ['chart', 'line', 'Time (h)', 'OD']);
  assert.deepEqual(labels({ data: [{ x: [1, 2, 3], y: [3, 4, 9] }], layout: { title: { text: 'T' }, xaxis: { title: { text: 'Time' } }, yaxis: { title: 'OD' } } }), ['chart', 'line', 'Time', 'OD']);
  assert.deepEqual(labels({ title: 'T', xLabel: 'Time', yLabel: 'OD', x: [1, 2, 3], y: [3, 4, 9] }), ['chart', 'line', 'Time', 'OD']);
  assert.deepEqual(labels({ xlabel: 'Time', ylabel: 'OD', data: [[1, 3], [2, 4], [3, 9]] }), ['chart', 'line', 'Time', 'OD']);
  assert.deepEqual(labels({ xlabel: 'Dose', ylabel: 'Response', data: [{ response: 3, dose: 1 }, { response: 4, dose: 2 }, { response: 9, dose: 3 }] }), ['chart', 'line', 'Dose', 'Response']);
  c = chart({ xlabel: 'Strain', ylabel: 'Yield (g)', data: [{ x: 'b', y: 1 }, { x: 'a', y: 5 }] }); assert.deepEqual([c.d.type, c.d.groupLabel, c.d.xLabel, c.d.bars.map(b => b.label)], ['bar', 'Strain', 'Yield (g)', ['b', 'a']]);
  // A label is never put on a column it may not belong to.
  c = J.tableAt(p('{"xlabel":"Time","ylabel":"OD","data":[{"a":1,"b":2,"c":3},{"a":2,"b":2,"c":4}]}'), ['data']); assert.equal(c.spec, undefined); assert.ok(c.cols.every(k => !k.shown));
  // Lines: read from the equation when needed, never guessed.
  const fit = f => { const q = J.tableAt(p(JSON.stringify({ data, fit: f })), ['data']).spec; return q && q.fit && [q.fit.slope, q.fit.intercept]; };
  assert.deepEqual(fit({ equation: 'y = -1.5e2x + 3' }), [-150, 3]); assert.deepEqual(fit({ equation: 'y = 2·x − 0.5' }), [2, -0.5]); assert.deepEqual(fit({ slope: 2, intercept: 1 }), [2, 1]);
  assert.equal(fit({ equation: 'y = 2x^2 + 3x' }), undefined); assert.equal(fit({ slope: 2 }), undefined); assert.equal(fit({ equation: 'y = 2 ln(x)' }), undefined);
  // A small chart inside a larger file does not take over the view.
  assert.equal(J.suggest(p(JSON.stringify({ main: Array.from({ length: 50 }, (_, i) => ({ id: i, name: 'n' + i, note: 'm' + i })), c: { xlabel: 'a', ylabel: 'b', data } }))).view, 'table');
});
const open = (o, name) => { const r = J.read(typeof o === 'string' ? o : JSON.stringify(o), name), g = J.suggest(r.value), b = g.tables[0], t = b && J.tableAt(r.value, b.path, b.all), s = t && J.suggestChart(t); return { r, g, b, t, s, d: s && J.chartData(t, s) }; };
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
test('several data sets are drawn together', () => {
  const A = [[0, 1], [1, 2], [2, 4]], B = [[0, 1], [1, 3], [2, 9]], xy = a => a.map(([x, y]) => ({ x, y })), col = (a, i) => a.map(r => r[i]);
  const shapes = {
    records: { title: 'Growth', xlabel: 'h', ylabel: 'OD', series: [{ name: 'A', points: xy(A) }, { name: 'B', points: xy(B) }] },
    plotly: { data: [{ name: 'A', x: col(A, 0), y: col(A, 1) }, { name: 'B', x: col(B, 0), y: col(B, 1) }], layout: { xaxis: { title: 'h' }, yaxis: { title: 'OD' } } },
    map: { xlabel: 'h', ylabel: 'OD', A: xy(A), B: xy(B) },
    pairs: { xlabel: 'h', ylabel: 'OD', sets: [{ name: 'A', data: A }, { name: 'B', data: B }] },
    chartjs: { xlabel: 'h', ylabel: 'OD', labels: [0, 1, 2], datasets: [{ label: 'A', data: col(A, 1) }, { label: 'B', data: col(B, 1) }] },
  };
  for (const [k, o] of Object.entries(shapes)) {
    const c = open(o); assert.deepEqual([c.g.view, c.b.all, c.d.type, c.d.xLabel, c.d.yLabel], ['chart', true, 'line', 'h', 'OD'], k);
    assert.deepEqual(c.d.series.map(q => [q.name, q.points.map(z => z.y)]), [['A', [1, 2, 4]], ['B', [1, 3, 9]]], k);
    const last = c.t.rows.length - 1, y = c.s.ys[0]; assert.equal(J.get(c.r.value, c.t.cellPath(last, y)), 9, k); assert.equal(J.get(c.r.value, c.t.cellPath(last, c.s.x)), 2, k); assert.ok(J.get(c.r.value, c.t.rowPath(last)) !== undefined, k);
  }
  const own = open({ series: [{ name: 'A', points: xy(A), fit: { slope: 2, intercept: 1 } }, { name: 'B', points: xy(B), fit: { equation: 'y = 4x' } }] }); assert.deepEqual(own.d.fits.map(f => [f.name, f.slope, f.intercept]), [['A', 2, 1], ['B', 4, 0]]);
  // Orders with items, people with tags and vectors are not data sets of one chart.
  assert.notEqual(open([{ id: 1, items: [{ price: 1, qty: 2 }, { price: 3, qty: 4 }] }, { id: 2, items: [{ price: 5, qty: 1 }, { price: 3, qty: 1 }] }]).g.view, 'chart');
  assert.equal(open([{ name: 'a', tags: [1, 2] }, { name: 'b', tags: [3, 4] }]).g.view, 'table');
});
test('CSV and spreadsheet cells', () => {
  const T = (t, n) => { const r = J.read(t, n); return { rows: r.value.map(m => Object.fromEntries(m)), notes: r.notes.join(' '), format: r.format }; };
  let c = T('a,b\n1,2\n3,4'); assert.deepEqual(c.rows, [{ a: 1, b: 2 }, { a: 3, b: 4 }]); assert.equal(c.format, 'CSV');
  assert.deepEqual(T('name\tdose\r\nA\t1\r\nB\t\r\n').rows, [{ name: 'A', dose: 1 }, { name: 'B', dose: null }]);
  assert.deepEqual(T('x,y\n"a, ""b""\nc",1\nd,2', 'f.csv').rows, [{ x: 'a, "b"\nc', y: 1 }, { x: 'd', y: 2 }]);
  c = T('x;y\n1,5;0,25\n2,5;3', 'f.csv'); assert.deepEqual(c.rows, [{ x: 1.5, y: 0.25 }, { x: 2.5, y: 3 }]); assert.match(c.notes, /decimal points: “1,5” is 1.5/);
  c = T('dose\tarea\n1\t12,000\n2\t1,250,000'); assert.deepEqual(c.rows.map(r => r.area), [12000, 1250000]); assert.match(c.notes, /thousands/);
  c = T('plate,code,n\nA,007,1\nB,012,NA', 'f.csv'); assert.deepEqual(c.rows, [{ plate: 'A', code: '007', n: 1 }, { plate: 'B', code: '012', n: null }]); assert.match(c.notes, /“NA” among numbers is read as empty/);
  assert.deepEqual(T('gene,2020,2021\na,1,2\nb,3,4', 'f.csv').rows[0], { gene: 'a', 2020: 1, 2021: 2 });
  c = T('A,1\nB,2', 'f.csv'); assert.deepEqual(c.rows, [{ 'Column 1': 'A', 'Column 2': 1 }, { 'Column 1': 'B', 'Column 2': 2 }]); assert.match(c.notes, /No column names/);
  assert.deepEqual(T('5,6\n7,8').rows, [{ 'Column 1': 5, 'Column 2': 6 }, { 'Column 1': 7, 'Column 2': 8 }]);
  c = T('Plate reader export\n\nwell,od,od\nA1,0.5,1\nA2,0.7,2', 'f.csv'); assert.deepEqual(c.rows[0], { well: 'A1', od: 0.5, 'od (2)': 1 }); assert.match(c.notes, /1 line above the table was left out/);
  assert.equal(J.read('id,n\n12345678901234567890,1\n12345678901234567891,2').value[0].get('id'), 12345678901234567890n);
  assert.deepEqual(T('a,ok\n1,TRUE\n2,false').rows.map(r => r.ok), [true, false]);
  assert.throws(() => J.read('a,b\n"x,1', 'f.csv'), /not closed/);
  // Broken JSON keeps its own message; JSON in a .txt stays JSON.
  for (const t of ['{"a": 1,\n"b": 2,,\n"c": 3}', '"a": 1,\n"b": 2,', 'hello', 'one, two']) assert.throws(() => J.read(t), J.JsonError);
  assert.equal(J.read('[1,2]', 'x.txt').format, 'JSON');
  const o = open('conc,area_mean,area_sd\n1,10,1\n2,21,2\n4,39,2', 'cal.csv'); assert.deepEqual([o.g.view, o.d.type, o.d.series.length, o.d.series[0].points.map(q => q.e)], ['chart', 'line', 1, [1, 2, 2]]);
});
// numpy.polyfit on the same points (1/x: w = sqrt(1/x)), 2026-12-27
const FITS = [['line', 1.9850709083940206, 0.2856266768877056, 0.9997891157807879], ['zero', 1.9933663366336631, 0, 0.999748127234937], ['inv', 1.9990976975731178, 0.07990043559427608, 0.9996265033878107]];
test('fits agree with numpy', () => {
  const pts = [[1, 2.1], [2, 3.9], [5, 10.4], [10, 19.8], [20, 41], [50, 99.2]].map(([x, y]) => ({ x, y }));
  for (const [k, m, b, r] of FITS) { const f = J.leastSquares(pts, k); near(f.slope, m); near(f.intercept, b); near(f.r2, r); }
  assert.equal(J.leastSquares([{ x: 1, y: 2 }, { x: 1, y: 3 }]), null); assert.equal(J.leastSquares([{ x: 0, y: 1 }, ...pts], 'inv').skipped, 1);
  const c = open({ xlabel: 'c', ylabel: 'a', data: pts }), d = J.chartData(c.t, { ...c.s, fit: 'line' }); near(d.fits[0].slope, FITS[0][1]); assert.match(d.notes.join(), /6 rows/);
  const u = J.readX(d.fits[0], 41); near(u.x, (41 - FITS[0][2]) / FITS[0][1]); assert.equal(u.inside, true); assert.equal(J.readX(d.fits[0], 500).inside, false);
});
test('error bars', () => {
  const reps = open([{ dose: 1, y: 1 }, { dose: 1, y: 2 }, { dose: 1, y: 4 }, { dose: 2, y: 5 }, { dose: 2, y: 7 }, { dose: 3, y: 9 }]); assert.equal(reps.d.series[0].points[0].e, null);
  let d = J.chartData(reps.t, { ...reps.s, err: 'sd' }); near(d.series[0].points[0].e, 1.5275252316519465); assert.equal(d.series[0].points[2].e, null);
  d = J.chartData(reps.t, { ...reps.s, err: 'sem' }); near(d.series[0].points[0].e, 0.8819171036881968);
  const of = (o, y) => { const t = J.toTable(p(JSON.stringify(o))), j = n => t.cols.findIndex(c => c.label === n), e = J.errorOf(t, j(y)); return e < 0 ? null : t.cols[e].label; };
  assert.equal(of([{ x: 1, y: 5, sd: 0.3 }, { x: 2, y: 7, sd: 0.4 }], 'y'), 'sd');
  const two = [{ hour: 1, od_mean: 5, od_sd: 0.3, ph_mean: 7, ph_sd: 1 }, { hour: 2, od_mean: 6, od_sd: 0.3, ph_mean: 7, ph_sd: 1 }]; assert.equal(of(two, 'ph_mean'), 'ph_sd'); assert.equal(of(two, 'od_mean'), 'od_sd');
  assert.equal(of([{ hour: 1, a: 5, b: 3, sd: 1 }, { hour: 2, a: 5, b: 3, sd: 1 }], 'a'), null);
});
test('ticks', () => {
  assert.deepEqual(J.ticks(0, 97), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(J.logTicks(1, 1000), [1, 10, 100, 1000]);
  const y = J.timeTicks(Date.UTC(2020, 0, 1), Date.UTC(2026, 0, 1)); assert.deepEqual(y.map(t => t.label), ['2020', '2021', '2022', '2023', '2024', '2025', '2026'].filter((_, i) => y.length === 7 || i % 2 === 0));
  assert.ok(J.timeTicks(Date.UTC(1900, 0, 1), Date.UTC(2026, 0, 1)).length <= 8);
});
test('networks: Cytoscape, D3 positions, plain edge list', () => {
  let n = J.findNetwork(p('{"elements":{"nodes":[{"data":{"id":"a","label":"A"}}],"edges":[{"data":{"source":"a","target":"b"}}]}}'));
  assert.deepEqual(n.nodes.map(x => x.label), ['A', 'b']);
  n = J.findNetwork(p('{"nodes":[{"name":"x"},{"name":"y"}],"links":[{"source":0,"target":1}]}')); assert.deepEqual([n.nodes.length, n.links[0].s, n.links[0].t], [2, 0, 1]);
  assert.equal(J.findNetwork(p('[{"from":"a","to":"b"},{"from":"b","to":"c"}]')).nodes.length, 3);
});
test('search finds names and values', () => {
  const r = J.search(p('{"Alpha":{"x":"beta"},"b":[1,"ALPHA"]}'), 'alpha'); assert.deepEqual(r.hits, [['Alpha'], ['b', 1]]);
});
test('filters by number', () => {
  const t = J.toTable(p('[{"id":12345678901234567890,"v":1,"s":"2"},{"id":12345678901234567891,"v":2.5,"s":"10"},{"id":12345678901234567892,"v":null,"s":"3"},{"id":12345678901234567893,"v":1250,"s":"4"}]'));
  const keep = (label, from, to) => J.filterRows(t, [{ j: t.cols.findIndex(c => c.label === label), from, to }]).keep;
  assert.deepEqual(keep('v', '2.5', ''), [1, 3]); assert.deepEqual(keep('v', '1', '2.5'), [0, 1]); assert.deepEqual(keep('v', '', '1,250'), [0, 1, 3]); assert.deepEqual(keep('v', '2,5', '1e3'), [1]);
  assert.deepEqual(keep('s', '3', '10'), [1, 2, 3]); assert.deepEqual(keep('id', '12345678901234567891', '12345678901234567892'), [1, 2]);
  assert.equal(J.filterRows(t, [{ j: 1, from: '0', to: '' }]).blank, 1); assert.equal(keep('v', '', ''), null); assert.equal(keep('v', 'abc', ''), null);
  assert.equal(J.bounds(t.cols[1], { from: 'abc' }).badFrom, true); assert.equal(J.bounds(t.cols[1], { from: '5', to: '2' }).turned, true); assert.deepEqual(keep('v', '5', '2'), []);
  const two = J.filterRows(t, [{ j: 1, from: '1' }, { j: 2, from: '4' }]).keep, u = J.subset(t, two); assert.deepEqual(two, [1, 3]); assert.deepEqual(u.cellPath(1, 1), [3, 'v']); assert.deepEqual(u.rowPath(0), [1]);
});
test('filters by date', () => {
  const t = J.toTable(p('[{"date":"2026-11-03"},{"date":"2026-11-04T23:59:59.500Z"},{"date":"2026-11-05T00:30:00+02:00"},{"date":"2026-12-01"},{"date":null}]')), keep = (from, to) => J.filterRows(t, [{ j: 0, from, to }]).keep;
  assert.equal(t.cols[0].type, 'date'); assert.deepEqual(keep('2026-11-04', '2026-11-04'), [1, 2]); assert.deepEqual(keep('', '2026-11-03'), [0]); assert.deepEqual(keep('2026-11-04T22:31', ''), [1, 3]); assert.deepEqual(keep('2026-11', '2026-11'), [0, 1, 2]);
  assert.deepEqual(keep('2026-02-31', ''), null); const e = J.extent(t, 0); assert.equal(e.lo, Date.UTC(2026, 10, 3)); assert.ok(e.timed && e.zoned);
  const s = J.toTable(p('[{"created":1764547200,"v":1},{"created":1764633600,"v":2}]')); assert.deepEqual(J.filterRows(s, [{ j: 0, from: '2025-12-02' }]).keep, [1]);
});
test('a filtered chart keeps the colours of its groups and fits only the rows left', () => {
  const rows = []; for (const [g, m] of [['a', 1], ['b', 2], ['c', 3]]) for (let x = 1; x <= 5; x++) rows.push({ x, g, y: g === 'a' ? 100 + x : m * x + (x === 5 ? 50 : 0) });
  const t = J.toTable(p(JSON.stringify(rows))), some = J.subset(t, J.filterRows(t, [{ j: 0, to: '4' }, { j: 2, to: '99' }]).keep), base = { x: 0, ys: [2], split: 1, agg: 'mean', sort: 'value', log: false };
  const d = J.chartData(some, { ...base, type: 'line' }); assert.deepEqual(d.series.map(s => [s.name, s.slot]), [['b', 1], ['c', 2]]);
  const f = J.chartData(some, { ...base, type: 'scatter', fit: 'line' }).fits; assert.deepEqual(f.map(q => [q.name, +q.slope.toFixed(9), +q.intercept.toFixed(9)]), [['b', 2, 0], ['c', 3, 0]]);
});
const D = (a, b, o) => J.diff(p(JSON.stringify(a)), p(JSON.stringify(b)), o), say = r => r.items.map(e => `${e.kind[0]} ${J.placeText(e.where)}`);
test('comparing: objects', () => {
  let r = D({ a: 1, b: { c: 'x', d: null }, e: [] }, { b: { d: null, c: 'x' }, e: [], a: 1 }); assert.deepEqual([r.items.length, r.same], [0, 4]);
  r = D({ a: 1, b: { c: 'x' }, gone: true }, { a: 1.5, b: { c: 'x', n: 2 } }); assert.deepEqual(say(r), ['c a', 's b.n', 'f gone']); assert.deepEqual([r.changed, r.first, r.second, r.same], [1, 1, 1, 1]);
  assert.deepEqual(say(D({ a: 5 }, { a: '5' })), ['c a']); assert.deepEqual(say(D({ a: [] }, { a: {} })), ['c a']); assert.deepEqual(say(D([1], { a: 1 })), ['c Whole file']); assert.deepEqual(say(D({ a: null }, {})), ['f a']);
  assert.equal(J.diff(p('{"id":12345678901234567890}'), p('{"id":12345678901234567891}')).changed, 1);
});
test('comparing: records are matched by what names them', () => {
  const row = (id, v) => ({ id, name: 'n' + id, v }), a = [row(1, 5), row(2, 6), row(3, 7)];
  let r = D(a, [row(1, 5), row(9, 1), row(2, 6.5), row(3, 7)]); assert.deepEqual(say(r), ['s [id 9]', 'c [id 2].v']); assert.deepEqual(r.items[1].a, [1, 'v']); assert.deepEqual(r.items[1].b, [2, 'v']); assert.deepEqual(r.matched[0].by, ['id']);
  r = D(a, [a[2], a[0], a[1]]); assert.equal(r.items.length, 0); assert.ok(r.moved > 0);
  r = D(a, [a[2], a[0], a[1]], { by: 'order' }); assert.equal(r.changed, 9); assert.deepEqual(D(a, a, { by: 'name' }).matched[0].by, ['name']); assert.deepEqual(r.fields, ['id', 'name', 'v']);
  const g = []; for (const s of ['A', 'B']) for (let h = 0; h < 4; h++) g.push({ hour: h, strain: s, od: h / 7 });
  const g2 = g.filter((_, i) => i !== 2).map(x => ({ ...x })); g2[4].od = 9; r = D(g, g2); assert.deepEqual(r.matched[0].by, ['strain', 'hour']); assert.deepEqual(say(r), ['f [strain A, hour 2]', 'c [strain B, hour 1].od']);
  const csv = J.read('conc,area\n1,10\n2,20\n', 'a.csv').value; assert.equal(J.diff(csv, p('[{"area":10,"conc":1},{"conc":2,"area":20}]')).items.length, 0);
});
test('comparing: plain lists and tolerance', () => {
  assert.deepEqual(say(D([1, 2, 3, 4], [1, 3, 4, 5])), ['f [1]', 's [3]']); assert.deepEqual(say(D(['a', 'b', 'c'], ['a', 'x', 'c'])), ['c [1]']);
  assert.deepEqual(say(D([{ t: 'a b', v: [1, 2] }, { q: 1, w: 2 }], [{ z: 0 }, { t: 'a b', v: [1, 3] }, { q: 1, w: 2 }], { by: 'zzz' })), ['s [0]', 'c [0].v[1]']);
  let r = D({ a: 1, b: 2 }, { a: 1.1, b: 2.2 }, { within: 0.1 }); assert.deepEqual(say(r), ['c b']); assert.equal(r.close, 1);
  assert.deepEqual(J.change(4, 5), { by: 1, part: 0.25 }); assert.deepEqual(J.change(0, 5), { by: 5, part: null }); assert.deepEqual(J.change(0.3, 0.1), { by: -0.2, part: -0.2 / 0.3 }); assert.equal(J.change('4', 5), null);
  assert.equal(J.diffCSV(D({ a: 4, b: 'x,y' }, { a: 5 }).items, 'one.json', 'two.json'), 'place,what,one.json,two.json,difference,percent\r\na,changed,4,5,1,25\r\nb,only in one.json,"x,y",,,\r\n');
});
test('comparing: every item of random edited lists is accounted for, and the differences rebuild the second list', () => {
  let s = 11; const R = n => (s = (s * 48271) % 2147483647) % n;
  for (let k = 0; k < 3000; k++) {
    const mk = () => k % 3 === 0 ? R(6) : k % 3 === 1 ? { id: R(1e9), v: R(4) } : { u: R(3), w: [R(3), R(3)] }, a = Array.from({ length: R(12) }, mk), b = a.map(x => JSON.parse(JSON.stringify(x)));
    for (let e = R(5); e > 0; e--) { const at = R(b.length + 1), op = R(3); if (op === 0) b.splice(at, 0, mk()); else if (op === 1) b.splice(at, 1); else if (b[at] !== undefined) b[at] = typeof b[at] === 'number' ? R(6) : { ...b[at], v: 'new' }; }
    const r = D(a, b, { by: ['', 'order'][R(2)] });
    const back = JSON.parse(JSON.stringify(a)), drop = new Set(), ins = [], home = new Map(); let fits = true;
    const set = (path, y) => { let o = back; for (const q of path.slice(0, -1)) o = o[q]; if (path.length) o[path[path.length - 1]] = plain(y); else fits = false; };
    if (JSON.stringify(a) === JSON.stringify(b)) assert.equal(r.items.length, 0);
    for (const e of r.items) { const top = e.where[0]; if (!top) { fits = false; continue; } if (e.where.length === 1 && e.kind === 'first') drop.add(e.a[0]); else if (e.where.length === 1 && e.kind === 'second') ins.push([e.b[0], plain(e.y)]); else if (e.kind === 'changed') set(e.a, e.y); else if (e.kind === 'second') { if (e.where.length === 2) back[top.i][e.where[1]] = plain(e.y); else fits = false; } else if (e.where.length === 2) delete back[top.i][e.where[1]]; else fits = false; }
    if (!fits) continue;
    const res = back.filter((_, i) => !drop.has(i)); ins.sort((p, q) => p[0] - q[0]).forEach(([j, v]) => res.splice(j, 0, v));
    if (!r.moved) assert.deepEqual(res, b, JSON.stringify([a, b]));
  }
});
test('comparing long lists stays quick', () => {
  const big = Array.from({ length: 100000 }, (_, i) => ({ id: i, v: i % 97, s: 'item ' + i })), other = big.filter((_, i) => i % 1000).map(r => r.id % 5000 === 1 ? { ...r, v: -1 } : r);
  let a = Date.now(), r = J.diff(p(JSON.stringify(big)), p(JSON.stringify(other))); const keyed = Date.now() - a; assert.deepEqual([r.first, r.changed, r.second], [100, 20, 0]);
  a = Date.now(); r = D(big.map(x => x.s), other.map(x => x.s)); const plainMs = Date.now() - a; assert.deepEqual([r.first, r.changed, r.second], [100, 0, 0]);
  console.log(`# 100,000 rows compared in ${keyed} ms by id, ${plainMs} ms without`); assert.ok(keyed + plainMs < 15000);
});
test('a 20 MB file opens in reasonable time', () => {
  const row = i => `{"id":${i},"name":"item ${i}","value":${i / 7},"tags":["a","b"]}`;
  const t = '[' + Array.from({ length: 300000 }, (_, i) => row(i)).join(',') + ']';
  const a = Date.now(), v = p(t), b = Date.now(); J.suggest(v); const c = Date.now();
  console.log(`# ${(t.length / 1e6).toFixed(1)} MB: read ${b - a} ms, choose view ${c - b} ms`); assert.ok(c - a < 15000);
});
