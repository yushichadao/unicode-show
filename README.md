# Unicode 18.0 全码位一览

这是一个可以逐个查看 Unicode 18.0 全部码位的网页查看器。范围从 `U+0000` 到 `U+10FFFF`，17 个平面，1,114,112 个码位。

> **REFERENCE ONLY / 仅展示学习，非商用。** Code Charts 字形来自官方 Unicode 18.0 Code Charts PDF；字体权利归各自权利人。仓库不提供字库下载，也不授予字体许可。详见 `REFERENCE-ONLY.md` 和 `THIRD_PARTY_NOTICES.md`。

打开页面后默认暂停，按 PLAY 或空格开始播放；也可以搜索、跳转、按字符集/区块/文字系统/加入版本/通用类别筛选，并查看当前码位的字形、名称、UTF-8/16/32 编码、属性、来源和部首。线上落地页只加载当前码位所在的字形分片，并缓存到浏览器；之后同一浏览器直接走缓存，跳到其他分片时再按需加载。

作者：Yushichadao

开发工具：CodeBuddy

开发时间：2026-12-03 至 2026-12-05

仓库：<https://github.com/yushichadao/unicode-show>

在线页面：<https://cub3d-editor.cn/unicode-show/>

B站置顶跳转表：[BILIBILI-TIMESTAMPS.md](BILIBILI-TIMESTAMPS.md)（17 平面短版 + 完整 430 段，供视频观众跳回仓库）

本地中文图文说明：[README.zh-CN.html](README.zh-CN.html)（与视频配置页同款排版，含启动、渲染、进度、异常处理和质量检查）

## Quick start (English)

The viewer is English-first; the render GUI and allocation table include a 中文 / English switch. This section is enough for a new user to run the viewer and the video tools from English or Chinese documentation.

Requirements: Node.js 20+, Python 3.10+, ffmpeg/ffprobe on `PATH` (or set `FFMPEG` / `FFPROBE`), Playwright Chromium (or set `UNICODE_CHROMIUM_PATH` to Chrome/Edge), and a local copy of `CodeCharts.pdf` if you need the original PDF glyphs.

Install everything that can be installed automatically:

```bash
npm run setup
npm run doctor
```

`setup` prints what every step does, then runs `npm ci`, installs Playwright Chromium, creates `.venv`, installs `requirements.txt`, and attempts to install `ffmpeg` / `ffprobe` with winget (Windows), Homebrew (macOS) or apt (Linux). It verifies the resulting binaries and records their resolved paths in the render environment. `doctor` is read-only and prints the exact install command if repair is still needed.

Start the local viewer and render GUI:

```bash
npm start
# viewer: http://127.0.0.1:8000/
# GUI:    http://127.0.0.1:8787/video-config.html
```

Use `npm run start:viewer` or `npm run start:gui` if you only need one of them. The public website's `video-config.html` is a static copy only. It shows a startup notice and cannot start tasks; `file://` and ordinary static servers are also blocked. Use the local render GUI for every render control.

The render GUI is desktop-only. It uses a fixed 1280px desktop canvas at 80% zoom; narrow windows scroll the canvas horizontally instead of reflowing into a mobile layout. Use a desktop browser for all render control work.

A standalone `allocation-master-table.html` recommender is included. It turns CPU, RAM, disk and compute-mode inputs into a matching allocation plan with a copyable parameter block. Open it from `video-config.html` and use `APPLY TO GUI` or `APPLY & EXIT` to send the recommended values back to the main GUI. It never starts a render task by itself.

Client-ready configs are included:

```bash
# Full Unicode atlas with intro/outro, split into 4 parts; raw frame files are kept
node tools/render-video.mjs --config video-config.full-atlas.json

# Unicode 18.0 newly assigned characters (13,007 code points in 51 ranges), one video
node tools/render-video.mjs --config video-config.unicode18-new.json
```

Both configs resolve `ffmpeg` and `ffprobe` automatically from `PATH`, package-manager install locations or explicit absolute paths. The full config uses `collector.keepFrames: true` and `segmentMaxHours: 9.9`, which keeps all raw frames and produces four parts at 10 FPS. The new-character config disables splitting and intentionally does not keep raw frames. Keeping 1,114,112 PNG frames needs tens of GB; set `environment.jpeg: true` to store JPEG frames instead. To change retention, open `ADVANCED` in the GUI and toggle `KEEP FRAMES / ADVANCED ONLY`, or edit `collector.keepFrames` in the JSON.

In the GUI: set `SAVE LOCATION`, click `APPLY PATHS TO ALL OUTPUTS`, choose the code-point range, adjust parameters or click `AUTO TUNE`, then click `CHECK ENVIRONMENT` and `START TASK`. `07 / RENDER CONTROL` now shows free disk space, projected peak usage, elapsed time, estimated remaining time and the active capturer count. Capturers run in parallel and are auto-sized from CPU, available memory and disk headroom; the ffmpeg compositor is intentionally fixed to one serial encoder to avoid resource exhaustion. A low-space warning appears when free space falls below the projected peak plus safety margin. Use `STOP` + `RESUME INTERRUPTED` to continue later, or `DISCARD TASK` to throw the interrupted task away. Only one task can run at a time. `08 / CLI PARITY` exposes every CLI option and can preview or run the exact command.

