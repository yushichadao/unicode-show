# Unicode 18.0 全码位分段时间表

供 B 站视频置顶评论跳转回仓库使用；仓库主体是网页查看器和数据生成工具。时间按 10 fps、片头 15.0 秒计算；共 430 段，其中 UCD 18.0 命名区块 353 段，未分配 / 非字符区间 77 段。总时长 30:57:16.2。

仓库：https://github.com/yushichadao/unicode-show
落地页：https://cub3d-editor.cn/unicode-show/
字形与字体边界：https://github.com/yushichadao/unicode-show/blob/main/REFERENCE-ONLY.md

## 平面跳转（置顶评论短版）

```text
跳着看按这个来（10fps，片头 15 秒）：
00:00:00 片头 U+0000
00:00:15 平面 0 U+0000–U+FFFF
01:49:28 平面 1 U+10000–U+1FFFF
03:38:42 平面 2 U+20000–U+2FFFF
05:27:55 平面 3 U+30000–U+3FFFF
07:17:09 平面 4 U+40000–U+4FFFF
09:06:23 平面 5 U+50000–U+5FFFF
10:55:36 平面 6 U+60000–U+6FFFF
12:44:50 平面 7 U+70000–U+7FFFF
14:34:03 平面 8 U+80000–U+8FFFF
16:23:17 平面 9 U+90000–U+9FFFF
18:12:31 平面 10 U+A0000–U+AFFFF
20:01:44 平面 11 U+B0000–U+BFFFF
21:50:58 平面 12 U+C0000–U+CFFFF
23:40:11 平面 13 U+D0000–U+DFFFF
25:29:25 平面 14 U+E0000–U+EFFFF
27:18:39 平面 15 U+F0000–U+FFFFF
29:07:52 平面 16 U+100000–U+10FFFF
30:57:06 片尾 U+10FFFF
完整 430 段起止时间见仓库：https://github.com/yushichadao/unicode-show/blob/main/BILIBILI-TIMESTAMPS.md
```

## 完整 430 段

说明：格式为“开始时间-结束时间 汉语翻译（英文原文）”。

