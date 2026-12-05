# 参与开发

这个仓库的目标是让人能独立接手：下载数据、生成页面、跑测试、重新渲染视频，都不依赖作者本机环境。面向零基础使用者，Windows 双击 `一键启动.bat` 即可打开查看器；需要 PDF 原字形时再双击 `一键完整字形.bat`，生成物不会进仓库。

## 开发流程

```bash
python tools/fetch-data.py --skip-charts
npm ci
npm test
python -m http.server 8000
```

打开 <http://localhost:8000>。如果只改页面，不需要下载 178 MB 的 `CodeCharts.pdf`。干净 clone 能按这组命令启动页面，说明仓库自带的数据和工具链是完整的。

完整字形和视频渲染需要：

```bash
python tools/fetch-data.py
npm run data:charts
npm run render:sample
```

## 代码结构

- `index.html`：页面骨架、控制栏、搜索面板、ABOUT 面板。
- `atlas.js`：数据集加载、筛选、跳转、渲染、键盘快捷键。
- `atlas.css`：查看器视觉样式。
- `tools/build-unicode-data.py`：UCD 文本 → `unicode-data.js`。
- `tools/export-codecharts.py`：CodeCharts.pdf → 字形分片、部首数据。
- `tools/capture-unicode.mjs`：Playwright 截图 + 分段编码。
- `tools/capture-intro-outro.mjs`：片头/片尾。
- `tools/supervise-render.mjs`：多分片渲染监督器。
- `tools/smoke-test.mjs`：数据覆盖、页面入口、资源完整性检查。

## 提交前检查

```bash
npm test
node --check atlas.js
python -m py_compile tools/*.py
```

CI 也会跑这些检查。不要提交 `chart-glyphs-*.js`、`18.0.0/`、`build/` 或 MP4 文件；这些都在 `.gitignore` 里。

## 改动原则

- 页面优先：新功能先在查看器里可用，再考虑视频导出。
- 不伪造字形：没有字形就显示 `RESERVED` / `NONCHARACTER`，不要用别的字符顶替。
- 不跳过码位：任何筛选只影响浏览顺序，不影响全量数据的完整性。
- 路径可移植：不要把作者本机的绝对路径写进脚本，使用 `FFMPEG` / `FFPROBE` 环境变量或 `PATH`。
- 保持纯像素字体：界面文字使用 Press Start 2P；不要引入会破坏像素风格的中文 UI 字体。
- 字体边界：PDF 字形仅用于展示、学习与非商业个人研究；生成的字体子集和字形分片不得提交或分发。