The interface has two levels. `BASIC` shows only safe, essential settings and the progress controls; `ADVANCED` reveals collector internals, intro/outro, compositor, CLI parity and raw JSON. Raw frame retention is hidden in `BASIC` and stays off unless `KEEP FRAMES / ADVANCED ONLY` is enabled in `ADVANCED`. `CAPTURERS / 0=AUTO` and `PARTITIONS / 0=AUTO` are also advanced-only; leaving them at `0` lets the tool recompute concurrency for the current machine. On first open the page fills default parameters from the current computer (`AUTO TUNE` can be run again at any time). To protect the machine, starting a real task is refused when physical RAM is below 4096 MB, CPU count is below 2, or Playwright / ffmpeg / ffprobe are unavailable. Such a machine can still generate a config, but `START TASK` and `RUN CLI` stay disabled.

macOS note: the GUI itself needs only Node 20+ and a localhost browser. Before starting a real render, install `ffmpeg` / `ffprobe` (for example `brew install ffmpeg`) and Playwright's Chromium (`npx playwright install chromium`). Data-generation scripts are launched through `tools/bootstrap.mjs` (or `tools/run-python.mjs` directly), which finds `python3`, `python` or `py -3` automatically, so macOS does not need a legacy `python` command. The scripts use Node path APIs and explicit macOS branches, but this workspace has no macOS machine, so macOS is supported by design and not machine-verified here.

Minimal checks:

```bash
npm run check:env
npm run config:check
npm test
```

Quality checks (usable without running a full render):

```bash
# Verify that every selected code point has a usable PDF chart glyph path.
npm run check:glyphs -- --config video-config.unicode18-new.json

# Verify that no rendered frame has a blank centre; exits non-zero with code points listed.
npm run audit:video -- --config video-config.unicode18-new.json --video build/unicode18-new-final.mp4
```

`render-video.mjs` runs the glyph coverage check automatically before collecting frames; pass `--skip-glyph-check` only when you knowingly accept missing glyphs. MUX now probes intro, main video, outro and the final output, and fails if their frame counts or video geometry disagree. Every completed render writes `manifest.json` beside the state files, containing the config hash, git commit, selection ranges, render plan and output file sizes, so two similarly named MP4s can be told apart. Resource paths such as BGM are resolved from the output root, repository root and config directory in order; if all fail, the error lists every searched path.

State files live in the save location: `.render-state.json` (progress), `.render-task.lock` (single-task lock), `manifest.json` (build provenance), `render.log` or `cli-<command>.log` (logs). Collector segments are merged into `unicode-full.mp4`; the final split step only cuts `build/unicode-final.mp4` into parts and never merges the parts back. The viewer's H-zone layout is intentionally at its original position; do not re-tighten it.

### Delivered videos, notes patch and frame archive

The corrected videos are installed at the canonical delivery paths:

```text
build/full-atlas/unicode-full-atlas.mp4          # 1,114,112 frames
build/full-atlas/unicode-final-atlas.mp4         # 1,114,362 frames
build/full-atlas/unicode-final-atlas-part-000.mp4 ... -part-003.mp4
build/unicode18-new.mp4                          # 13,007 frames
build/unicode18-new-final.mp4                    # 13,257 frames
build/unicode18-new-final-v2.mp4                 # same corrected final
```

The complete 1,114,112-frame raw frame archive stays in `build/full-atlas/frames`; affected frames there were overwritten with the corrected renders. Windows refused a whole-directory rename with `EPERM`, so the frames are archived in place and described by `archive/ARCHIVE-MANIFEST.md` instead of being physically moved. Pre-patch video copies are in `archive/videos-pre-notesfix-2026-12-09/`. The working roots `build/full-atlas-notesfix/` and `build/unicode18-notesfix/` are retained for provenance and contain the reports and intermediate artifacts.

If `chart-notes.js` changes again, patch only the affected frames instead of rerendering the whole atlas:

```bash
npm run notesfix:full
npm run notesfix:18
```

Both commands derive their affected code-point lists from `chart-notes.js` and the corresponding config. `tools/notesfix-capture.mjs` is also exposed in the GUI under `08 / CLI PARITY` as `NOTES FIXTURE CAPTURE`, with `--old-root`, `--new-root`, `--list`, `--cps`, `--extract-frames` and `--capture-only` options. It reuses unaffected frames/segments by hard link and only re-encodes affected segments.

## 不想敲命令

四个 Windows 一键脚本，分别对应四件事；它们都是 `tools/bootstrap.mjs` 的薄封装：

1. `一键安装环境.bat`：逐项说明并安装 Node 依赖、Playwright Chromium、Python 依赖与 ffmpeg/ffprobe；对应 `npm run setup`。
2. `一键完整字形.bat`：下载 `CodeCharts.pdf` 和通用 BGM，生成完整 PDF 字形层；对应 `npm run fonts`。
3. `一键启动.bat`：只启动本地看板 <http://127.0.0.1:8000/>；对应 `npm run start:viewer`。
4. `一键GUI.bat`：只启动渲染 GUI <http://127.0.0.1:8787/video-config.html>；对应 `npm run start:gui`。

缺组件时先运行一次 `一键安装环境.bat`。窗口会逐项打印它在做什么、会下载什么，并自动准备 Node/Python/Playwright/Python 依赖与 ffmpeg/ffprobe；若仍失败，再按 `npm run doctor` 给出的命令手动修复。命令行用户仍可用 `npm start` 一次启动看板和 GUI。

命令行等价入口（Windows / Linux / macOS 通用）：

```bash
npm run setup          # 自动安装可自动安装的部分
npm run doctor         # 只读环境报告，缺什么就给什么命令
npm start              # 看板 + GUI
npm run start:viewer   # 只看板
npm run start:gui      # 只 GUI
npm run fonts          # 完整 PDF 字形
```

