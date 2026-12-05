# Unicode 18.0 全码位一览

这是一个可以逐个查看 Unicode 18.0 全部码位的网页查看器。范围从 `U+0000` 到 `U+10FFFF`，17 个平面，1,114,112 个码位；页面上的视频只是把这个查看器逐帧导出后的成片，不是项目主体。

打开页面后可以按码位顺序播放，也可以搜索、跳转、按区块/文字系统/加入版本/通用类别筛选，并查看当前码位的字形、名称、UTF-8/16/32 编码、属性、来源和部首。

作者：Yushichadao

开发工具：CodeBuddy

开发时间：2026-12-03 至 2026-12-05

仓库：<https://github.com/yushichadao/unicode-show>

在线页面：<https://yushichadao.github.io/unicode-show/>

## 直接运行页面

仓库已经带了 `unicode-data.js` 和 `radical-data.js`，所以不下载额外数据也能启动查看器：

```bash
python tools/serve.py
```

或者用任意静态服务器：

```bash
python -m http.server 8000
```

打开 <http://localhost:8000>。这时字形会回退到系统字体；要显示 CodeCharts.pdf 里的完整字形库，需要继续生成字形分片。

页面功能：

- 逐码位播放、暂停、单步、跳首尾。
- 按码位、名称或字符搜索。
- 按平面、区块、文字系统、加入版本、通用类别筛选。
- 输入 `4E00` 这样的码位，或输入位置序号跳转。
- 查看 UTF-8、UTF-16LE/BE、UTF-32LE/BE、HTML 实体、CSS 转义。
- 查看名称、区块、脚本、年龄、方向、东亚宽度、组合类、变体来源。
- 查看 CJK 部首、篆书部首和相关字形。
- 开关辅助线，查看当前画面的区域标注。

快捷键：

| 按键 | 作用 |
| --- | --- |
| `←` / `→` | 上一个 / 下一个码位 |
| `Space` | 播放 / 暂停 |
| `Home` / `End` | 跳到第一个 / 最后一个码位 |
| `/` | 搜索 |
| `G` | 开关辅助线 |
| `?` | 打开 / 关闭 ABOUT 面板 |
| `Esc` | 关闭搜索或 ABOUT 面板 |

ABOUT 面板介绍的是这个网页查看器本身：怎么浏览、怎么筛选、数据来自哪里，以及如何参与开发。

## 项目结构

```text
index.html                    页面入口
atlas.css / atlas.js          查看器样式与逻辑
unicode-data.js               UCD 18.0 精简数据（已提交）
radical-data.js               部首数据（已提交）
chart-glyphs.js               字形分片入口桩
chart-glyphs-loader.js        字形分片加载器
tools/serve.py                本地静态服务器
tools/fetch-data.py           下载 UCD.zip 和 CodeCharts.pdf
tools/build-unicode-data.py   UCD 文本 -> unicode-data.js
tools/export-codecharts.py    CodeCharts.pdf -> 字形分片 / 部首数据
tools/export-chart-glyphs.py  旧版按区块导出脚本
tools/capture-unicode.mjs     Playwright 截图 + 分段编码
tools/capture-intro-outro.mjs 片头 / 片尾生成
tools/encode-frames.mjs       已有帧目录的独立编码器
tools/supervise-render.mjs    多分片渲染监督器
tools/smoke-test.mjs          数据覆盖与资源完整性检查
```

`chart-glyphs-0.js` 到 `chart-glyphs-6.js` 每个约 110 MiB，超过 GitHub 单文件 100 MB 限制，因此故意不提交。它们可以从 `CodeCharts.pdf` 本地生成。

在线页面没有这些分片，字形会自动回退到系统字体（元数据里的 `FONT` 会显示 `SYSTEM FONT / NO PDF LAYER`）；本地生成分片后刷新页面，就是与视频一致的 PDF 字形。

## 从零开始完整步骤

```bash
pip install -r requirements.txt
npm install
python tools/fetch-data.py
npm run data:build
npm run data:charts
npm run serve
```

`data:charts` 会生成约 700 MB 的字形分片，耗时取决于机器；只改页面样式不需要跑它。

## 准备完整数据

只需要 UCD 文本（约 5 MB）：

```bash
python tools/fetch-data.py --skip-charts
```

需要完整字形库时，连 CodeCharts.pdf 一起下载（约 178 MB）：

```bash
python tools/fetch-data.py
```

脚本会把文件放到：

```text
18.0.0/ucd/UnicodeData.txt
18.0.0/ucd/Blocks.txt
18.0.0/ucd/DerivedAge.txt
18.0.0/ucd/Scripts.txt
18.0.0/ucd/EastAsianWidth.txt
18.0.0/charts/CodeCharts.pdf
```

这些大文件都在 `.gitignore` 里。重复下载或强制覆盖：

```bash
python tools/fetch-data.py --force
```

也可以自己准备文件，然后用 `CODECHARTS_PDF` 指向 PDF：

