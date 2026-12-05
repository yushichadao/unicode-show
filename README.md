# Unicode 18.0 全码位一览

这是一个把 Unicode 18.0 整个码位空间做成可交互查看器和逐帧视频的项目。

范围从 `U+0000` 到 `U+10FFFF`，共 17 个平面、1,114,112 个码位。视频按码位顺序一帧一个，画面为 1920×1080、10 fps，总时长 30:57:16.2；片头固定展示 `U+0000`，片尾落在 `U+10FFFF`。代理项、保留码位、非字符、私用区都保留在原始位置上，没有做“汉字精选”。

作者：Yushichadao

开发工具：CodeBuddy

开发时间：2026-12-03 至 2026-12-05

仓库：<https://github.com/yushichadao/unicode-show>

## 先看页面

仓库里的 `index.html` 就是查看器。直接双击打开也能看部分内容，但**建议用本地 HTTP 服务打开**，因为额外字形分片需要通过脚本加载：

```bash
python -m http.server 8000
```

然后访问 <http://localhost:8000>。Windows PowerShell 同样执行这条命令即可。

页面顶部是进度、当前码位和字符信息；中间是字形；右侧和底部是编码、属性、来源等数据。控制栏可以切数据集、搜索、跳转、调速度和开关辅助线。

快捷键：

| 按键 | 作用 |
| --- | --- |
| `←` / `→` | 上一个 / 下一个码位 |
| `Space` | 播放 / 暂停 |
| `Home` / `End` | 跳到第一个 / 最后一个码位 |
| `/` | 搜索 |
| `G` | 开关辅助线 |
| `?` | 打开 / 关闭项目信息面板 |
| `Esc` | 关闭搜索或信息面板 |

## 目录结构

```text
index.html                  页面入口
atlas.css / atlas.js        查看器样式与逻辑
unicode-data.js             精简后的 UCD 18.0 数据（已提交）
radical-data.js             部首数据（已提交）
chart-glyphs.js             字形分片入口桩
chart-glyphs-loader.js      分片加载器
tools/build-unicode-data.py 从 UCD 文本生成 unicode-data.js
tools/export-codecharts.py  从 CodeCharts.pdf 导出字形分片与部首数据
tools/export-chart-glyphs.py 旧版按区块导出字形脚本
tools/capture-unicode.mjs    Playwright 截图与分段编码
tools/encode-frames.mjs     已有帧目录的独立编码器
tools/supervise-render.mjs  多分片渲染监督器
```

`chart-glyphs-0.js` 到 `chart-glyphs-6.js` 每个约 110 MiB，超过 GitHub 单文件 100 MB 限制，所以**故意不提交**。要用完整字形页面，需要自己生成这些分片。

## 环境准备

### 只浏览页面

需要 Python 3（用来起一个本地 HTTP 服务）。不需要安装前端依赖。

### 重新生成数据

需要 Python 3.10+ 和两个包：

```bash
pip install -r requirements.txt
```

还需要自行准备 Unicode 18.0 的 UCD 数据和代码图表：

```text
18.0.0/ucd/UnicodeData.txt
18.0.0/ucd/Blocks.txt
18.0.0/ucd/DerivedAge.txt
18.0.0/ucd/Scripts.txt
18.0.0/ucd/EastAsianWidth.txt
18.0.0/charts/CodeCharts.pdf
```

这些大文件不在仓库里。

### 渲染视频

需要 Node.js 20+、Playwright 和 ffmpeg：

```bash
npm install
npx playwright install chromium
```

如果 ffmpeg 不在 `PATH` 里，先设置环境变量：

```bash
export FFMPEG=/path/to/ffmpeg
export FFPROBE=/path/to/ffprobe
```

PowerShell：

```powershell
$env:FFMPEG = "C:\path\to\ffmpeg.exe"
$env:FFPROBE = "C:\path\to\ffprobe.exe"
```

`tools/capture-unicode.mjs` 会优先读取 `FFMPEG` / `FFPROBE`，其次尝试几个常见的本机路径，最后才回退到 `PATH` 里的 `ffmpeg` / `ffprobe`。

## 重新生成数据

在项目根目录执行：

```bash
python tools/build-unicode-data.py
CODECHARTS_PDF=/path/to/CodeCharts.pdf python tools/export-codecharts.py
```

PowerShell：

```powershell
python tools\build-unicode-data.py
$env:CODECHARTS_PDF = "C:\path\to\CodeCharts.pdf"
python tools\export-codecharts.py
```

第一步生成 `unicode-data.js`，第二步生成 `chart-glyphs-0.js` ～ `chart-glyphs-6.js`、`chart-glyphs-loader.js` 和 `radical-data.js`。生成后按上面的方式起本地服务打开页面即可。

`tools/export-chart-glyphs.py` 是早期按区块导出的脚本，一般不需要运行；日常使用 `export-codecharts.py`。

## 重新渲染视频

先做小样，确认页面和 ffmpeg 都正常：

```bash
npm run render:sample
```

只跑一段：

```bash
npm run render:segment
```

默认从码位 0 开始采集 6000 帧。也可以直接调用脚本传参：

```bash
node tools/capture-unicode.mjs segment --start 0 --count 6000
```

全量渲染有两条路：

```bash
npm run render:all
```

或者交给监督器按多分片跑：

```bash
npm run render:supervise
```

完成后合并分段：

```bash
npm run render:concat
```

输出默认在 `build/` 下，分段在 `build/segments/`，日志在 `build/logs/`。这些目录都已被 `.gitignore` 忽略。

全量渲染会生成 1,114,112 帧，耗时很长，磁盘占用也很大。不要指望几分钟跑完。

## 数据与字形

属性数据来自 Unicode Character Database 18.0，包括 `UnicodeData.txt`、`Blocks.txt`、`DerivedAge.txt`、`Scripts.txt`、`EastAsianWidth.txt` 等。

字形优先从 `CodeCharts.pdf` 中导出 SVG 路径，保留 PDF 里的字体和来源标签。CJK、西夏、女真、印章等部分还接了 CJK 部首、篆书部首和 Unihan 信息字体。没有标准字形的码位会明确标成 `RESERVED` / `NONCHARACTER`，不会拿其他字符冒充。

页面里的 353 个命名区块来自 `Blocks.txt`。除此之外，查看器还会为未分配码位和非字符生成虚拟区块，按实际显示合并后共 430 段，正好覆盖全部 1,114,112 个码位。

## 视频说明

视频为 1920×1080、10 fps、H.264；音频使用 `UFM.mp3` 循环。BGM 文件不在仓库里。

已发布的成片是原样封装版本，没有为了压缩体积重新编码。仓库只保存页面和生成工具，不保存最终 MP4。

## 已知限制

- 字形分片超过 GitHub 单文件限制，必须本地生成。
- 页面需要通过 HTTP 打开；直接用 `file://` 可能加载不了分片。
- 全量渲染依赖本机磁盘空间和 ffmpeg 性能，建议先跑 `render:sample`。
- 旧脚本里的路径会优先查找作者本机环境；他人使用时请设置 `FFMPEG` / `FFPROBE`，或确保 `ffmpeg` 在 `PATH` 里。

## 许可

项目代码与文档由 Yushichadao 编写。Unicode 数据版权归 Unicode, Inc.；字形来自 The Unicode Standard 18.0 Code Charts。使用前请遵守 Unicode 的许可条款。
