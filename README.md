# JSON Viewer

Drop a JSON file or paste some JSON, and it opens in the view that fits the data: a tree, a table, a chart, a
diagram or clean text. Everything happens on your computer; nothing is uploaded.

**Use it now, or download the Mac app: https://paul-h-kim.com/software/json-viewer**

![JSON Viewer with the source on the left and the same data as a line chart on the right](docs/screenshot.jpg)

The data in the picture and in the built-in examples is made up.

## Views

| View | Opens by itself for | What you can do |
|---|---|---|
| **Tree** | settings files and other mixed data | search names and values, move with the arrow keys, copy a value or its path |
| **Table** | lists of similar records | sort, filter, save as CSV; nested fields become columns such as `location.box` |
| **Chart** | numbers over time, or names with numbers | bars, lines, dots or the spread of values; group, average, log scale; save as PNG or SVG |
| **Diagram** | nested parts, or lists of nodes and links | linked cards, or a network you can drag; save as PNG or SVG |
| **Text** | never by itself | tidy or compact the JSON, sort names, copy or save |

## Charts that describe themselves

When the file says how its chart should look, the chart follows it. The viewer looks around the data points for:

- a title: `title`
- axis labels and units: `axes: {x: {label, units}, y: {...}}`, `x_axis` / `y_axis`, `xlabel` / `ylabel`, or a Plotly `layout`
- a straight line to draw: `best_fit_line`, `trendline`, `regression` or `fit`, with a `slope` and `intercept` or an
  `equation` such as `y = 2.1 x + 0.3`. The viewer draws the line the file states; it does not fit one itself
- where each point's label goes: `label_position`, such as `above right`

A label is only used when it is clear which column it belongs to.

## What it reads

- JSON, and JSON Lines (one value per line)
- JSON that is not quite strict: comments, trailing commas, single quotes, names without quotes, Python's `None` and
  `True`, a Markdown code fence, or `const data = {...};`. It tells you what was not strict, and the Text view gives a
  strict version
- Networks as `nodes` with `links` or `edges`, including Cytoscape and D3 files, or a plain list of links

It keeps names in the order of the file and keeps every digit of whole numbers too long for most programs. When the JSON
is broken it shows the line and character of the mistake, and you can fix it in place.

Decimals are held as ordinary 64-bit numbers, so digits past about the 17th are lost and `1.0` is written as `1`.
Files up to 400 MB are accepted; the largest tested is 23 MB.

## Run it

No packages to install. Any of these:

```bash
python3 build.py                  # packs everything into dist/json-viewer.html, which opens with a double-click
python3 -m jsonviewer.server      # http://localhost:8808, needs Python 3.9 or newer
macos/build_app.sh                # builds JSON Viewer.app, which quits when you close its window (drawing the icon needs Pillow)
```

## Tests

```bash
node tests/test_core.js                 # reading, writing, tables, charts, networks
python3 -m unittest discover -s tests   # the app's server
```

`jsonviewer/web/core.js` holds everything that is not drawing (parser, tables, chart numbers, choice of view) and runs in
Node as it is.

## Licence

MIT, see [LICENSE](LICENSE).