生成物不进仓库，也不公开分发。需要 Node.js 20+ 和 Python 3.10+；如果电脑没装，脚本会提示安装地址。当前 Release 为 `v3.0.0`；旧 ZIP 的批处理换行不正确，请重新下载。

## 如何读文档和界面里的英文

文档、GUI 和命令行报错大多是英文。不用逐字翻译，先看动词，再看对象：`install` 是安装，`fetch` 是下载，`generate` 是生成，`render` 是渲染，`check` 是检查，`skip` 是跳过，`retry` 是重试。

| 英文 | 含义 |
| --- | --- |
| config / configuration | 配置；本项目里指 `video-config.json` |
| GUI | 图形界面；这里指 `video-config.html` |
| collector | 采集器；逐帧截图的环节 |
| compositor | 合成器；把片头、正片、片尾和 BGM 合到一起 |
| shard / shards | 分片；把全码位拆成多段处理 |
| parallel | 同时运行的数量 |
| batch | 每批处理的帧数 |
| segment / split | 分段 / 切分长视频 |
| no split / disable | 不分段 / 关闭 |
| dry run | 只预览将要执行的命令，不真正生成文件 |
| smoke test | 基础自检 |
| source ZIP | GitHub 自动生成的源码压缩包 |
| release / tag | 发布版 / 版本标记 |
| PATH | 系统查找命令的路径列表 |
| environment variable | 环境变量，例如 `FFMPEG` |
| computeMode | 算力档位：`smart` / `single` / `multi` / `extreme` / `custom` |
| resumePolicy | 旧片段处理策略：`ask` / `reuse` / `clean` |
| freeze / thaw | 冻结 / 解冻运行中的采集进程，暂停而不是终止 |
| dependency | 依赖，也就是需要安装的包 |
| missing / not found | 找不到 |
| failed / error | 失败 / 错误 |
| expected X, got Y | 期望 X，实际却是 Y |
| skipped | 已跳过 |
| done / ok | 完成 / 成功 |
| not recognized as an internal or external command | Windows 找不到这个命令，或批处理脚本无法执行 |

看报错时先看最后一行；像 `Address this before completing your current task.` 这样的句子是通用协作话术，不是项目命令，意思同样是“先把这个问题处理完，再结束当前任务”。

## 从 ZIP 包制作视频

从 GitHub 下载源码 ZIP、解压并进入目录后，按这一节顺序执行即可；不需要 Git，也不依赖作者本机路径。渲染脚本直接读取本地 `index.html`，不需要同时启动查看器。当前 Release 为 `v3.0.0`；如果旧归档里的 `.bat` 报命令无法识别，直接重新下载，不需要改源码。

先安装三个运行环境：Node.js 20+、Python 3.10+、ffmpeg（包含 `ffprobe`）。如果 `ffmpeg` / `ffprobe` 不在 `PATH`，先设置环境变量：

```powershell
# Windows PowerShell，按实际路径修改
$env:FFMPEG = "C:\path\to\ffmpeg.exe"
$env:FFPROBE = "C:\path\to\ffprobe.exe"
```

```bash
# macOS / Linux，按实际路径修改
export FFMPEG=/path/to/ffmpeg
export FFPROBE=/path/to/ffprobe
```

如果你的 Python 命令是 `py -3` 而不是 `python`，下面所有 `python` 都换成 `py -3`。

如果 `npx playwright install chromium` 下载失败，但电脑已有 Chrome 或 Edge，可以设置 `UNICODE_CHROMIUM_PATH` 指向本机浏览器可执行文件；渲染脚本会直接用它，不再下载 Chromium。

