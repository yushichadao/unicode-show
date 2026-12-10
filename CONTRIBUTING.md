# 参与开发

这个仓库的目标是让人能独立接手：下载数据、生成页面、跑测试、重新渲染视频，都不依赖作者本机环境。面向零基础使用者，Windows 双击 `一键启动.bat` 即可打开查看器；需要 PDF 原字形时再双击 `一键完整字形.bat`，生成物不会进仓库。两个批处理与 `README.md` 的 PowerShell 手动步骤等价；双击失败时按 README 用 PowerShell 执行同一组命令。

Windows 批处理约定：提示文字只用 ASCII，避免在 cmd 的 DBCS 代码页下被拆成命令；`.gitattributes` 强制 `*.bat` / `*.cmd` 使用 CRLF 换行。修改后请用 `git archive` 或 Release ZIP 检查换行与字符，不要把中文提示或中文文件名硬编码进命令。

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
npm ci
npx playwright install chromium
python -m pip install -r requirements.txt
python tools/fetch-data.py
npm run data:build
npm run data:charts
npm run render:sample
```

打开 `video-config.html` 导出 `video-config.json` 到项目根目录，然后：

```bash
npm run config:check
npm run render:config
```

`render:sample` 只用于确认环境。`config:check` 只打印计划和选中的码位范围；`render:config` 依次跑采集、片头片尾、最终合成和分段输出。分段由 `compositor.segmentMaxHours` 控制，默认 `9.9` 小时，`0` 关闭；输出模板可用 `compositor.segmentOutput` 覆盖。GUI 可以选择全码位、非私用区、Unicode 区块或自定义范围，也能直接编辑 JSON。片头片尾按原片文案渲染：`AUTHOR` 只作为视频署名，`SCRIPT`、`DIRECTION` 等字段可在 GUI 调整；`REPO` 是工具元数据，固定为 `GITHUB.COM/Yushichadao/UNICODE-SHOW`，不归视频作者字段管理。`TOOL` 固定为 `UNICODE VIDEO CONFIG`，工具作者 `Yushichadao` 与 GitHub 链接在 PAGE INFO 固定展示，界面只读且配置加载层强制覆盖。B站和来源网址只在 GUI 页面展示，除非使用者主动在文案字段填写，否则不会进入配置或成片。

旧的 `render:supervise`、`render:all`、`render:intro`、`render:mux` 仍可单独使用，适合手动控制中间产物。`render:mux` 会生成 `build/mux/video-list.txt` 并输出 `build/unicode-final.mp4`。BGM 默认读 `bgm/UFM.mp3`，不随仓库分发；来源是 `THIRD_PARTY_NOTICES.md` 链接的 Unicode 快闪通用素材仓库。运行 `npm run bgm:fetch` 可从上游下载并校验 SHA-256，`一键完整字形.bat` 也会自动下载。自备其他音频时用 `--bgm` 指定，或用 `--no-audio` 输出无声版。音轨默认用 `-c:a copy` 原样保留，需要 AAC 时显式加 `--aac`。所有渲染脚本都只认 `FFMPEG` 环境变量或 `PATH` 里的 `ffmpeg`；如果本机已有 Chrome/Edge，也可以用 `UNICODE_CHROMIUM_PATH` 指定浏览器可执行文件，跳过 Playwright 自带 Chromium 下载。

## 代码结构

- `index.html`：页面骨架、控制栏、搜索面板、ABOUT 面板。
- `video-config.html`：视频配置 GUI，导出 `video-config.json`。
- `atlas.js`：数据集加载、筛选、跳转、渲染、键盘快捷键。
- `atlas.css`：查看器视觉样式。
- `tools/build-unicode-data.py`：UCD 文本 → `unicode-data.js`。
- `tools/export-codecharts.py`：CodeCharts.pdf → 字形分片、部首数据。
- `tools/video-config.mjs`：配置合并、码位范围解析、校验。
- `tools/capture-unicode.mjs`：Playwright 截图 + 分段编码。
- `tools/capture-intro-outro.mjs`：配置驱动片头/片尾。
- `tools/supervise-render.mjs`：多分片渲染监督器。
- `tools/mux-video.mjs`：片头/正片/片尾/BGM 最终合成。
- `tools/render-video.mjs`：按配置串联采集、片头片尾与合成。
- `tools/smoke-test.mjs`：数据覆盖、页面入口、仓库自带资源检查。

## 提交前检查

```bash
npm test
node --check atlas.js
node --check tools/video-config.mjs
node --check tools/capture-unicode.mjs
node --check tools/capture-intro-outro.mjs
node --check tools/mux-video.mjs
node --check tools/supervise-render.mjs
node --check tools/render-video.mjs
python -m py_compile tools/*.py
```

CI 也会跑 `npm test` 和语法检查。不要提交 `chart-glyphs-*.js`、`18.0.0/`、`build/`、`bgm/` 或 MP4 文件；这些都在 `.gitignore` 里。

## 改动原则

- 页面优先：新功能先在查看器里可用，再考虑视频导出。
- 不伪造字形：没有字形就显示 `RESERVED` / `NONCHARACTER`，不要用别的字符顶替。
- 不跳过码位：任何筛选只影响浏览顺序，不影响全量数据的完整性。
- 路径可移植：不要把作者本机的绝对路径写进脚本，使用 `FFMPEG` / `FFPROBE` 环境变量或 `PATH`。
- 保持纯像素字体：界面文字使用仓库自带像素字体；不要引入会破坏像素风格的中文 UI 字体。
- 字体边界：PDF 字形仅用于展示、学习与非商业个人研究；生成的字体子集和字形分片不得提交或分发。
