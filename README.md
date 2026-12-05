# unicode-show

Unicode 18.0 full character atlas landing page and the generators that build its data files.

## Contents

- `index.html`, `atlas.css`, `atlas.js` — landing page.
- `unicode-data.js`, `radical-data.js` — generated compact datasets.
- `chart-glyphs.js`, `chart-glyphs-loader.js` — glyph shards entry point.
- `tools/build-unicode-data.py` — builds `unicode-data.js` from Unicode UCD text files.
- `tools/export-codecharts.py` — builds `chart-glyphs-0.js` … `chart-glyphs-6.js`, the loader, and `radical-data.js` from `CodeCharts.pdf`.
- `tools/export-chart-glyphs.py` — alternate per-block glyph exporter.
- `tools/capture-unicode.mjs`, `tools/encode-frames.mjs`, `tools/supervise-render.mjs` — video render pipeline.

## Regenerating large files

The seven `chart-glyphs-*.js` shards are about 115 MB each and exceed GitHub's 100 MB per-file limit, so they are intentionally not committed. Generate them before running or deploying the page.

Requirements: Python 3, `pymupdf`, `fonttools`, the Unicode 18.0 UCD directory, and `CodeCharts.pdf`.

```bash
python tools/build-unicode-data.py
CODECHARTS_PDF=/path/to/CodeCharts.pdf python tools/export-codecharts.py
```

On Windows PowerShell:

```powershell
python tools\build-unicode-data.py
$env:CODECHARTS_PDF = "C:\path\to\CodeCharts.pdf"
python tools\export-codecharts.py
```

Then serve this directory over HTTP; `index.html` loads `chart-glyphs-loader.js`, which loads all seven shards.

## Video

`tools/supervise-render.mjs` captures every code point from U+0000 to U+10FFFF and renders 1920x1080 segments at 10 FPS. See the script header for options.