```powershell
$env:UNICODE_CHROMIUM_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

### 1. 安装依赖

```bash
npm ci
npx playwright install chromium
python -m pip install -r requirements.txt
```

### 2. 下载数据与通用 BGM

```bash
python tools/fetch-data.py
```

这一步会下载 UCD、`CodeCharts.pdf` 和 `bgm/UFM.mp3`。BGM 来自 `THIRD_PARTY_NOTICES.md` 里的来源仓库，脚本会校验 SHA-256；文件不进仓库。

### 3. 生成数据层

```bash
npm run data:build
npm run data:charts
```

`data:charts` 会生成约 1 GB 字形分片（当前 10 个分片，缓存版本 `182`），是把 PDF 字形画进视频的必要步骤，耗时取决于机器。

### 4. 用 GUI 写配置

公开站上的 `video-config.html` 只是静态说明页，会显示本地运行提示，不能启动任务；直接双击 `video-config.html`，或者运行 `npm run config:gui` 打开普通静态服务器，也不会启用渲染控制。

GUI 可以自由写配置：选择全码位、非私用区、Unicode 区块或自定义码位范围；填写标题、副标题、作者、仓库、片头/片尾别名等原片文案；调整 FPS、分段大小、分片数、片头片尾帧数、BGM 与输出路径。高级区域可以直接编辑 JSON，也可以导入已有配置。点击“下载 video-config.json”，把文件放在项目根目录。默认选择是全码位；“BLOCKS”需要自己勾选区块，不会偷偷只生成 128 帧。

普通使用只要从上往下走：视频信息 → 保存位置 → 码位范围 → 采集 → 片头片尾 → 合成 → 渲染控制。`CLI PARITY` 和 `RAW JSON` 留给进阶用户，不碰也能正常渲染。`BASIC / ADVANCED` 只是决定高级字段是否展开；长文本框会自动变高，太长时在框内滚动，长输入框可左右滚动，鼠标停在上面能看到全文。

渲染控制必须走 Node 自带的控制界面：`npm run render:gui`，然后打开 <http://127.0.0.1:8787/video-config.html>。它不需要 Python，也不需要额外依赖，Windows / Linux / macOS 都能用。macOS 上实际渲染前还需要安装 `ffmpeg` / `ffprobe`（例如 `brew install ffmpeg`）和 Playwright 的 Chromium（`npx playwright install chromium`）；数据脚本由 `tools/run-python.mjs` 自动选择 `python3`、`python` 或 `py -3`。脚本已按 macOS 处理路径与可执行后缀，但当前工作区没有 Mac 实机，因此 macOS 属于设计支持、未做实机验证。界面里的 `07 / RENDER CONTROL` 可以：

- 填写 `SAVE LOCATION` 后点 `APPLY PATHS TO ALL OUTPUTS`，所有中间文件和成片都会落到你指定的目录；可填绝对路径（`D:\unicode-render`、`/data/unicode-render`），也可填相对路径。`BROWSE / SAVE AS` 会打开系统原生保存对话框，选定文件后同步更新保存位置、最终输出和所有派生路径。
- `CHECK ENVIRONMENT` 检查 Node、ffmpeg、ffprobe、Playwright、浏览器和数据文件；`AUTO TUNE` 按 CPU / 内存生成推荐参数。
- 侧栏 `RUN CHECKLIST` 会在开始前告诉你还差什么。只要有缺项，`START TASK` 和 `RUN CLI` 就不会运行，并会自动定位到第一处需要修改的地方。
- `START TASK` 启动任务，进度、日志尾、当前分段和状态每 2 秒刷新；同一时刻只允许一个任务，重复启动会直接拒绝。
- `STOP` 会中断任务并记为 `interrupted`；下次点 `RESUME INTERRUPTED` 会从已完成的分段和帧继续。`DISCARD TASK` 则清掉该任务的临时帧、分段和锁，重新来过。
- 切换到不同任务时，默认回收上一个任务的临时数据，保留已导出的成片；在高级 JSON 里把 `runtime.gcOnSwitch` 设为 `false` 可关闭。
- `AUTO TUNE` 与状态里的 `plan` 会按环境分配四类组件：截帧器（`shards` / `parallel` / `cdpBatch` / JPEG，自动最多 8 个）、合帧器（`environment.videoEncoder` 可选 `libx264` / `h264_qsv` / `h264_nvenc`，`environment.encoderConcurrent` 控制并发，自动最多 4 个；显式配置可到 16 采集 / 8 编码）、多段合并器（stream-copy + faststart + 帧数校验）、音画合成器（copy / AAC / 无声按 BGM 情况选择）。低磁盘空间时截帧与编码仍会退回单并发。`cdpPipeline` 批量截图会打乱帧序，现已硬禁用，渲染只走逐帧截图以保证码位一一对应。
- 全码位交付配置把 Chromium 钉在高性能 GPU（`--force_high_performance_gpu`，本机为 RTX 5070 Laptop）做逐帧截图，编码走 Intel QSV（`h264_qsv -low_power 1`）占用核显，CPU 只负责调度和 stream-copy，系统保持可用。RTX 的 NVENC 需要 610+ 驱动；当前 591.91 不满足，配置不会启用它。
- `COMPUTE MODE` 把算力选择交给使用者：`SMART` 按 CPU / 内存 / 磁盘自动推导且仍尊重手工值；`SINGLE` 固定 1 worker / 1 encoder / 1 thread；`MULTI` 走均衡并发；`EXTREME` 在安全上限内提高 worker / shard 数，并在 Windows 检测到 `h264_qsv` 时优先走 GPU 编码；手工改高级并发字段会自动切到 `CUSTOM`。
- `SMART ALLOCATION TABLE` 实时显示环境参数如何落到当前计划：CPU 核数、总/可用内存、输出盘剩余空间、可用 GPU 编码器、worker/shard、编码并发/线程、batch/stagger/CRF、续跑策略和已冻结进程。运行中切换档位会写 `.render-control.json`，监督器在下一段采集、编码器在下一批任务生效，不会强杀正在写的文件。
- 启动前若发现旧片段，会弹对话框让人选择 `RESUME OLD PARTS` 或 `DELETE OLD PARTS`，并显示智能推荐：同任务且有半成品推荐续用；配置变了、有 stale 段或任务已完成推荐清理。也可把 `RESUME POLICY` 固定为 `ASK` / `REUSE` / `CLEAN`；关闭 `RESUME ON START` 等价于 `CLEAN`。
- 运行中环境吃紧时可点 `FREEZE WORKERS` / `THAW WORKERS`，或保持 `AUTO FREEZE ON LOW MEMORY`：低内存时监督器先冻结一半采集进程，恢复后再解冻；冻结是暂停而非删除，已写出的帧和片段不会丢失。
- 顶栏 `ALLOCATION RECOMMENDER` 打开参数推荐器；填好机器配置后点 `APPLY TO GUI` 或 `APPLY & EXIT`，推荐值会自动填回主界面，不需要手抄。

`08 / CLI PARITY` 把命令行参数也镜像到界面：可选择 `render-video`、`capture-unicode`（`sample / segment / all / concat / probe / watch`）、`supervise-render`、`capture-intro-outro`、`mux-video`、`split-video` 和 `encode-frames`，逐项填写参数后可以 `PREVIEW COMMAND`、复制命令或 `RUN CLI`。执行走白名单脚本和数组参数，不经过 shell；同样受“一次一个任务”约束，日志写到输出目录的 `cli-<command>.log`。这样 CLI 有的参数，GUI 也能直接用。

纯命令行也可以用同一套能力：`npm run check:env` 打印环境检查，`npm run render:config` 启动任务。单任务锁写在输出目录的 `.render-task.lock`，状态写在 `.render-state.json`，日志在 `render.log` 或 `cli-<command>.log`。

### GUI / CLI reference (English)

| Goal | GUI control | CLI equivalent |
| --- | --- | --- |
| Full pipeline | `START TASK` | `npm run render:config` |
| Preview commands without running | `CHECK ENVIRONMENT` + `AUTO TUNE` + command preview | `npm run config:check` |
| One segment / sample | `08 / CLI PARITY` → `capture-unicode` → `sample` or `segment` | `node tools/capture-unicode.mjs sample` / `segment --start N --count N` |
| Master the shard supervisor | `08 / CLI PARITY` → `supervise-render` | `node tools/supervise-render.mjs --config video-config.json` |
| Intro / outro only | `08 / CLI PARITY` → `capture-intro-outro` | `node tools/capture-intro-outro.mjs --config video-config.json` |
| Audio + video mux only | `08 / CLI PARITY` → `mux-video` | `node tools/mux-video.mjs --config video-config.json` |
| Split the final video only | `08 / CLI PARITY` → `split-video` | `node tools/split-video.mjs --config video-config.json` |
| Recover encoder | `08 / CLI PARITY` → `encode-frames` | `node tools/encode-frames.mjs build` |
| Check glyph coverage | `08 / CLI PARITY` → `quality-audit` → `glyphs` | `npm run check:glyphs -- --config <config>` |
| Audit blank frames | `08 / CLI PARITY` → `quality-audit` → `frames` | `npm run audit:video -- --config <config> --video <file>` |
| Continue interrupted task | `RESUME INTERRUPTED` | Start the same task again; completed segments/frames are reused |
| Drop interrupted task | `DISCARD TASK` | Remove `.render-state.json`, frames, segments and lock manually |
| Watch progress | `07 / RENDER CONTROL` | stdout, `build/logs/shardN.log`, `.render-state.json` |

Stage plan shown in the GUI state: `capturer = shards/parallel/batch/cdpBatch`; `merger = one encoder at a time with threads/crf/preset`; `concat = stream-copy + faststart + frame verification`; `mux = stream-copy / AAC / silent`. All labels in the interface remain English by design.

片头片尾按原片文案渲染：`AUTHOR` 只作为视频署名、`SCRIPT` 等字段可在 GUI 调整；`REPO` 是工具元数据，固定为 `GITHUB.COM/Yushichadao/UNICODE-SHOW`，不归视频作者字段管理。`TOOL` 固定为 `UNICODE VIDEO CONFIG`，作者 `Yushichadao` 与 GitHub 链接在 PAGE INFO 固定展示，GUI 只读且配置加载层强制覆盖。B站和来源网址只展示在 GUI 页面。

如果要先确认浏览器和 ffmpeg 正常，可以跑小样（小样不用于最终成片）：

```bash
npm run render:sample
```

### 5. 检查配置并一键成片

```bash
npm run config:check
npm run render:config
```

`config:check` 只打印将要执行的命令和选中的码位范围，不生成文件。`render:config` 会依次完成采集、片头片尾、最终合成和分段输出，成功时最后一行是 `RENDER_DONE ...`，成片在配置里的 `compositor.output` 路径，默认是 `build/unicode-final.mp4`。

分段输出可在 GUI 的 `05 / COMPOSITOR` 区调节：`SPLIT OUTPUT` 开关、`NO SPLIT` 快捷按钮、`MAX HOURS / PART` 小时数、`SPLIT PATTERN (OPTIONAL)` 文件名模板。关闭开关或点 `NO SPLIT` 后导出的配置里 `segmentMaxHours` 为 `0`，`render:config` 不会生成分段文件。对应 JSON 字段是 `compositor.segmentMaxHours`（`0` 表示关闭分段）、`compositor.segmentOutput`（可选，必须包含 `%03d`）。默认 `9.9` 小时，实际切分点会再留 2 分钟关键帧余量，避免平台按整 10 小时判超时不通过。默认分段文件名是 `build/unicode-final-part-000.mp4`、`build/unicode-final-part-001.mp4` ...。也可以单独运行 `npm run render:split`，或用 `node tools/split-video.mjs --config video-config.json --max-hours 5` 临时改时长；`--segment-seconds 120` 可以直接按秒切分，方便测试。

分段默认按 B 站友好参数输出：视频流保持复制（不重新编码、不丢帧），音轨统一为 AAC 44.1 kHz / 128 kbps 立体声，MP4 时基统一为 `1000`，时间戳归零并启用 `faststart`。脚本还会在切完后用 ffprobe 逐段核对总帧数，不一致会报 `SPLIT_FRAME_MISMATCH` 并退出。对已上传的 `BV1yKCgzcEB6` 公开转码流实测：第一P `287980` 帧（本地 `288000`，少 20 帧），第二P/第三P 各 `288000` 帧，第四P `250362` 帧，后三段与本地完全一致；四段合计 `1114342` 帧，比本地少 20 帧。丢帧只发生在旧第一P，该文件在切分后带负 DTS 和编辑列表；当前脚本的 `-avoid_negative_ts make_zero`、AAC 音轨和 `1000` 时基就是针对这一路径。需要复现修复时，用当前脚本重新生成分段并重新上传后再逐段数包。

旧的 `render:supervise`、`render:all`、`render:intro`、`render:mux` 仍然可以单独使用；`render:config` 只是把同一套脚本串起来，并统一读取 `video-config.json`。全量渲染会生成 1,114,112 帧，耗时长、磁盘占用大；自定义小范围更适合先试跑。

内存与并行方面，GUI 的 `03 / COLLECTOR` 提供 `SHARDS`（总分片）、`PARALLEL`（最大同时运行数）、`STAGGER SEC`（启动间隔）、`MEMORY NEED MB`（`0` = 按物理内存自动，`-1` = 不等待，`>0` = 指定 MB）。自动阈值是物理内存的 20%，最低 256 MB、最高 3200 MB。`RECOMMENDED` 预设为 SHARDS 1 / PARALLEL 1 / BATCH 6000 / NEED MB 0 自动 / SPLIT 9.9H；`SERIAL LOW MEMORY` 为 SHARDS 1 / PARALLEL 1 / BATCH 1000 / NEED MB -1；`HIGH MEMORY` 为 SHARDS 3 / PARALLEL 2 / STAGGER 90 / NEED MB 0 自动。ffmpeg 固定 `-threads 2`，采集时逐帧写盘，不需要一次性把全码位装进内存；低内存机器直接用推荐或串行预设即可。

低内存或后台任务受限环境（例如 2 GB 内存、单次后台任务约 6 分钟被回收）按下面的方式拆开做，不要一次跑全量：

```bash
python -m pip install -r requirements.txt
python tools/export-codecharts.py --start 0x4E00 --end 0x4E1F --skip-fonts
node tools/capture-unicode.mjs segment --start 0 --count 1800 --batch 1800
```

`requirements.txt` 现在包含 `brotli`，否则 `fontTools` 写 `.woff2` 会在干净环境里报 `No module named brotli`。`export-codecharts.py` 的 `--start` / `--end` 只导出指定码位，输出文件带 `-range-XXXX-XXXX` 后缀，不会覆盖全量分片；`--skip-fonts` 跳过字体子集重写，`--path-cache-limit` 可进一步减小路径缓存。导出器现在按码位数值排序生成分片，避免旧版字典序边界造成漏字。查看器加载器默认顺序加载分片，添加 `?lowmem=1`（或设置 `localStorage.unicode.lowmem=1`）后只保留当前分片，避免两片约 111 MB 字形同时占满内存。受限环境用 `segment --start N --count 1800` 一段一段渲染，最后再按 `render:concat` 的流程合并。

## 直接运行页面

仓库已经带了 `unicode-data.js` 和 `radical-data.js`，所以不下载额外数据也能启动查看器：

```bash
python tools/serve.py
```

或者用任意静态服务器：

```bash
python -m http.server 8000
```

打开 <http://localhost:8000>。公开落地页的部署目录带有完整字形层，但只按当前码位加载所需分片；本地要显示完整 CodeCharts.pdf 字形库，需要使用者自己下载 PDF 并用仓库工具生成字形分片和三个 PDF 字体子集。它们都不随仓库分发，原因见 `THIRD_PARTY_NOTICES.md`。

画布左侧中部的 `J / CHART NOTES` 是 CodeCharts 风格的注释区，分别用 `=` 显示当前码位别名、`·` 显示类别、`→` 显示分解或码位提示。PDF 字体子集按需通过 `@font-face` 加载，不在页面头部预加载，避免本地静态服务器把 WOFF2 返回成 `application/octet-stream` 时产生资源类型错误；渲染器复用同一个页面，因此视频帧里也会出现该区域。

字体使用边界：PDF 字形及本地提取出的字体、字形路径数据仅用于展示、学习与个人研究，非商业使用；不得随仓库、落地页或其他公开产品分发。商业使用需另行取得字体权利人授权。

页面功能：

- 逐码位播放、暂停、单步、跳首尾。
- 按码位、名称或字符搜索。
- 按字符集、平面、区块、文字系统、加入版本、通用类别筛选。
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
video-config.html             视频配置 GUI
atlas.css / atlas.js          查看器样式与逻辑
unicode-data.js               UCD 18.0 精简数据
radical-data.js               部首数据
chart-glyphs.js               字形分片入口桩
chart-index.js                轻量字形索引
chart-glyphs-loader.js        字形分片加载器
sw.js                         字形分片浏览器缓存
REFERENCE-ONLY.md             非商用参考展示声明
BILIBILI-TIMESTAMPS.md        B站置顶跳转表（17 平面 + 完整 430 段）
THIRD_PARTY_NOTICES.md        第三方来源与许可
.gitattributes                Windows 批处理换行规则
一键安装环境.bat              Windows 环境安装器
一键启动.bat                  Windows 本地看板启动器
一键GUI.bat                   Windows GUI 启动器
一键完整字形.bat              Windows 完整字形生成器
tools/bootstrap.mjs           跨平台环境检查 / 安装 / 启动 / 字形入口
tools/run-python.mjs          跨平台 Python 3 启动器
tools/serve.py                本地静态服务器
tools/fetch-data.py           下载 UCD.zip、CodeCharts.pdf 和通用 BGM
tools/build-unicode-data.py   UCD 文本 -> unicode-data.js
tools/export-codecharts.py    CodeCharts.pdf -> 字形分片 / 部首数据
tools/video-config.mjs        配置解析 / 码位范围 / 校验
tools/capture-unicode.mjs     Playwright 截图 + 分段编码
tools/capture-intro-outro.mjs 片头 / 片尾生成
tools/encode-frames.mjs       已有帧目录的独立编码器
tools/supervise-render.mjs    多分片渲染监督器
tools/mux-video.mjs           片头/正片/片尾/BGM 最终合成
tools/render-video.mjs        按配置串联采集、片头片尾与合成
tools/smoke-test.mjs          数据覆盖与资源完整性检查
```