```text
00:00:00.0-00:00:15.0 片头：固定 U+0000（INTRO / U+0000）
00:00:15.0-01:49:28.6 平面 0 U+0000–U+FFFF（PLANE 0）
01:49:28.6-03:38:42.2 平面 1 U+10000–U+1FFFF（PLANE 1）
03:38:42.2-05:27:55.8 平面 2 U+20000–U+2FFFF（PLANE 2）
05:27:55.8-07:17:09.4 平面 3 U+30000–U+3FFFF（PLANE 3）
07:17:09.4-09:06:23.0 平面 4 U+40000–U+4FFFF（PLANE 4）
09:06:23.0-10:55:36.6 平面 5 U+50000–U+5FFFF（PLANE 5）
10:55:36.6-12:44:50.2 平面 6 U+60000–U+6FFFF（PLANE 6）
12:44:50.2-14:34:03.8 平面 7 U+70000–U+7FFFF（PLANE 7）
14:34:03.8-16:23:17.4 平面 8 U+80000–U+8FFFF（PLANE 8）
16:23:17.4-18:12:31.0 平面 9 U+90000–U+9FFFF（PLANE 9）
18:12:31.0-20:01:44.6 平面 10 U+A0000–U+AFFFF（PLANE 10）
20:01:44.6-21:50:58.2 平面 11 U+B0000–U+BFFFF（PLANE 11）
21:50:58.2-23:40:11.8 平面 12 U+C0000–U+CFFFF（PLANE 12）
23:40:11.8-25:29:25.4 平面 13 U+D0000–U+DFFFF（PLANE 13）
25:29:25.4-27:18:39.0 平面 14 U+E0000–U+EFFFF（PLANE 14）
27:18:39.0-29:07:52.6 平面 15 U+F0000–U+FFFFF（PLANE 15）
29:07:52.6-30:57:06.2 平面 16 U+100000–U+10FFFF（PLANE 16）
30:57:06.2-30:57:16.2 片尾（OUTRO / U+10FFFF）

【逐区块时间分配】
00:00:15.0-00:00:27.8 基本拉丁字母（Basic Latin）
00:00:27.8-00:00:40.6 拉丁字母补充-1（Latin-1 Supplement）
00:00:40.6-00:00:53.4 拉丁字母扩展-A（Latin Extended-A）
00:00:53.4-00:01:14.2 拉丁字母扩展-B（Latin Extended-B）
00:01:14.2-00:01:23.8 国际音标扩展（IPA Extensions）
00:01:23.8-00:01:31.8 间隔修饰字母（Spacing Modifier Letters）
00:01:31.8-00:01:43.0 组合附加符号（Combining Diacritical Marks）
00:01:43.0-00:01:57.4 希腊字母与科普特字母（Greek and Coptic）
00:01:57.4-00:02:23.0 西里尔字母（Cyrillic）
00:02:23.0-00:02:27.8 西里尔字母补充（Cyrillic Supplement）
00:02:27.8-00:02:37.4 亚美尼亚字母（Armenian）
00:02:37.4-00:02:48.6 希伯来字母（Hebrew）
00:02:48.6-00:03:14.2 阿拉伯字母（Arabic）
00:03:14.2-00:03:22.2 叙利亚字母（Syriac）
00:03:22.2-00:03:27.0 阿拉伯字母补充（Arabic Supplement）
00:03:27.0-00:03:33.4 塔纳字母（Thaana）
00:03:33.4-00:03:39.8 恩科字母（NKo）
00:03:39.8-00:03:46.2 撒马利亚字母（Samaritan）
00:03:46.2-00:03:49.4 曼达字母（Mandaic）
00:03:49.4-00:03:51.0 叙利亚字母补充（Syriac Supplement）
00:03:51.0-00:03:55.8 阿拉伯字母扩展-B（Arabic Extended-B）
00:03:55.8-00:04:05.4 阿拉伯字母扩展-A（Arabic Extended-A）
00:04:05.4-00:04:18.2 天城文（Devanagari）
00:04:18.2-00:04:31.0 孟加拉文（Bengali）
00:04:31.0-00:04:43.8 古尔穆奇文（Gurmukhi）
00:04:43.8-00:04:56.6 古吉拉特文（Gujarati）
00:04:56.6-00:05:09.4 奥里亚文（Oriya）
00:05:09.4-00:05:22.2 泰米尔文（Tamil）
00:05:22.2-00:05:35.0 泰卢固文（Telugu）
00:05:35.0-00:05:47.8 卡纳达文（Kannada）
00:05:47.8-00:06:00.6 马拉雅拉姆文（Malayalam）
00:06:00.6-00:06:13.4 僧伽罗文（Sinhala）
00:06:13.4-00:06:26.2 泰文（Thai）
00:06:26.2-00:06:39.0 老挝文（Lao）
00:06:39.0-00:07:04.6 藏文（Tibetan）
00:07:04.6-00:07:20.6 缅甸文（Myanmar）
00:07:20.6-00:07:30.2 格鲁吉亚字母（Georgian）
00:07:30.2-00:07:55.8 韩文字母（Jamo）（Hangul Jamo）
00:07:55.8-00:08:34.2 埃塞俄比亚文（Ethiopic）
00:08:34.2-00:08:37.4 埃塞俄比亚文补充（Ethiopic Supplement）
00:08:37.4-00:08:47.0 切罗基字母（Cherokee）
00:08:47.0-00:09:51.0 加拿大原住民统一音节文字（Unified Canadian Aboriginal Syllabics）
00:09:51.0-00:09:54.2 欧甘字母（Ogham）
00:09:54.2-00:10:03.8 卢恩字母（Runic）
00:10:03.8-00:10:07.0 他加禄文（Tagalog）
00:10:07.0-00:10:10.2 哈努诺文（Hanunoo）
00:10:10.2-00:10:13.4 布希德文（Buhid）
00:10:13.4-00:10:16.6 塔格班瓦文（Tagbanwa）
00:10:16.6-00:10:29.4 高棉文（Khmer）
00:10:29.4-00:10:47.0 蒙古文（Mongolian）
00:10:47.0-00:10:55.0 加拿大原住民统一音节文字扩展（Unified Canadian Aboriginal Syllabics Extended）
00:10:55.0-00:11:03.0 林布文（Limbu）
00:11:03.0-00:11:07.8 傣耶文（Tai Le）
00:11:07.8-00:11:17.4 新傣仂文（New Tai Lue）
00:11:17.4-00:11:20.6 高棉文符号（Khmer Symbols）
00:11:20.6-00:11:23.8 布吉文（Buginese）
00:11:23.8-00:11:38.2 傣坦文（Tai Tham）
00:11:38.2-00:11:46.2 组合附加符号扩展（Combining Diacritical Marks Extended）
00:11:46.2-00:11:59.0 巴厘文（Balinese）
00:11:59.0-00:12:05.4 巽他文（Sundanese）
00:12:05.4-00:12:11.8 巴塔克文（Batak）
00:12:11.8-00:12:19.8 雷普查文（Lepcha）
00:12:19.8-00:12:24.6 奥尔奇基文（Ol Chiki）
00:12:24.6-00:12:26.2 西里尔字母扩展-C（Cyrillic Extended-C）
00:12:26.2-00:12:31.0 格鲁吉亚字母扩展（Georgian Extended）
00:12:31.0-00:12:32.6 巽他文补充（Sundanese Supplement）
00:12:32.6-00:12:37.4 吠陀符号扩展（Vedic Extensions）
00:12:37.4-00:12:50.2 语音符号扩展（Phonetic Extensions）
00:12:50.2-00:12:56.6 语音符号扩展补充（Phonetic Extensions Supplement）
00:12:56.6-00:13:03.0 组合附加符号补充（Combining Diacritical Marks Supplement）
00:13:03.0-00:13:28.6 拉丁字母扩展附加（Latin Extended Additional）
00:13:28.6-00:13:54.2 希腊字母扩展（Greek Extended）
00:13:54.2-00:14:05.4 通用标点（General Punctuation）
00:14:05.4-00:14:10.2 上标与下标（Superscripts and Subscripts）
00:14:10.2-00:14:15.0 货币符号（Currency Symbols）
00:14:15.0-00:14:19.8 符号用组合附加符号（Combining Diacritical Marks for Symbols）
00:14:19.8-00:14:27.8 字母状符号（Letterlike Symbols）
00:14:27.8-00:14:34.2 数字形式（Number Forms）
00:14:34.2-00:14:45.4 箭头（Arrows）
00:14:45.4-00:15:11.0 数学运算符（Mathematical Operators）
00:15:11.0-00:15:36.6 杂项技术符号（Miscellaneous Technical）
00:15:36.6-00:15:43.0 控制字符图示（Control Pictures）
00:15:43.0-00:15:46.2 光学字符识别符号（Optical Character Recognition）
00:15:46.2-00:16:02.2 带圈字母数字（Enclosed Alphanumerics）
00:16:02.2-00:16:15.0 制表符（Box Drawing）
00:16:15.0-00:16:18.2 区块元素（Block Elements）
00:16:18.2-00:16:27.8 几何图形（Geometric Shapes）
00:16:27.8-00:16:53.4 杂项符号（Miscellaneous Symbols）
00:16:53.4-00:17:12.6 装饰符号（Dingbats）
00:17:12.6-00:17:17.4 杂项数学符号-A（Miscellaneous Mathematical Symbols-A）
00:17:17.4-00:17:19.0 补充箭头-A（Supplemental Arrows-A）
00:17:19.0-00:17:44.6 盲文点字（Braille Patterns）
00:17:44.6-00:17:57.4 补充箭头-B（Supplemental Arrows-B）
00:17:57.4-00:18:10.2 杂项数学符号-B（Miscellaneous Mathematical Symbols-B）
00:18:10.2-00:18:35.8 补充数学运算符（Supplemental Mathematical Operators）
00:18:35.8-00:19:01.4 杂项符号与箭头（Miscellaneous Symbols and Arrows）
00:19:01.4-00:19:11.0 格拉哥里字母（Glagolitic）
00:19:11.0-00:19:14.2 拉丁字母扩展-C（Latin Extended-C）
00:19:14.2-00:19:27.0 科普特字母（Coptic）
00:19:27.0-00:19:31.8 格鲁吉亚字母补充（Georgian Supplement）
00:19:31.8-00:19:39.8 提非纳字母（Tifinagh）
00:19:39.8-00:19:49.4 埃塞俄比亚文扩展（Ethiopic Extended）
00:19:49.4-00:19:52.6 西里尔字母扩展-A（Cyrillic Extended-A）
00:19:52.6-00:20:05.4 补充标点（Supplemental Punctuation）
00:20:05.4-00:20:18.2 CJK 部首补充（CJK Radicals Supplement）
00:20:18.2-00:20:40.6 康熙部首（Kangxi Radicals）
00:20:40.6-00:20:42.2 未分配 / 平面 0（UNASSIGNED / PLANE 0）
00:20:42.2-00:20:43.8 表意文字描述字符（Ideographic Description Characters）
00:20:43.8-00:20:50.2 CJK 符号与标点（CJK Symbols and Punctuation）
00:20:50.2-00:20:59.8 平假名（Hiragana）
00:20:59.8-00:21:09.4 片假名（Katakana）
00:21:09.4-00:21:14.2 注音符号（Bopomofo）
00:21:14.2-00:21:23.8 韩文兼容字母（Hangul Compatibility Jamo）
00:21:23.8-00:21:25.4 汉文训读符号（Kanbun）
00:21:25.4-00:21:28.6 注音符号扩展（Bopomofo Extended）
00:21:28.6-00:21:33.4 CJK 笔画（CJK Strokes）
00:21:33.4-00:21:35.0 片假名语音扩展（Katakana Phonetic Extensions）
00:21:35.0-00:22:00.6 带圈 CJK 字母与月份（Enclosed CJK Letters and Months）
00:22:00.6-00:22:26.2 CJK 兼容字符（CJK Compatibility）
00:22:26.2-00:33:25.4 CJK 统一汉字扩展-A（CJK Unified Ideographs Extension A）
00:33:25.4-00:33:31.8 易经卦象符号（Yijing Hexagram Symbols）
00:33:31.8-01:08:31.0 CJK 统一汉字（CJK Unified Ideographs）
01:08:31.0-01:10:27.8 彝语音节（Yi Syllables）
01:10:27.8-01:10:34.2 彝语部首（Yi Radicals）
01:10:34.2-01:10:39.0 傈僳文（Lisu）
01:10:39.0-01:11:11.0 瓦伊文（Vai）
01:11:11.0-01:11:20.6 西里尔字母扩展-B（Cyrillic Extended-B）
01:11:20.6-01:11:30.2 巴姆文（Bamum）
01:11:30.2-01:11:33.4 声调修饰字母（Modifier Tone Letters）
01:11:33.4-01:11:55.8 拉丁字母扩展-D（Latin Extended-D）
01:11:55.8-01:12:00.6 西洛蒂纳格里文（Syloti Nagri）
01:12:00.6-01:12:02.2 通用印度数字形式（Common Indic Number Forms）
01:12:02.2-01:12:08.6 八思巴文（Phags-pa）
01:12:08.6-01:12:18.2 索拉什特拉文（Saurashtra）
01:12:18.2-01:12:21.4 天城文扩展（Devanagari Extended）
01:12:21.4-01:12:26.2 克耶文（Kayah Li）
01:12:26.2-01:12:31.0 雷江文（Rejang）
01:12:31.0-01:12:34.2 韩文字母扩展-A（Hangul Jamo Extended-A）
01:12:34.2-01:12:43.8 爪哇文（Javanese）
01:12:43.8-01:12:47.0 缅甸文扩展-B（Myanmar Extended-B）
01:12:47.0-01:12:56.6 占文（Cham）
01:12:56.6-01:12:59.8 缅甸文扩展-A（Myanmar Extended-A）
01:12:59.8-01:13:09.4 傣越文（Tai Viet）
01:13:09.4-01:13:12.6 曼尼普尔文扩展（Meetei Mayek Extensions）
01:13:12.6-01:13:17.4 埃塞俄比亚文扩展-A（Ethiopic Extended-A）
01:13:17.4-01:13:23.8 拉丁字母扩展-E（Latin Extended-E）
01:13:23.8-01:13:31.8 切罗基字母补充（Cherokee Supplement）
01:13:31.8-01:13:38.2 曼尼普尔文（Meetei Mayek）
01:13:38.2-01:32:16.6 韩文音节（Hangul Syllables）
01:32:16.6-01:32:24.6 韩文字母扩展-B（Hangul Jamo Extended-B）
01:32:24.6-01:33:54.2 高位代理项（High Surrogates）
01:33:54.2-01:34:07.0 高位私用代理项（High Private Use Surrogates）
01:34:07.0-01:35:49.4 低位代理项（Low Surrogates）
01:35:49.4-01:46:29.4 私用区（Private Use Area）
01:46:29.4-01:47:20.6 CJK 兼容汉字（CJK Compatibility Ideographs）
01:47:20.6-01:47:28.6 字母表示形式（Alphabetic Presentation Forms）
01:47:28.6-01:48:37.4 阿拉伯字母表示形式-A（Arabic Presentation Forms-A）
01:48:37.4-01:48:39.0 变体选择符（Variation Selectors）
01:48:39.0-01:48:40.6 竖排形式（Vertical Forms）
01:48:40.6-01:48:42.2 组合半标（Combining Half Marks）
01:48:42.2-01:48:45.4 CJK 兼容形式（CJK Compatibility Forms）
01:48:45.4-01:48:48.6 小型变体（Small Form Variants）
01:48:48.6-01:49:03.0 阿拉伯字母表示形式-B（Arabic Presentation Forms-B）
01:49:03.0-01:49:27.0 半角与全角形式（Halfwidth and Fullwidth Forms）
01:49:27.0-01:49:28.6 特殊字符（Specials）
01:49:28.6-01:49:41.4 线性 B 音节文字（Linear B Syllabary）
01:49:41.4-01:49:54.2 线性 B 表意文字（Linear B Ideograms）
01:49:54.2-01:50:00.6 爱琴数字（Aegean Numbers）
01:50:00.6-01:50:08.6 古希腊数字（Ancient Greek Numbers）
01:50:08.6-01:50:15.0 古代符号（Ancient Symbols）
01:50:15.0-01:50:19.8 费斯托斯圆盘符号（Phaistos Disc）
01:50:19.8-01:50:32.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:50:32.6-01:50:35.8 吕基亚字母（Lycian）
01:50:35.8-01:50:42.2 卡里亚字母（Carian）
01:50:42.2-01:50:45.4 科普特闰余数字（Coptic Epact Numbers）
01:50:45.4-01:50:50.2 古意大利字母（Old Italic）
01:50:50.2-01:50:53.4 哥特字母（Gothic）
01:50:53.4-01:50:58.2 古彼尔姆字母（Old Permic）
01:50:58.2-01:51:01.4 乌加里特字母（Ugaritic）
01:51:01.4-01:51:07.8 古波斯字母（Old Persian）
01:51:07.8-01:51:11.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:51:11.0-01:51:19.0 德塞雷特字母（Deseret）
01:51:19.0-01:51:23.8 萧伯纳字母（Shavian）
01:51:23.8-01:51:28.6 奥斯曼亚字母（Osmanya）
01:51:28.6-01:51:36.6 奥塞奇字母（Osage）
01:51:36.6-01:51:41.4 埃尔巴桑字母（Elbasan）
01:51:41.4-01:51:47.8 高加索阿尔巴尼亚字母（Caucasian Albanian）
01:51:47.8-01:51:55.8 维特库奇字母（Vithkuqi）
01:51:55.8-01:52:02.2 托德里字母（Todhri）
01:52:02.2-01:52:40.6 线性 A 音节文字（Linear A）
01:52:40.6-01:52:47.0 拉丁字母扩展-F（Latin Extended-F）
01:52:47.0-01:52:53.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:52:53.4-01:52:59.8 塞浦路斯音节文字（Cypriot Syllabary）
01:52:59.8-01:53:03.0 帝国阿拉米字母（Imperial Aramaic）
01:53:03.0-01:53:06.2 帕尔米拉字母（Palmyrene）
01:53:06.2-01:53:11.0 纳巴泰字母（Nabataean）
01:53:11.0-01:53:15.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:53:15.8-01:53:19.0 哈特拉字母（Hatran）
01:53:19.0-01:53:22.2 腓尼基字母（Phoenician）
01:53:22.2-01:53:25.4 吕底亚字母（Lydian）
01:53:25.4-01:53:28.6 西德特字母（Sidetic）
01:53:28.6-01:53:31.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:53:31.8-01:53:35.0 麦罗埃象形文字（Meroitic Hieroglyphs）
01:53:35.0-01:53:44.6 麦罗埃草书（Meroitic Cursive）
01:53:44.6-01:53:54.2 佉卢文（Kharoshthi）
01:53:54.2-01:53:57.4 古南阿拉伯字母（Old South Arabian）
01:53:57.4-01:54:00.6 古北阿拉伯字母（Old North Arabian）
01:54:00.6-01:54:03.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:54:03.8-01:54:10.2 摩尼字母（Manichaean）
01:54:10.2-01:54:16.6 阿维斯陀字母（Avestan）
01:54:16.6-01:54:19.8 碑铭帕提亚字母（Inscriptional Parthian）
01:54:19.8-01:54:23.0 碑铭巴列维字母（Inscriptional Pahlavi）
01:54:23.0-01:54:27.8 诗篇巴列维字母（Psalter Pahlavi）
01:54:27.8-01:54:35.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:54:35.8-01:54:43.8 古突厥字母（Old Turkic）
01:54:43.8-01:54:48.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:54:48.6-01:55:01.4 古匈牙利字母（Old Hungarian）
01:55:01.4-01:55:07.8 哈尼菲罗兴亚字母（Hanifi Rohingya）
01:55:07.8-01:55:15.8 加拉伊字母（Garay）
01:55:15.8-01:55:36.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:55:36.6-01:55:39.8 鲁米数字符号（Rumi Numeral Symbols）
01:55:39.8-01:55:46.2 雅兹迪字母（Yezidi）
01:55:46.2-01:55:52.6 阿拉伯字母扩展-C（Arabic Extended-C）
01:55:52.6-01:55:57.4 古粟特字母（Old Sogdian）
01:55:57.4-01:56:03.8 粟特字母（Sogdian）
01:56:03.8-01:56:10.2 古回鹘字母（Old Uyghur）
01:56:10.2-01:56:15.0 花剌子模字母（Chorasmian）
01:56:15.0-01:56:18.2 埃利迈字母（Elymaic）
01:56:18.2-01:56:31.0 婆罗米文（Brahmi）
01:56:31.0-01:56:39.0 凯提文（Kaithi）
01:56:39.0-01:56:43.8 索拉松彭文（Sora Sompeng）
01:56:43.8-01:56:51.8 查克马文（Chakma）
01:56:51.8-01:56:56.6 马哈贾尼文（Mahajani）
01:56:56.6-01:57:06.2 夏拉达文（Sharada）
01:57:06.2-01:57:09.4 僧伽罗古数字（Sinhala Archaic Numbers）
01:57:09.4-01:57:17.4 科伊奇文（Khojki）
01:57:17.4-01:57:22.2 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:57:22.2-01:57:27.0 穆尔塔尼文（Multani）
01:57:27.0-01:57:35.0 胡达瓦迪文（Khudawadi）
01:57:35.0-01:57:47.8 格兰塔文（Grantha）
01:57:47.8-01:58:00.6 图卢-蒂加拉里文（Tulu-Tigalari）
01:58:00.6-01:58:13.4 内瓦文（Newa）
01:58:13.4-01:58:23.0 蒂尔胡塔文（Tirhuta）
01:58:23.0-01:58:39.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:58:39.0-01:58:51.8 悉昙文（Siddham）
01:58:51.8-01:59:01.4 莫迪文（Modi）
01:59:01.4-01:59:04.6 蒙古文补充（Mongolian Supplement）
01:59:04.6-01:59:12.6 塔克里文（Takri）
01:59:12.6-01:59:17.4 缅甸文扩展-C（Myanmar Extended-C）
01:59:17.4-01:59:25.4 阿洪文（Ahom）
01:59:25.4-01:59:43.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:59:43.0-01:59:51.0 多格拉文（Dogra）
01:59:51.0-01:59:59.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
01:59:59.0-02:00:08.6 瓦朗奇蒂文（Warang Citi）
02:00:08.6-02:00:18.2 迪维斯阿库鲁文（Dives Akuru）
02:00:18.2-02:00:24.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:00:24.6-02:00:34.2 南迪纳加里文（Nandinagari）
02:00:34.2-02:00:42.2 扎纳巴扎尔方形文（Zanabazar Square）
02:00:42.2-02:00:51.8 索永布文（Soyombo）
02:00:51.8-02:00:53.4 加拿大原住民统一音节文字扩展-A（Unified Canadian Aboriginal Syllabics Extended-A）
02:00:53.4-02:00:59.8 保钦豪文（Pau Cin Hau）
02:00:59.8-02:01:09.4 天城文扩展-A（Devanagari Extended-A）
02:01:09.4-02:01:12.6 夏拉达文补充（Sharada Supplement）
02:01:12.6-02:01:19.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:01:19.0-02:01:25.4 苏努瓦尔文（Sunuwar）
02:01:25.4-02:01:36.6 拜克苏基文（Bhaiksuki）
02:01:36.6-02:01:44.6 马尔钦文（Marchen）
02:01:44.6-02:01:51.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:01:51.0-02:02:00.6 马萨拉姆贡迪文（Masaram Gondi）
02:02:00.6-02:02:08.6 贡贾拉贡迪文（Gunjala Gondi）
02:02:08.6-02:02:15.0 托隆斯基文（Tolong Siki）
02:02:15.0-02:02:16.6 孟加拉文补充（Bengali Supplement）
02:02:16.6-02:02:39.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:02:39.0-02:02:42.2 望加锡文（Makasar）
02:02:42.2-02:02:51.8 卡维文（Kawi）
02:02:51.8-02:02:59.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:02:59.8-02:03:01.4 傈僳文补充（Lisu Supplement）
02:03:01.4-02:03:07.8 泰米尔文补充（Tamil Supplement）
02:03:07.8-02:04:50.2 楔形文字（Cuneiform）
02:04:50.2-02:05:03.0 楔形文字数字与标点（Cuneiform Numbers and Punctuation）
02:05:03.0-02:05:23.8 早王朝楔形文字（Early Dynastic Cuneiform）
02:05:23.8-02:05:55.8 古楔形数字（Archaic Cuneiform Numerals）
02:05:55.8-02:09:46.2 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:09:46.2-02:09:57.4 塞浦路斯-米诺斯文字（Cypro-Minoan）
02:09:57.4-02:11:44.6 埃及象形文字（Egyptian Hieroglyphs）
02:11:44.6-02:11:49.4 埃及象形文字格式控制符（Egyptian Hieroglyph Format Controls）
02:11:49.4-02:18:29.4 埃及象形文字扩展-A（Egyptian Hieroglyphs Extended-A）
02:18:29.4-02:19:33.4 安纳托利亚象形文字（Anatolian Hieroglyphs）
02:19:33.4-02:30:51.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:30:51.8-02:30:58.2 古隆凯玛文（Gurung Khema）
02:30:58.2-02:33:51.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:33:51.0-02:34:48.6 巴姆文补充（Bamum Supplement）
02:34:48.6-02:34:53.4 姆罗文（Mro）
02:34:53.4-02:35:03.0 唐萨文（Tangsa）
02:35:03.0-02:35:07.8 巴萨瓦文（Bassa Vah）
02:35:07.8-02:35:22.2 帕豪苗文（Pahawh Hmong）
02:35:22.2-02:36:05.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:36:05.4-02:36:11.8 基拉特赖文（Kirat Rai）
02:36:11.8-02:36:31.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:36:31.0-02:36:40.6 梅德法伊德林文（Medefaidrin）
02:36:40.6-02:36:47.0 贝里亚埃尔费文（Beria Erfe）
02:36:47.0-02:36:50.2 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:36:50.2-02:37:06.2 苗文（Miao）
02:37:06.2-02:37:12.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
02:37:12.6-02:37:15.8 表意符号与标点（Ideographic Symbols and Punctuation）
02:37:15.8-02:47:30.2 西夏文（Tangut）
02:47:30.2-02:48:47.0 西夏文部件（Tangut Components）
02:48:47.0-02:49:38.2 契丹小字（Khitan Small Script）
02:49:38.2-02:49:51.0 西夏文补充（Tangut Supplement）
02:49:51.0-02:50:03.8 西夏文部件补充（Tangut Components Supplement）
02:50:03.8-02:51:36.6 女真文（Jurchen）
02:51:36.6-02:51:43.0 女真文部首（Jurchen Radicals）
02:51:43.0-03:04:32.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:04:32.6-03:04:34.2 假名扩展-B（Kana Extended-B）
03:04:34.2-03:04:59.8 假名补充（Kana Supplement）
03:04:59.8-03:05:04.6 假名扩展-A（Kana Extended-A）
03:05:04.6-03:05:11.0 小假名扩展（Small Kana Extension）
03:05:11.0-03:05:51.0 女书（Nushu）
03:05:51.0-03:09:41.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:09:41.4-03:09:57.4 杜普洛扬速记文（Duployan）
03:09:57.4-03:09:59.0 速记格式控制符（Shorthand Format Controls）
03:09:59.0-03:16:31.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:16:31.0-03:17:41.4 旧式计算符号补充（Symbols for Legacy Computing Supplement）
03:17:41.4-03:17:47.8 杂项符号补充（Miscellaneous Symbols Supplement）
03:17:47.8-03:18:08.6 兹纳缅尼记谱法（Znamenny Musical Notation）
03:18:08.6-03:18:13.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:18:13.4-03:18:39.0 拜占庭音乐符号（Byzantine Musical Symbols）
03:18:39.0-03:19:04.6 音乐符号（Musical Symbols）
03:19:04.6-03:19:12.6 古希腊音乐记谱法（Ancient Greek Musical Notation）
03:19:12.6-03:19:19.0 音乐符号补充（Musical Symbols Supplement）
03:19:19.0-03:19:23.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:19:23.8-03:19:27.0 卡克托维克数字（Kaktovik Numerals）
03:19:27.0-03:19:30.2 玛雅数字（Mayan Numerals）
03:19:30.2-03:19:39.8 太玄经符号（Tai Xuan Jing Symbols）
03:19:39.8-03:19:43.0 算筹数字（Counting Rod Numerals）
03:19:43.0-03:19:55.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:19:55.8-03:21:38.2 数学字母数字符号（Mathematical Alphanumeric Symbols）
03:21:38.2-03:22:47.0 萨顿手语书写符号（Sutton SignWriting）
03:22:47.0-03:22:55.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:22:55.0-03:23:20.6 杂项符号与箭头扩展（Miscellaneous Symbols and Arrows Extended）
03:23:20.6-03:24:37.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:24:37.4-03:25:03.0 拉丁字母扩展-G（Latin Extended-G）
03:25:03.0-03:25:07.8 格拉哥里字母补充（Glagolitic Supplement）
03:25:07.8-03:25:17.4 西里尔字母扩展-D（Cyrillic Extended-D）
03:25:17.4-03:25:28.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:25:28.6-03:25:36.6 尼延庄普绰苗文（Nyiakeng Puachue Hmong）
03:25:36.6-03:26:08.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:26:08.6-03:26:13.4 托托文（Toto）
03:26:13.4-03:26:19.8 万乔文（Wancho）
03:26:19.8-03:27:06.2 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:27:06.2-03:27:11.0 那格蒙达里文（Nag Mundari）
03:27:11.0-03:27:31.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:27:31.8-03:27:36.6 奥洛纳尔文（Ol Onal）
03:27:36.6-03:27:55.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:27:55.8-03:28:02.2 傣瑶文（Tai Yo）
03:28:02.2-03:28:24.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:28:24.6-03:28:27.8 埃塞俄比亚文扩展-B（Ethiopic Extended-B）
03:28:27.8-03:28:50.2 门德基卡奎文（Mende Kikakui）
03:28:50.2-03:28:53.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:28:53.4-03:29:03.0 阿德拉姆文（Adlam）
03:29:03.0-03:30:21.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:30:21.4-03:30:29.4 印度西亚克数字（Indic Siyaq Numbers）
03:30:29.4-03:30:35.8 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:30:35.8-03:30:43.8 奥斯曼西亚克数字（Ottoman Siyaq Numbers）
03:30:43.8-03:31:01.4 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:31:01.4-03:31:27.0 阿拉伯数学字母符号（Arabic Mathematical Alphabetic Symbols）
03:31:27.0-03:31:52.6 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:31:52.6-03:31:57.4 麻将牌（Mahjong Tiles）
03:31:57.4-03:32:08.6 多米诺骨牌（Domino Tiles）
03:32:08.6-03:32:18.2 扑克牌（Playing Cards）
03:32:18.2-03:32:43.8 带圈字母数字补充（Enclosed Alphanumeric Supplement）
03:32:43.8-03:33:09.4 带圈表意文字补充（Enclosed Ideographic Supplement）
03:33:09.4-03:34:26.2 杂项符号与图形符号（Miscellaneous Symbols and Pictographs）
03:34:26.2-03:34:34.2 表情符号（Emoticons）
03:34:34.2-03:34:39.0 装饰性符号（Ornamental Dingbats）
03:34:39.0-03:34:51.8 交通与地图符号（Transport and Map Symbols）
03:34:51.8-03:35:04.6 炼金术符号（Alchemical Symbols）
03:35:04.6-03:35:17.4 几何图形扩展（Geometric Shapes Extended）
03:35:17.4-03:35:43.0 补充箭头-C（Supplemental Arrows-C）
03:35:43.0-03:36:08.6 补充符号与图形符号（Supplemental Symbols and Pictographs）
03:36:08.6-03:36:19.8 国际象棋符号（Chess Symbols）
03:36:19.8-03:36:34.2 符号与图形符号扩展-A（Symbols and Pictographs Extended-A）
03:36:34.2-03:36:59.8 旧式计算符号（Symbols for Legacy Computing）
03:36:59.8-03:38:42.0 未分配 / 平面 1（UNASSIGNED / PLANE 1）
03:38:42.0-03:38:42.2 非字符 / 平面 1（NONCHARACTER / PLANE 1）
03:38:42.2-04:49:54.2 CJK 统一汉字扩展-B（CJK Unified Ideographs Extension B）
04:49:54.2-04:49:57.4 未分配 / 平面 2（UNASSIGNED / PLANE 2）
04:49:57.4-04:56:53.4 CJK 统一汉字扩展-C（CJK Unified Ideographs Extension C）
04:56:53.4-04:57:15.8 CJK 统一汉字扩展-D（CJK Unified Ideographs Extension D）
04:57:15.8-05:06:53.4 CJK 统一汉字扩展-E（CJK Unified Ideographs Extension E）
05:06:53.4-05:19:22.2 CJK 统一汉字扩展-F（CJK Unified Ideographs Extension F）
05:19:22.2-05:20:24.6 CJK 统一汉字扩展-I（CJK Unified Ideographs Extension I）
05:20:24.6-05:24:31.0 未分配 / 平面 2（UNASSIGNED / PLANE 2）
05:24:31.0-05:25:25.4 CJK 兼容汉字补充（CJK Compatibility Ideographs Supplement）
05:25:25.4-05:27:55.6 未分配 / 平面 2（UNASSIGNED / PLANE 2）
05:27:55.6-05:27:55.8 非字符 / 平面 2（NONCHARACTER / PLANE 2）
05:27:55.8-05:36:10.2 CJK 统一汉字扩展-G（CJK Unified Ideographs Extension G）
05:36:10.2-05:43:09.4 CJK 统一汉字扩展-H（CJK Unified Ideographs Extension H）
05:43:09.4-05:50:19.8 CJK 统一汉字扩展-J（CJK Unified Ideographs Extension J）
05:50:19.8-06:56:40.6 未分配 / 平面 3（UNASSIGNED / PLANE 3）
06:56:40.6-07:15:33.4 印章文字（Seal）
07:15:33.4-07:17:09.2 未分配 / 平面 3（UNASSIGNED / PLANE 3）
07:17:09.2-07:17:09.4 非字符 / 平面 3（NONCHARACTER / PLANE 3）
07:17:09.4-09:06:22.8 未分配 / 平面 4（UNASSIGNED / PLANE 4）
09:06:22.8-09:06:23.0 非字符 / 平面 4（NONCHARACTER / PLANE 4）
09:06:23.0-10:55:36.4 未分配 / 平面 5（UNASSIGNED / PLANE 5）
10:55:36.4-10:55:36.6 非字符 / 平面 5（NONCHARACTER / PLANE 5）
10:55:36.6-12:44:50.0 未分配 / 平面 6（UNASSIGNED / PLANE 6）
12:44:50.0-12:44:50.2 非字符 / 平面 6（NONCHARACTER / PLANE 6）
12:44:50.2-14:34:03.6 未分配 / 平面 7（UNASSIGNED / PLANE 7）
14:34:03.6-14:34:03.8 非字符 / 平面 7（NONCHARACTER / PLANE 7）
14:34:03.8-16:23:17.2 未分配 / 平面 8（UNASSIGNED / PLANE 8）
16:23:17.2-16:23:17.4 非字符 / 平面 8（NONCHARACTER / PLANE 8）
16:23:17.4-18:12:30.8 未分配 / 平面 9（UNASSIGNED / PLANE 9）
18:12:30.8-18:12:31.0 非字符 / 平面 9（NONCHARACTER / PLANE 9）
18:12:31.0-20:01:44.4 未分配 / 平面 10（UNASSIGNED / PLANE 10）
20:01:44.4-20:01:44.6 非字符 / 平面 10（NONCHARACTER / PLANE 10）
20:01:44.6-21:50:58.0 未分配 / 平面 11（UNASSIGNED / PLANE 11）
21:50:58.0-21:50:58.2 非字符 / 平面 11（NONCHARACTER / PLANE 11）
21:50:58.2-23:40:11.6 未分配 / 平面 12（UNASSIGNED / PLANE 12）
23:40:11.6-23:40:11.8 非字符 / 平面 12（NONCHARACTER / PLANE 12）
23:40:11.8-25:29:25.2 未分配 / 平面 13（UNASSIGNED / PLANE 13）
25:29:25.2-25:29:25.4 非字符 / 平面 13（NONCHARACTER / PLANE 13）
25:29:25.4-25:29:38.2 标签字符（Tags）
25:29:38.2-25:29:51.0 未分配 / 平面 14（UNASSIGNED / PLANE 14）
25:29:51.0-25:30:15.0 变体选择符补充（Variation Selectors Supplement）
25:30:15.0-27:18:38.8 未分配 / 平面 14（UNASSIGNED / PLANE 14）
27:18:38.8-27:18:39.0 非字符 / 平面 14（NONCHARACTER / PLANE 14）
27:18:39.0-29:07:52.6 补充私用区-A（Supplementary Private Use Area-A）
29:07:52.6-30:57:06.2 补充私用区-B（Supplementary Private Use Area-B）
30:57:06.2-30:57:16.2 片尾（OUTRO / U+10FFFF）
```
