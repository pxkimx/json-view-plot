/* Made-up example data, one for each kind of view. */
(function () {
  const round = (x, d) => +x.toFixed(d);
  const growth = [];
  [['Strain A', 0.62, 1.9], ['Strain B', 0.45, 1.5], ['Strain C', 0.3, 1.1]].forEach(([strain, r, top]) => {
    for (let h = 0; h <= 16; h++) growth.push({ hour: h, strain, od600: round(top / (1 + Math.exp(-r * (h - 8))) + 0.02 * Math.sin(h * 2.3 + top), 3) });
  });
  const samples = Array.from({ length: 24 }, (_, i) => ({
    id: 1001 + i, name: `Sample ${String(i + 1).padStart(2, '0')}`, status: ['ready', 'ready', 'running', 'failed'][(i * 7) % 4],
    collected: `2026-11-${String(3 + (i % 20)).padStart(2, '0')}`, volume_ul: 50 + (i * 13) % 45, location: { freezer: 'ABC'[i % 3], box: 1 + (i % 6) }, tags: i % 3 ? ['pilot'] : ['pilot', 'repeat'],
  }));
  const settings = {
    name: 'plate-reader', version: '2.4.1', debug: false,
    instrument: { port: '/dev/tty.usb1', timeout_s: 30, retries: 3, lamp: { warmup_s: 120, last_changed: '2026-08-14' } },
    protocols: [{ name: 'Absorbance', wavelengths_nm: [450, 600], shake: true }, { name: 'Fluorescence', excitation_nm: 485, emission_nm: 528, gain: 'auto' }],
    users: { admin: ['maria'], guests: [] }, notify: null,
  };
  const steps = ['Thaw cells', 'Expand', 'Count', 'Freeze backup', 'Plate', 'Treat', 'Control', 'Stain', 'Image', 'Analyse'];
  const workflow = { directed: true, nodes: steps.map((label, i) => ({ id: i + 1, label, type: i < 4 ? 'culture' : i < 7 ? 'treatment' : 'readout' })),
    links: [[1, 2], [2, 3], [3, 4], [3, 5], [5, 6], [5, 7], [6, 8], [7, 8], [8, 9], [9, 10]].map(([source, target]) => ({ source, target })) };
  const lines = [['info', 'Run started', 12], ['info', 'Plate loaded', 840], ['warn', 'Lamp still warming up', 2210], ['info', 'Reading wells', 4105], ['error', 'Well C7 out of range', 390], ['info', 'Run finished', 95]]
    .map(([level, message, ms], i) => JSON.stringify({ time: `2026-12-01T09:${String(12 + i * 3).padStart(2, '0')}:00Z`, level, message, duration_ms: ms })).join('\n');
  const wave = [0.9, -0.4, 0.6, -1.1, 0.5, -0.7, 0.8], cal = ['concentration_ug_ml,peak_area_mean,peak_area_sd'].concat([0.5, 1, 2, 5, 10, 20, 50].map((c, i) => [c, Math.round(4180 * c + 310 + wave[i] * (90 + 38 * c)), Math.round(120 + 95 * c)].join(','))).join('\n');
  const later = samples.filter(s => s.id !== 1005).map(s => s.id === 1003 ? { ...s, status: 'ready', volume_ul: s.volume_ul - 12.5 } : s.id === 1010 ? { ...s, location: { ...s.location, box: 6 } } : s.id === 1016 ? { ...s, note: 'thawed once' } : s);
  later.splice(2, 0, { ...samples[0], id: 1025, name: 'Sample 25', collected: '2026-11-24', volume_ul: 75 });
  window.SAMPLES = [
    { name: 'Growth curves', file: 'growth-curves.json', text: JSON.stringify(growth, null, 2) },
    { name: 'Calibration in CSV', file: 'calibration.csv', text: cal },
    { name: 'Sample list', file: 'samples.json', text: JSON.stringify({ project: 'Pilot', samples }, null, 2) },
    { name: 'Two versions to compare', file: 'samples-monday.json', text: JSON.stringify({ project: 'Pilot', samples }, null, 2), with: { file: 'samples-friday.json', text: JSON.stringify({ project: 'Pilot', samples: later }, null, 2) } },
    { name: 'Settings file', file: 'settings.json', text: JSON.stringify(settings, null, 2) },
    { name: 'Workflow network', file: 'workflow.json', text: JSON.stringify(workflow, null, 2) },
    { name: 'Log in JSON Lines', file: 'run-log.jsonl', text: lines },
  ];
})();