`chart-glyphs-0.js` 到 `chart-glyphs-6.js` 以及三个 `pdf-*.woff2` 不随仓库分发：它们由使用者从自己下载的 `CodeCharts.pdf` 本地生成，仅供展示、学习与个人研究，非商业使用。

公开落地页的部署目录带有完整字形层，但只加载当前码位所在分片（约 110 MB），之后由浏览器缓存复用；跳到其他分片时再按需加载。本地生成后刷新页面，就是与 PDF Code Charts 一致的字形。重新生成字形后，必须同步 `tools/export-codecharts.py` 的 `CHUNK_VERSION`、`chart-glyphs-loader.js` 的 `?v=`，以及 `index.html` 中页面资源与 `sw.js` 注册的 `?v=`。这些值当前都是 `170`；不一致时一年不可变缓存不会更新。

## 从零开始完整步骤

```bash
npm run setup
npm run fonts
npm start
```

`data:charts` 会生成约 700 MB 的字形分片，耗时取决于机器；只改页面样式不需要跑它。

视频渲染有强制字体门槛：`PressStart2P.woff2` 与三个 `pdf-*.woff2` 必须存在并在浏览器中成功加载。缺任何一个时，`render-video.mjs`、`supervise-render.mjs`、GUI 和抓帧器都会直接失败，提示先运行 `npm run fonts`（必要时先 `npm run setup`）；不会使用系统字体回退出片。页面预览与视频成片是两套口径：预览可以在没有 PDF 字形层时显示占位，但成片不允许。

