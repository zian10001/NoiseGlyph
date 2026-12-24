# NoiseGlyph 2.0

**按下暂停，它就消失了。**<br>
Hide a galloping horse, a fish or a few words in moving noise. Pause the video and try to find them.

[**▶ 点开体验**](https://zian10001.github.io/NoiseGlyph/)　[下载标准版 · 1.17 MB](https://github.com/zian10001/NoiseGlyph/raw/refs/heads/main/index.html)　[AI 实验版 · 10.70 MB](https://github.com/zian10001/NoiseGlyph/raw/refs/heads/main/NoiseGlyph-AI.html)　[复现实验](CONTRIBUTING.md)

画面含快速变化的黑白噪点，光敏人群请勿播放。

![左侧正常播放，中间停在同一段的第 30 帧，右侧依次揭示奔马、游鱼和风清气正的生成轮廓](showcase.gif)

先只看左边，再看中间。右边的彩色剪影仅用来解释原理。想自己按暂停，试试下面的 8 秒原片。

[奔马 MP4](https://github.com/zian10001/NoiseGlyph/raw/refs/heads/main/gallop.mp4)　[游鱼 MP4](https://github.com/zian10001/NoiseGlyph/raw/refs/heads/main/koi.mp4)　[风清气正 MP4](https://github.com/zian10001/NoiseGlyph/raw/refs/heads/main/type.mp4)

## 写一句只在播放时看得见的话

[先试试这封隐字](https://zian10001.github.io/NoiseGlyph/#t=AQAAAABkAAAAAAAM6KeB5a2X5aaC6Z2i)　点画面暂停，再点一次继续。收件人也可以点「我也写一句」回一条。

1. 打开首页，点 **写隐字**。输入两到八个字最容易看清，也可以手动换行。上限为两行、40 个字符、512 个 UTF-8 字节。
2. 选好噪点风格，点 **生成链接和二维码**。复制完整链接发到微信，或长按保存海报。海报和接收页都不会直接印出答案。
3. 朋友点链接或扫码，浏览器会用本机字体即时生成动画。系统开启「减少动态效果」时，轻点画面开始播放。若转发丢失了 `#t=` 后面的内容，请重新复制完整链接或发原图。

**不用上传视频，也没有短链服务。** 文字和效果设置编码在链接的 `#` 后面，接收端直接绘制，不经过视频转码。持有链接或二维码的人都能还原文字，请勿填写敏感信息。导入的字体文件不会随链接发送，接收端改用系统字体，不同设备的字形可能有差异。

两版 HTML 断网也能写字、预览、生成链接和海报。扫码打开公开网页需要能访问 GitHub Pages。查看别人的隐字不会覆盖本机草稿。

## 把一幅画藏进链接

[猜猜图里藏了什么](https://zian10001.github.io/NoiseGlyph/#p=AQAUAAAwOQIA48_LriF3KPvnRknMlw8VpRL2kKFOrt2Mz31I08CDu-8Zgsz_-9z8wRuhCUKOo2_X2b1jCaXSC8ltdbzLetbTi2c7EWQFmHH1eA-ZawH2zREkRekmSEDHPWUgpZk0DtWDppxIaJC2qBE5RUC8YqDfNKSTlTd2-PWolCHPtJCmUs3dNVlbRbew2LGNPFU4AVPqTntjqITff8FuRFtGwnOOAYNYAvz6) · [试试手绘](https://zian10001.github.io/NoiseGlyph/#p=AQAUAAAwOQHIcFVCI5S1SkYOkpuZW0aMjzUcNjrvSkaq5iBKrNldcymBPUQAdWx-AiuTSLpaxbmcj8bm3X5-pOXDnBEohYWgA96hlSIxyqtFKs9gdCC_lkxxoepo22Ck0TanEOBULqcxxczdq_YFzeR52_3kUokPegPmOxQsNqt8NfhDRR0EcLz68euZlqlrQ7bJmVtEAAAB2V5B___3Pa1b4cH4B9x50nFSmuQ)

1. 打开 **创作 → 图像**。导入图片或 Logo，或在「手绘」里画好后点「使用轮廓」。透明 PNG、背景干净的剪影和粗线条最容易辨认。
2. 选好提取方式和噪点风格，点 **生成链接和二维码**。留意二维码下方的小图，它显示的是链接解码后的实际轮廓。海报里没有这张小图。
3. 把完整链接或海报发给朋友。打开后会直接播放，点画面暂停，再点继续。点「我也藏一幅」可以自己创作。

**完整图案链接最多 320 个字符。** 先尝试无损压缩当前黑白轮廓，超出限额就自动简化并显示重合度。如果小图丢了关键细节，试试加粗、换个阈值或直接导出 MP4。细节损失太大时不会生成失真的链接。

图片和手绘在本地处理。链接只携带二值轮廓和噪点设置，原文件、文件名、颜色、照片元数据和笔迹记录均不发送。**拿到链接就能还原轮廓**，请勿分享敏感图形。只分享一幅静态轮廓，GIF 和视频中的连续动作请用 MP4。

## 手机上玩

<a href="https://zian10001.github.io/NoiseGlyph/?demo=gallop"><img src="scan.png" align="right" width="135" alt="扫码直达奔马"></a>

点开 [奔马](https://zian10001.github.io/NoiseGlyph/?demo=gallop) · [游鱼](https://zian10001.github.io/NoiseGlyph/?demo=koi) · [隐字](https://zian10001.github.io/NoiseGlyph/?demo=type)，或用微信扫右侧二维码。

- 轻点画面暂停，拖动进度条逐帧看，左右滑动切换作品。
- 点「分享」复制链接或长按保存专属海报。精选作品的分享链接只打开该演示。
- 图片和手绘可分享图案链接。动画和需要保留导入字体原貌的文字可以导出 MP4。若系统支持文件分享，可直接点「分享视频」。微信内若无法保存，建议**制作前**先从右上角用浏览器打开，草稿不会随链接转移。

<br clear="right">

## 做一条发给朋友

1. **体验**　[在线打开](https://zian10001.github.io/NoiseGlyph/)，或下载单文件后用浏览器打开。点画面或按空格暂停，按 ← → 逐帧看。点「揭示原理」查看橙色轮廓。
2. **创作**　点「做同款」接着改，或直接进「创作」输入两到四个粗体字。也可以画一笔、导入图片、GIF 或视频。先用「经典雪花」看看效果。
3. **发出去**　点「微信自动调参」，选择模拟接收画质。应用推荐后导出 MP4。把视频发给朋友，先别告诉他藏了什么。
4. **实验室**　导入对方保存的完整视频。再加上同一次导出的原片，检查风险最高的帧、运动差分和停顿。可下载逐帧 CSV。

[标准版](https://zian10001.github.io/NoiseGlyph/)和 [AI 实验版](https://zian10001.github.io/NoiseGlyph/NoiseGlyph-AI.html)各自只需一个文件。在线版由 GitHub Pages 静态托管，首次打开需要联网。页面底部可下载对应的 HTML，保存后可断网使用。素材处理在设备上完成，无需上传或额外下载模型。导出为无声 H.264 MP4，1280 × 720，30 fps，240 帧，目标约 1.5 Mbps。浏览器的 H.264 编解码支持会影响试压和逐帧检查，未模拟或只能按时间定位时界面会说明。

## 暂停键没有魔法

一帧有 320 × 180 个噪点单元。以经典雪花为例，背景的颗粒持续移动，轮廓内的颗粒相对稳定。眼睛能从连续几帧里分辨这种差异。单独看一帧，两边都是黑白噪点。奔马和游鱼还会逐帧改变轮廓。

**暂停只会停住当前帧。** 下载的 MP4 没有脚本，也没有用来遮字的额外画面。连续帧可以还原内容，请勿用于保密。

## 压缩后还能看见吗？

下面是**本机模拟**。三条原片分别经过 FFmpeg / libx264 二次压缩，再由离线页面逐帧解码，与原片对照。每格为「报警帧数 / 240 · 动态反差保留率」。尚无微信接收端实测数据。

| 作品 | 常规 720p · 1.5 Mbps | 强压 360p · 0.5 Mbps | 重新调参后同档强压 |
| --- | ---: | ---: | ---: |
| 奔马 | 0 / 240 · 99.3% | 135 / 240 · 79.3% | 0 / 240 · 93.7% |
| 游鱼 | 0 / 240 · 99.6% | 118 / 240 · 84.0% | 0 / 240 · 93.8% |
| 风清气正 | 0 / 240 · 99.4% | 141 / 240 · 74.9% | 0 / 240 · 93.5% |

前两列使用同一批 4px 原片。最后一列先让浏览器试压并推荐方案，再导出新的 720p 原片，交给独立的 libx264 压到 360p。这次三个推荐都用了 8px 粗颗粒，种子、方向或大小也可能变化。常规档优先保留细节，严重缩小后可以先试强压档。

- 静帧报警比较轮廓内外及边界附近的亮度、反差和纹理等差异。峰值达到 1× 就标记。动态反差保留率比较连续帧的运动信号。**零报警不能保证每个人在每一帧都看不出轮廓。**
- 调参只有在 240 帧均未报警、无明显停顿、动态反差保留至少 80%、轮廓重合至少 90%、试编码率偏差不超过 20% 时才推荐。试压档位不改变导出分辨率。
- 实际收发可能缩放、丢帧或改变码率。要验证自己的发送路径，打开「实验室 → NG-1 回传标定」，一次发送四组参数，保存接收端文件再导入。[欢迎分享实测，尤其是肉眼能看见但程序没报警的帧。](CONTRIBUTING.md)

## 下载哪个文件？

| | 标准版 | AI 实验版 |
| --- | --- | --- |
| 直接打开 | [index.html](https://github.com/zian10001/NoiseGlyph/raw/refs/heads/main/index.html) | [NoiseGlyph-AI.html](https://github.com/zian10001/NoiseGlyph/raw/refs/heads/main/NoiseGlyph-AI.html) |
| 两版共有 | 多语种文字、本地字体、图片、手绘、动画、六种噪点风格、自动调参和检测 | 同左 |
| 视频取轮廓 | 透明通道、背景色或运动提取 | 另含本地 AI 点选、多主体双向跟踪和画笔修正 |

默认保留一份最近草稿。要换设备，在「作品选项」保存单作品 `.nglyph`。草稿和作品可能含完整原始素材及字体，分享效果请用隐字链接、图案链接或 MP4。可在同一菜单停用或清除草稿。

**从 1.x 升级**　2.0 已移除历史管理、加密、迁移和密码恢复，不会改写旧数据库。旧版历史包和加密工程请用[保留的 1.x 单文件](https://github.com/zian10001/NoiseGlyph/raw/4b302826e9b6fb99721eb76434cd742a1422e0ec/index.html)打开，另存为不带历史的普通单作品。查找旧浏览器草稿时，请保留原浏览器配置和原 HTML 路径。

## 开发

直接改 `NoiseGlyph-AI.html`，运行 `node build.mjs` 生成标准版。两版共享预览、编码和分析代码。[测试与贡献](CONTRIBUTING.md) · [NG-1 基准](baseline.json) · [MIT](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
