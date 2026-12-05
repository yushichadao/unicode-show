# 第三方来源与许可

这个仓库包含或依赖以下第三方内容。仓库自身的代码使用 MIT 许可，见 `LICENSE`。

## Unicode 数据与字形

- Unicode Character Database 18.0：<https://www.unicode.org/Public/18.0.0/ucd/>
- The Unicode Standard 18.0 Code Charts：<https://www.unicode.org/Public/18.0.0/charts/>
- Unicode 版权与使用条款：<https://www.unicode.org/copyright.html>

`unicode-data.js`、`radical-data.js`、`chart-glyphs-*.js` 以及 `pdf-*.woff2` 都是从上述 Unicode 资料生成的派生数据。Unicode, Inc. 保留 Unicode 数据与代码图表的版权；使用、再分发或修改前请阅读 Unicode Terms of Use。

## 字体

- `PressStart2P.woff2`：Press Start 2P，作者 CodeMan38，SIL Open Font License 1.1。
- `pdf-unihaninfo.woff2`、`pdf-cjkradicals.woff2`、`pdf-sealradicals.woff2`：从 Unicode Code Charts PDF 提取的字体子集，随 Unicode 图表资料一起使用。

## Python 依赖

- PyMuPDF：AGPL-3.0 或商业许可。它只用于本地生成字形，不随仓库分发。
- fontTools：MIT。

## 视频与音频

仓库不包含最终视频，也不包含 BGM 文件。视频中的 `UFM.mp3` 需要使用者自行取得并确认授权。