### 干净 clone 自检

用户从仓库自己搭建时，按下面顺序确认每一层都能独立通过：

```bash
npm ci
npm test
node --check atlas.js
python -m py_compile tools/*.py
python tools/fetch-data.py --skip-charts
npm run data:build
python tools/serve.py
```

`npm test` 在干净 clone 中会通过：未生成的 `chart-glyphs-*.js` 和 `pdf-*.woff2` 会打印提示，而不是判为失败。这一步完成后，页面、UCD 数据和静态服务器已经可用；字形会显示为系统字体回退。继续生成完整 PDF 字形层：

```bash
python tools/fetch-data.py
npm run data:charts
```

预期产物：

```text
18.0.0/ucd/                          UCD 原始文本
18.0.0/charts/CodeCharts.pdf         PDF 字形来源
unicode-data.js                      UCD 18.0 派生数据
radical-data.js                      部首数据
chart-glyphs-0.js ... chart-glyphs-6.js
chart-index.js                       轻量字形索引
pdf-unihaninfo.woff2
pdf-cjkradicals.woff2
pdf-sealradicals.woff2
```

这些生成物都不提交 Git。生成后刷新本地页面，元数据里的 `FONT` 会从 `SYSTEM FONT / NO PDF LAYER` 变成 PDF 字体名或 `PDF CHART REFERENCE`。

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

