# 为 NoiseGlyph 贡献一组可复核的结果

最简单的贡献是验证 NG-1 在一条真实发送路径上的表现。只需要一个浏览器，不用编写代码。欢迎提交失败报告，尤其是肉眼看到笔画、工具却没有报警的例子。

## 一次实测

1. 打开本地 HTML，在「实验室 → NG-1 回传标定」生成 NG-1。它固定使用「风清气正」，无需输入任何内容。
2. 将短片作为视频发送，记录发送选项。保存接收端得到的版本。不同应用、系统和传输方式请分开记录。
3. 在「回传标定」选择收到的文件。切换四个方案，人工查看峰值帧和运动还原图。记录明显停顿、闪烁和轮廓暴露。
4. 导出 JSON，打开检查内容。报告包含视频规格、四段统计和 240 个风险值。报告不包含像素、聊天内容、编辑文案、设备标识或文件路径。发布前仍请自行检查。
5. 在 [Issues](https://github.com/zian10001/NoiseGlyph/issues/new) 中粘贴下面的记录和 JSON，或开 PR 提交到 `reports/ng1/`。文件名可用 `平台-系统-发送方式-序号.json`。不要附账号、聊天截图、私人视频、私有字体或任何凭据。

### 实测记录模板

```text
来源（实收 / 浏览器模拟 / FFmpeg 模拟）
NoiseGlyph 提交号或版本
平台、版本及发送方式
发送端和接收端系统（无需设备编号）
接收文件分辨率、帧率和实际码率
精确解码（是 / 否）
A、B、C、D 的实际观看感受
与推荐不一致的地方（含帧号）
复现步骤和 JSON
```

工具只知道输入来自本机试压还是导入文件。JSON 的 source 为 file 仅表示导入，无法证明文件经历了特定平台的转码。local 表示本机试压，sample 表示内置样片，ffmpeg 表示命令行转码。模拟结果请单独标注。若视频被裁剪、降帧或拒绝识别，贴出错误提示与文件规格也有帮助。

### 让观看反馈更可靠

如果还想做观察实验，请另外生成几段陌生短语，不要预告答案。让一组人只看随机抽取的一张静帧，另一组只看正常播放的视频。各自写下读到的文字，允许回答“看不清”。记录每组人数、正确人数、观看大小和设备类型。固定答案的 NG-1 只用于测转码，不适合盲测。

## 开发与复现

直接打开 `index.html` 即可使用标准版。开发时以 **`NoiseGlyph-AI.html` 为唯一源码**。共享部分包括演示、创作、编码和检测。可选模型、跟踪和修正界面用成对的 `AI:BEGIN` 和 `AI:END` 注释标出。构建脚本移除这些区段，生成标准版。请一起提交两份 HTML，保留离线和单文件能力。

需要 Node.js 20+、带 libx264 的 FFmpeg 和 ffprobe。下面的构建和算法测试不需要 npm 依赖。

```sh
node build.mjs
node build.mjs --check
node tests/qa.mjs --full
node artwork.test.mjs --full
node benchmark.mjs > my-run.json
```

端到端测试另需 Playwright、可用 H.264 编解码的 Chromium 和可选的 Firefox。仅测试环境需要安装这些依赖。可设置 `CHROMIUM_PATH` 指向本机浏览器。用临时目录保存 MP4 和 CSV，不要提交自己的素材。

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium firefox
NG_RESULTS=../noiseglyph-run node history.test.cjs --wechat --stress --tune --tracking --firefox
```

- 默认通过本地文件打开两版，禁用网络，检查移动与桌面排版、预览、单草稿、文件往返、旧版边界、三条演示的导出规格。保留原测试入口名，2.0 仅有一个最近草稿。
- `--wechat` 运行 720p / 1.5 Mbps 的本地二次编码，逐帧回读三条作品，另检验选错原片时能否拒绝对照。加 `--stress` 再压一次各自的原片到 360p / 0.5 Mbps。两个档位分别从母片开始，不串联。都不会向微信发消息。
- `--tune` 用浏览器试压强压档并应用推荐，对新母片再做独立 libx264 强压。无合格推荐或出现报警，测试都会失败。硬件和编码器差异可能导致结果改变。
- `--tracking` 断网点选两条鱼，跑一遍内置模型。`--firefox` 另测标准版界面和作品读写。只查页面可用 `--ui-only`，只跑媒体可用 `--media-only`。

### 手机与 Pages

运行 `node mobile.test.cjs`。测试使用本地回环地址，分别模拟触屏浏览器有无系统分享、剪贴板、全屏和原生对话框的情况。检查直达链接、滑动后点击、分享内容、MP4 下载和 HTML 断网重开。不会发消息。浏览器模拟不能替代在微信 Android 和 iOS 客户端里扫码、长按、转发和保存视频的实测。

Pages 直接发布 `main` 根目录的 `index.html`。两个版本都能单独下载。只有链接预览元数据引用 `share.png`。保留 `?demo=gallop`、`?demo=koi`、`?demo=type`。海报用内嵌的 QRCode for JavaScript 离线绘制，短链接用 Q 级纠错，其余用 M 级。分叉部署时，请同步修改 `publicHome`、预览图地址、文档链接、测试网址与 `scan.png`，再运行构建。

### 隐字链接

`#t=` 后是无填充的 Base64URL。版本 1 的 12 字节头依次存放版本、风格、标志、语言、字族、大小（各 1 字节）、随机种子（4 字节大端）、正文长度（2 字节大端），然后是最多 512 个 UTF-8 字节。标志最低位控制反向，次低位控制粗颗粒，其余位是字重编号。编号表在 `textLink` 内，升级时保留旧表与旧链接测试。只允许这些字段进入链接，不要拼接原始页面参数、草稿或字体文件。编码可以直接还原，请勿用于保密。

`mobile.test.cjs` 在禁网的发送端生成链接，在独立浏览器上下文打开，校验请求路径、播放与暂停、两端 240 帧像素、二次分享、截断处理、草稿隔离及断网打开。改动二维码后，请用独立扫码器对比完整网址，覆盖短句、两行、多语言、40 个汉字和组合表情，另测缩小到 450 和 270 像素宽的海报。

### 图案链接与扫码测试

`#p=` 后是无填充的 Base64URL，完整链接最多 320 个 ASCII 字符。v1 从左至右依次是版本、标志、比例 u（各 1 字节）、噪点种子（4 字节大端）、压缩轮廓和 CRC-16/CCITT-FALSE（2 字节大端，覆盖前面所有字节）。标志的低 3 位沿用 `wireStyles`，位 3 表示反向，位 4 表示粗颗粒。校验用于发现复制错误。解码只接受规范编码及有界网格。

取编辑器实际显示的二值轮廓，按光栅顺序用前两行和左侧相邻像素预测，再做自适应二进制算术编码。细粒最大 320 × 180，粗粒最大 160 × 90。超出预算时，按面积采样到 16u × 9u，双线性插值后重新二值化。用还原结果的 Dice 重合度（交集面积的两倍除以两幅轮廓面积之和）选取候选，低于 55% 拒绝发送。小图只在生成时显示，海报与接收端不附带明文预览。

```sh
node mobile.test.cjs
node shape-links.test.cjs --scan
node shape-links.test.cjs --firefox --scan
```

- `mobile.test.cjs` 覆盖真实手绘交互、带孔图像、同图不同文件名及元数据、粗颗粒、反向移动、换种子、两端逐帧比对、转发与损坏链接。页面用本地回环 HTTP 或断网的单文件打开。
- `shape-links.test.cjs` 生成 12 份图片和 1 份手绘样例。可选的 `--scan` 调用 `scan-qr.test.py`，测试机需装 Python 3、Pillow 与 libzbar，可用 `PYTHON` 指定解释器。独立解码 900、450、270 和 220 像素宽的海报及其 JPEG 质量 65 版本，每次比较完整 URL。没有这些依赖时可去掉 `--scan`。用户的 HTML 不需要它们。
- 模拟压缩与扫码结果不代表微信实机成功率。复测请注明手机、微信版本、保存方式与扫描的图片尺寸，勿提交私人原图。

### 如何读结果

页面会把原片与压缩片每帧映射回 320 × 180 网格。对于精确解码的完整 30 fps 视频，每帧抽取 800 个同位置亮度样本，将原片的黑白符号与待测视频的中心化亮度做归一化比较。要求每帧大于 0.64 且全片平均大于 0.79，才能沿用原片的逐帧掩模。轮廓重合度仍与待测视频独立估计的前景比较。这个匹配只用来避免误选文件，有可能误判。非完整片、近似解码等情况请人工核对。

README 表格使用 FFmpeg 7.1.6、Node 24、Playwright 1.62.1。下方命令可单独模拟常规档。强压档将 720 改为 360，四个 1500k 改为 500k。

```sh
ffmpeg -i gallop.mp4 -an -vf scale=-2:720 -c:v libx264 -threads 1 -r 30 -g 60 -b:v 1500k -minrate 1500k -maxrate 1500k -bufsize 1500k -x264-params nal-hrd=cbr:sync-lookahead=0 -movflags +faststart gallop-test.mp4
```

未重新编码的原片、模拟结果和实收结果请分开。NG-1 的四个固定片段用于比较发送路径，README 的三条完整作品用于验证使用体验。

## 提交代码

- 不添加运行时 CDN 或遥测。新功能要能显式取消耗时工作。
- 运行 `node tests/qa.mjs --full` 和 `node benchmark.mjs > my-run.json`。同时在浏览器中检查预览、导出与回读。记录 FFmpeg 版本和指标变化。不要直接用新结果覆盖公开基准。
- 新的噪点风格请给出运动规律、预期优点、可能暴露单帧的条件，并补充原片及转码用例。保留故障注入测试。
- NG-1 固定字形、种子、场景顺序和编码参数。若有意改变片段、检测口径或排序规则，请说明兼容性，采用新的测试编号，保留旧片的验证方式。
- 尊重原作者的许可证和署名。需要第三方代码时，请同时更新 `THIRD_PARTY_NOTICES.md` 及单文件中的声明。

## English

Generate **NG-1** in the 回传标定 panel, send it as a video, and import the received copy. Inspect the JSON before sharing. Please label the source as a real round trip, browser simulation, or FFmpeg simulation. Include the app version, transfer method, platform, measured dimensions and any disagreement between visual judgement and detected risk. Do not upload private footage or account identifiers. Run both regression commands above for code changes.
