# JSON View & Plot

Drop a JSON or CSV file, or paste JSON or spreadsheet cells, and it opens in the view that fits the data: a tree, a
table, a chart, a diagram or clean text. Up to six panes show different views of the same file side by side, and a second
file can be compared with the first. Everything happens on your computer; nothing is uploaded. (It was called JSON Viewer until version 0.2.0.)

**Use it now, or download the Mac app: https://paul-h-kim.com/software/json-viewer**

![JSON View & Plot with a calibration chart, a table and a tree of the same file in three panes](docs/screenshot.jpg)

The data in the picture and in the built-in examples is made up.

## Views

| View | Opens by itself for | What you can do |
|---|---|---|
| **Tree** | settings files and other mixed data | search names and values, move with the arrow keys, copy a value or its path |
| **Table** | lists of similar records | sort, search, filter by number or date, save as CSV; nested fields become columns such as `location.box` |
| **Chart** | numbers over time, or names with numbers | bars, lines, dots or the spread of values; group, average, log scale; save as PNG or SVG |
| **Diagram** | nested parts, or lists of nodes and links | linked cards, or a network you can drag; save as PNG or SVG |
| **Text** | never by itself | tidy or compact the JSON, sort names, copy or save |
| **Compare** | two files opened together | list what changed, what was added and what is gone; save the list as CSV |

## Panes

The **Panes** buttons show one, two, three or four views at once, and each pane can be split again, up to six. Drag the
divider between two panes to resize them, double-click it for equal sizes, or focus it and use the arrow keys. Drag the
top edge of a pane onto another to swap the two. Choosing a value in one pane shows the same place in the tree and table
panes; so does clicking a dot in a chart.

## Filters by number or date

**Filter** in a table or a chart takes a column of numbers, years or dates and asks for the range to keep, ends included.
A range belongs to the data, so every pane showing that table, or a chart of it, uses the same one, and so does a fitted
line. Rows with no value in a filtered column are left out and counted. Groups keep their colours when others are
filtered away. Times that carry an offset are compared in UTC.

## Comparing two files

Drop two files at once, or open one and add the second under **Compare**. JSON and CSV can be compared with each other.

- The order of names inside an object does not count
- Records are matched by a field, or a pair of fields, that names each one in both files (`id`, `name`, `sample`, `well`
  and so on), so one added row does not make every later row look different. **Match rows by** chooses another field, or
  the position in the list
- Lists without such a field are matched in order, allowing for items added or removed
- **Equal within** ignores number differences up to the size you give
- Number changes show the difference and the percentage of the first file's value

A text such as `"5"` and the number `5` count as different.

## Several data sets in one chart

Data sets kept apart in a file are drawn together, one colour each: `series: [{name, points: [...]}, ...]`, lists under
different names, Plotly traces, or Chart.js `labels` with `datasets`. **Data** at the top of the pane still opens each
one alone.

## Error bars, fits and calibration

- **Error bars** come from a column such as `sd`, `sem` or `area_sd`, or from the SD or SEM of repeated rows
- **Fit** draws a least-squares line for each data set, free, through zero, or weighted by 1/x, with its equation and R².
  R² is always 1 − (variation left over ÷ variation around the mean), also for a line through zero, where some programs
  use another definition and show a higher number
- **Find x from y** reads unknowns off the line and says when one lies outside the points the line rests on

The tests compare the fits with numpy's.

## Charts that describe themselves

When the file says how its chart should look, the chart follows it. The viewer looks around the data points for:

- a title: `title`
- axis labels and units: `axes: {x: {label, units}, y: {...}}`, `x_axis` / `y_axis`, `xlabel` / `ylabel`, or a Plotly `layout`
- a straight line to draw: `best_fit_line`, `trendline`, `regression` or `fit`, with a `slope` and `intercept` or an
  `equation` such as `y = 2.1 x + 0.3`. This line is drawn as stated; choose another under **Fit** to have one calculated
- where each point's label goes: `label_position`, such as `above right`

A label is only used when it is clear which column it belongs to.

## What it reads

- JSON, and JSON Lines (one value per line)
- CSV with commas, semicolons, tabs or bars, and cells copied from Excel or another spreadsheet. The Text view turns them
  into JSON. It says how it read commas inside numbers, which lines above the table it left out, and what it took as empty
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
python3 build.py                  # packs everything into dist/json-view-plot.html, which opens with a double-click
python3 -m jsonviewer.server      # http://localhost:8808, needs Python 3.9 or newer
macos/build_app.sh                # builds JSON View & Plot.app, which quits when you close its window (drawing the icon needs Pillow)
```

## Tests

```bash
node tests/test_core.js                 # reading, writing, tables, filters, comparing, charts, networks
python3 -m unittest discover -s tests   # the app's server
```

`jsonviewer/web/core.js` holds everything that is not drawing (parser, tables, filters, comparing, chart numbers, choice of view) and runs in
Node as it is.

## Licence

MIT, see [LICENSE](LICENSE).