这一步会写出 `chart-glyphs-0.js` ～ `chart-glyphs-6.js`、`chart-index.js`、`chart-glyphs-loader.js` 和 `radical-data.js`；`pdf-*.woff2` 也会在本地生成。生成后刷新本地页面即可看到 PDF 字形。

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

先跑小样确认环境（小样不用于最终成片）：

```bash
npm run render:sample
```

只跑一段是调试用途：

```bash
npm run render:segment
```

完整正片二选一。多分片监督器会自动拼接出 `unicode-full.mp4`，通常更稳：

```bash
npm run render:supervise
```

单进程全量渲染也会输出 `unicode-full.mp4`：

```bash
npm run render:all
```

`render:concat` 只在手动分段渲染中断后需要重新拼接时使用；正常走上面两条之一不需要再手动合并。

生成片头 / 片尾：

```bash
npm run render:intro
```

分段输出默认在 `build/` 下：`build/sample/`、`build/segments/`、`build/logs/`；片头、片尾和监督器合成的 `unicode-full.mp4` 在仓库根目录，最终成片在 `build/unicode-final.mp4`。视频、BGM 和这些目录都不会进仓库。

全量渲染会生成 1,114,112 帧，耗时和磁盘占用都很大。不要指望几分钟跑完。

最后合成片头、正片、片尾和 BGM：

```bash
npm run render:mux
```

脚本会按 `intro.mp4` → `unicode-full.mp4` → `outro.mp4` 生成 `build/mux/video-list.txt`，再输出 `build/unicode-final.mp4`。它使用 `FFMPEG` 环境变量，找不到时回退到 `PATH` 里的 `ffmpeg`。配乐默认按原样复制音轨（`-c:a copy`），保持 MP3 声音不被重新编码；只有在你明确需要 AAC 时才加 `--aac`。

BGM 默认读 `bgm/UFM.mp3`，不在仓库里。它是 Unicode 快闪圈通用素材，来源仓库：<https://github.com/1-PT-AxH-RV-0/unicode-flash-generator>。运行 `npm run bgm:fetch` 可从上游下载并校验 SHA-256；双击 `一键完整字形.bat` 时也会自动下载。

可用 `--bgm` 指定别的文件，或用 `--no-audio` 输出无声版：

```bash
npm run bgm:fetch
npm run render:mux -- --bgm /path/to/your.mp3
npm run render:mux -- --bgm /path/to/your.m4a --aac
npm run render:mux -- --no-audio
```

音频不随仓库分发，实际使用范围请自行确认；做视频时也可以用自己有授权的音乐或原创音乐。细节见 `THIRD_PARTY_NOTICES.md`。

如果用非私用区版本，片头片尾是 `intro-nopua.mp4` / `outro-nopua.mp4`，加 `--nopua` 即可。