```bash
CODECHARTS_PDF=/path/to/CodeCharts.pdf python tools/export-codecharts.py
```

PowerShell：

```powershell
$env:CODECHARTS_PDF = "C:\path\to\CodeCharts.pdf"
python tools\export-codecharts.py
```

## 重新生成数据

安装 Python 依赖：

```bash
pip install -r requirements.txt
```

生成 `unicode-data.js`：

```bash
npm run data:build
```

生成字形分片、加载器和部首数据：

```bash
npm run data:charts
```

这一步会写出 `chart-glyphs-0.js` ～ `chart-glyphs-6.js`、`chart-glyphs-loader.js` 和 `radical-data.js`。生成后刷新页面即可看到 PDF 字形。

`tools/export-chart-glyphs.py` 是早期按区块导出的脚本，日常不需要运行。

## 渲染视频

需要 Node.js 20+、Playwright 和 ffmpeg：

```bash
npm install
npx playwright install chromium
```

如果 ffmpeg 不在 `PATH` 里：

```bash
export FFMPEG=/path/to/ffmpeg
export FFPROBE=/path/to/ffprobe
```

PowerShell：

```powershell
$env:FFMPEG = "C:\path\to\ffmpeg.exe"
$env:FFPROBE = "C:\path\to\ffprobe.exe"
```

先跑小样：

```bash
npm run render:sample
```

只跑一段：

```bash
npm run render:segment
```

全量渲染：

```bash
npm run render:all
```

或者交给多分片监督器：

```bash
npm run render:supervise
```

合并分段：

```bash
npm run render:concat
```

生成片头 / 片尾：

```bash
npm run render:intro
```

输出默认在 `build/` 下：`build/sample/`、`build/segments/`、`build/logs/`。这些目录不会进仓库。

全量渲染会生成 1,114,112 帧，耗时和磁盘占用都很大。不要指望几分钟跑完。

最后把片头、正片、片尾和 BGM 合成时，可以使用 ffmpeg 的 concat + 音频循环：

```bash
ffmpeg -f concat -safe 0 -i build/mux/video-list.txt \
  -stream_loop -1 -i bgm/UFM.mp3 \
  -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k \
  -shortest build/unicode-final.mp4
```

BGM 文件不在仓库里，请自行确认授权。

## 数据和实现

属性数据来自 Unicode Character Database 18.0，包括 `UnicodeData.txt`、`Blocks.txt`、`DerivedAge.txt`、`Scripts.txt`、`EastAsianWidth.txt` 等。

字形优先从 `CodeCharts.pdf` 中导出 SVG 路径，保留 PDF 里的字体和来源标签。CJK、西夏、女真、印章等部分还接了 CJK 部首、篆书部首和 Unihan 信息字体。没有标准字形的码位会明确标成 `RESERVED` / `NONCHARACTER`，不会拿其他字符冒充。

页面里的 353 个命名区块来自 `Blocks.txt`。除此之外，查看器还会为未分配码位和非字符生成虚拟区块，按实际显示合并后共 430 段，正好覆盖全部 1,114,112 个码位。

技术栈：

- 页面：原生 HTML / CSS / JavaScript，无框架。
- 数据：Python 3 + PyMuPDF + fontTools。
- 截图：Node.js + Playwright（Chromium）。
- 视频：ffmpeg，10 fps，H.264，1920×1080。

## 怎么继续开发

1. 先读 `atlas.js` 顶部的数据加载和状态定义，再看 `bindControls()` 和 `renderFrame()`。
2. 新增筛选器：在 `collections` 里加规则，并在 `atlas.css` 里补样式。
3. 新增属性：先改 `tools/build-unicode-data.py` 的记录格式，再改 `atlas.js` 的渲染。
4. 改视觉：只改 `atlas.css` 和 `index.html`，不要把中文 UI 字体混进像素风格。
5. 改渲染：`tools/capture-unicode.mjs` 负责截图，`tools/capture-intro-outro.mjs` 负责片头片尾。
6. 每次改完运行 `npm test`，CI 也会跑同样的检查。

测试覆盖：

```bash
npm test
```

它会检查数据规模、353 个命名区块、430 个连续显示段、页面入口、ABOUT 面板接线和必要资源文件。CI 在 `.github/workflows/check.yml` 里跑同样的检查。

## 已知限制

- 完整字形分片超过 GitHub 单文件限制，必须本地生成。
- 页面需要通过 HTTP 打开；直接用 `file://` 可能加载不了分片。
- 没有分片时字形会回退到系统字体，不代表最终 PDF 字形效果。
- 全量渲染依赖本机磁盘空间和 ffmpeg 性能。
- 视频和 BGM 不随仓库分发。

## 许可

仓库代码使用 MIT 许可，见 `LICENSE`。

Unicode 数据、Code Charts、字体和 Python 依赖的授权情况见 `THIRD_PARTY_NOTICES.md`。使用或再分发前请确认 Unicode Terms of Use 以及 PyMuPDF、fontTools 等依赖的许可。
