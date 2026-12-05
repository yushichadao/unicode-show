# Reference Only / 仅作参考展示

**REFERENCE ONLY. The source font licenses are highly restrictive. No reuse or redistribution rights to the chart artwork or font designs are granted.**

本仓库和公开落地页中的 Code Charts 字形仅用于**展示、学习与个人研究，非商业使用**。字体和字形数据的权利归各自字体作者或权利人所有。本仓库不提供字体许可，也不提供可下载字库。

## 来源

- Unicode Character Database 18.0：<https://www.unicode.org/Public/18.0.0/ucd/>
- The Unicode Standard 18.0 Code Charts：<https://www.unicode.org/Public/18.0.0/charts/>
- Code Charts 帮助页：<https://www.unicode.org/charts/About.html>
- Unicode 字体贡献者致谢：<https://www.unicode.org/charts/fonts.html>
- Unicode 版权与使用条款：<https://www.unicode.org/copyright.html>
- Unicode FAQ，关于是否允许从 Code Charts 提取 glyphs/fonts：<https://www.unicode.org/faq/font_keyboard.html#19>

Unicode Terms of Use 规定，PDF code charts 不属于 Unicode Data Files；未经许可不得从任何 Unicode Products，包括 Unicode Code Charts，复制或提取字体或字体数据。Code Charts 中使用的字体由不同字体设计者提供并归其所有，多数仅在限制许可下用于记录 Unicode 标准。

## 仓库内容

本仓库只包含：

- 可完整重建数据和字形工具链的脚本；
- UCD 派生数据；
- 查看器页面、样式和逻辑；
- 文档、测试与来源声明。

本仓库**不包含**：

- `CodeCharts.pdf`；
- `pdf-unihaninfo.woff2`、`pdf-cjkradicals.woff2`、`pdf-sealradicals.woff2`；
- `chart-glyphs-0.js` 到 `chart-glyphs-6.js`；
- 从 PDF 提取出的字体文件、字形路径数据或其他可下载字库。

## 本地生成

需要完整 PDF 字形层时，使用者应自行下载官方 `CodeCharts.pdf`，并使用仓库内工具在本地生成字体子集和字形分片。生成结果仅用于本地展示、学习与个人研究，非商业使用；不得随仓库再分发。线上落地页的字形层由部署目录单独提供，仅作为该页展示内容加载，不提供独立下载。

## 落地页与视频

公开落地页 <https://cub3d-editor.cn/unicode-show/> 用于展示视觉效果，部署目录单独带有字形层，不提供字体下载，也不把这些文件放进 GitHub 仓库。视频中的 Code Charts 字形同样仅用于非商业展示与学习。任何商业使用、再分发或产品集成，都需要另行取得相关字体权利人的授权。

## 许可边界

仓库自身代码使用 MIT 许可，见 `LICENSE`。MIT 只覆盖仓库自有代码，不覆盖 Code Charts、PDF 字体、提取出的字体数据或任何第三方素材。完整第三方来源与许可说明见 `THIRD_PARTY_NOTICES.md`。