## 数据和实现

属性数据来自 Unicode Character Database 18.0，包括 `UnicodeData.txt`、`Blocks.txt`、`DerivedAge.txt`、`Scripts.txt`、`EastAsianWidth.txt` 等。

本地工具链从 `CodeCharts.pdf` 中导出 SVG 路径，保留 PDF 里的字体和来源标签；该链路仅用于本地展示、学习与个人研究，不构成字体授权。CJK、西夏、女真、印章等部分还接了对应的部首和来源字形数据。没有标准字形的码位会明确标成 `RESERVED` / `NONCHARACTER`，不会拿其他字符冒充。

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
5. 改渲染：`video-config.html` 负责配置入口，`tools/video-config.mjs` 负责范围解析，`tools/capture-unicode.mjs` 负责截图，`tools/capture-intro-outro.mjs` 负责片头片尾，`tools/render-video.mjs` 负责串联流程。
6. 每次改完运行 `npm test`，CI 也会跑同样的检查。

测试覆盖：

```bash
npm test
```

它会检查数据规模、353 个命名区块、430 个连续显示段、页面入口、ABOUT 面板接线和仓库自带资源；不随仓库分发的字形分片与 PDF 字体只打印提示。CI 在 `.github/workflows/check.yml` 里跑同样的检查。

## 复现失败时的修复指引

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 启动时提示缺 Node / Python / Playwright / Python 依赖 | `tools/bootstrap.mjs` 检测到缺口 | 按窗口打印的命令运行 `npm run setup`；随后 `npm run doctor` 复查。`ffmpeg` / `ffprobe` 需按提示自己安装 |
| 公开站的 `video-config.html` 只显示 LOCAL RUNTIME REQUIRED | 那是静态说明页，不是本机渲染服务 | 运行 `npm run start:gui` 或双击 `一键GUI.bat`，再打开 <http://127.0.0.1:8787/video-config.html> |
| `npm test` 报 `missing file: pdf-*.woff2` | 这三个字体由 `CodeCharts.pdf` 本地生成，按许可不随仓库分发 | 先跑 `python tools/fetch-data.py` 和 `npm run data:charts`；只改页面时忽略提示即可，当前 smoke test 不会因此失败 |
| 渲染报 `REQUIRED FONTS MISSING` 或 `REQUIRED FONTS NOT INSTALLED/LOADED` | 视频任务禁止系统字体回退，四个必需字体未全部就位 | 运行 `npm run fonts`，必要时先 `npm run setup`，然后用 `npm run check:env` 复查 |
| `render:supervise` 报 `ffmpeg not found` 或找不到作者本机路径 | 渲染脚本只认 `FFMPEG` 环境变量或 `PATH` | 设置 `FFMPEG=/path/to/ffmpeg`，或把 `ffmpeg` 放进 `PATH`；不要用写死的绝对路径 |
| `render:mux` 报 `missing BGM` | `bgm/UFM.mp3` 不随仓库分发 | 先跑 `npm run bgm:fetch`；也可用 `--bgm` 指向自备音频，或用 `--no-audio`；详见 `THIRD_PARTY_NOTICES.md` |
| 续跑后的某段仍有旧加载框或旧画面 | `KEEP FRAMES` 保留了旧截图，片段 MP4 又只按存在性和帧数判定有效 | 在 GUI 渲染控制填 `seg_0000000_0006000` 这样的段名并点 `REBUILD SEGMENT`，或调用 `POST /api/render/invalidate-segment`；它只删除该段 MP4/帧并标记失效，其他段保留 |
| 4 编码并发卡住且 `encode.lock.0~3` 不消失 | 进程被强杀后留下不含 PID 的僵死锁文件 | 当前锁会写入 PID 并自动清理无主锁；旧版本任务可直接删除这些锁文件，无需清空片段 |
| 生成字形后页面仍是系统字体 | `CHUNK_VERSION` 与页面 `?v=` 不一致，不可变缓存未更新 | 同步 `tools/export-codecharts.py` 的 `CHUNK_VERSION`、`chart-glyphs-loader.js` 和 `index.html` 里的 `?v=`；当前字形分片为 `182`，数据层为 `171` |
| 双击 `.bat` 后提示 `is not recognized as an internal or external command`，或中文提示变成乱码 | 旧版 Release ZIP 的 `.bat` 是 LF 换行，中文全角标点在 cmd 的 DBCS 代码页下会被误拆；当前 `v3.0.0` 已修复 | 重新下载 Release `v3.0.0` 的 Source code (ZIP)；暂不重下时按“不想敲命令”里的 PowerShell 步骤启动 |

这些检查已经写进脚本和 CI；从 GitHub clone 后按“干净 clone 自检”执行即可，不需要改源码。

## 已知限制

- 完整字形分片和 PDF 字体不随仓库分发，必须由使用者本地自行提取。
- 页面需要通过 HTTP 打开；直接用 `file://` 可能加载不了分片。
- 没有分片时页面预览只显示占位字形；视频渲染会直接失败，不会使用系统字体回退。
- 全量渲染依赖本机磁盘空间和 ffmpeg 性能。
- 视频和 BGM 不随仓库分发。

## 许可

仓库代码使用 MIT 许可，见 `LICENSE`。

Unicode 数据、Code Charts、字体和 Python 依赖的授权情况见 `THIRD_PARTY_NOTICES.md`。PDF 字形与本地提取字体仅用于展示、学习与非商业个人研究；仓库不授予字体许可，也不提供字库下载。使用或再分发前请确认 Unicode Terms of Use 以及 PyMuPDF、fontTools 等依赖的许可。
