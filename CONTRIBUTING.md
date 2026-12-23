# 为 NoiseGlyph 贡献一组可复核的结果

最简单的贡献是验证 NG-1 在一条真实发送路径上的表现。只需要一个浏览器，不用编写代码。欢迎提交失败报告，尤其是肉眼看到笔画、工具却没有报警的例子。

## 一次实测

1. 打开本地 HTML，在「回传标定」生成 NG-1。它固定使用「风清气正」，无需输入任何内容。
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

## 提交代码

- 用户只需下载 `index.html`。保持离线、无构建步骤、无外部请求，不添加运行时 CDN 或遥测。新功能要能显式取消耗时工作。
- 运行 `node tests/qa.mjs --full` 和 `node benchmark.mjs > my-run.json`。同时在浏览器中检查预览、导出与回读。记录 FFmpeg 版本和指标变化。不要直接用新结果覆盖公开基准。
- 新的噪点风格请给出运动规律、预期优点、可能暴露单帧的条件，并补充原片及转码用例。保留故障注入测试。
- NG-1 固定字形、种子、场景顺序和编码参数。若有意改变片段、检测口径或排序规则，请说明兼容性，采用新的测试编号，保留旧片的验证方式。
- 尊重原作者的许可证和署名。需要第三方代码时，请同时更新 `THIRD_PARTY_NOTICES.md` 及单文件中的声明。

## English

Generate **NG-1** in the 回传标定 panel, send it as a video, and import the received copy. Inspect the JSON before sharing. Please label the source as a real round trip, browser simulation, or FFmpeg simulation. Include the app version, transfer method, platform, measured dimensions and any disagreement between visual judgement and detected risk. Do not upload private footage or account identifiers. Run both regression commands above for code changes.
