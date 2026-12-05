# 第三方来源与许可

这个仓库自身的代码使用 MIT 许可，见 `LICENSE`。MIT 只覆盖仓库自有代码，不覆盖下列任何第三方内容；不要把这份 MIT 许可理解为对整个仓库所有文件的授权。

## 使用声明

Code Charts 字形、从 PDF 提取的字体子集和字形路径数据**仅用于展示、学习与个人研究，非商业使用**。仓库和落地页不提供可下载字库，也不授予任何字体许可。任何商业使用、再分发或公开产品集成，都需要另行取得相关字体权利人的授权。参见 `REFERENCE-ONLY.md`。

## Unicode 数据（可随仓库分发）

- Unicode Character Database 18.0：<https://www.unicode.org/Public/18.0.0/ucd/>
- Unicode License v3：<https://www.unicode.org/license.txt>

`unicode-data.js` 是从 UCD 文本文件生成的派生数据。UCD 属于 Unicode Data Files，适用宽松的 Unicode License v3：允许使用、复制、修改、发布、分发，条件是保留版权与许可声明。`radical-data.js` 中的码位、名称等事实性数据同样来自 UCD。

## Code Charts 字形（不随仓库分发）

- The Unicode Standard 18.0 Code Charts：<https://www.unicode.org/Public/18.0.0/charts/>
- Code Charts 帮助页的 Terms of Use：<https://unicode.org/charts/About.html>
- Unicode 版权与使用条款：<https://www.unicode.org/copyright.html>

Unicode Terms of Use 02.2 明确把 PDF code charts 排除在 Unicode Data Files 之外；03.2.2 规定不得从任何 Unicode 产品（包括 Code Charts）复制或提取字体或字体数据；Code Charts 帮助页进一步说明，图表所用字体由多位字体设计者提供、权利归各自所有者，未经字体所有者许可不得提取、复制、修改或分发。

因此本仓库**不包含**下列文件，它们由使用者在本地从自己下载的 `CodeCharts.pdf` 生成，仅供展示、学习与个人研究，非商业使用；不得随仓库再分发。线上落地页的字形层由部署目录单独提供，仅作为该页展示内容加载，不提供独立下载：

- `chart-glyphs-0.js` 到 `chart-glyphs-6.js`（从 PDF 字形轮廓导出的路径数据）
- `pdf-unihaninfo.woff2`、`pdf-cjkradicals.woff2`、`pdf-sealradicals.woff2`（从 PDF 内嵌字体提取的子集，内部名分别为 `UnihanInfo`、`CJKRadicals`、`CMEXShuowenSeal`）

生成入口是 `npm run data:charts`。刷新页面后字形是否完整取决于这些文件是否在本地生成；公开落地页 <https://cub3d-editor.cn/unicode-show/> 的部署目录带有这些文件，首次加载较大，之后由浏览器缓存。

## 字体

- `PressStart2P.woff2`：Press Start 2P 3.000，版权 2012 The Press Start 2P Project Authors (cody@zone38.net)，保留字体名 "Press Start 2P"，SIL Open Font License 1.1。字体元数据 ID 14 指向 <http://scripts.sil.org/OFL>。随字体分发时应保留版权声明与 OFL 全文：<https://openfontlicense.org/open-font-license-official-text/>

上面三个 `pdf-*.woff2` 的授权见上一节，不随仓库分发；本地提取后也仅限展示、学习与非商业个人研究，不构成字体许可。

## 生成工具依赖

- PyMuPDF：AGPL-3.0 或商业许可。只在本地把 PDF 转成字形数据；由于 AGPL 的传染性，若把这套生成流程作为服务对外提供，需要另行评估授权。
- fontTools：MIT。

## 视频与音频

仓库不包含最终视频，也不包含 BGM 文件。视频中的 `UFM.mp3` 需要使用者自行取得并确认授权。视频与页面中的 PDF 字形仅用于非商业展示与学习；商业发布、再分发或产品集成需要另行取得字体权利人授权，本仓库不代替你做这个判断。
