# 一键成片

一键成片的目标是：把图片拖进网页或粘贴素材直链，选择音乐，套用模板，一键导出视频。纯前端、零第三方依赖；选取的本地素材在浏览器内处理，不上传到本项目的服务器。

已实现：四种模板一键套用、拖拽加图与照片拖拽排序、图片/视频/音频直链导入、每图字幕、转场选择、示例图一键试玩、画布预览、MP4/WebM 视频导出与下载，以及草稿自动保存与恢复。

## 给谁用

面向不会剪辑的小白：整理朋友圈照片、回顾活动、展示产品或制作生日祝福。希望少设置、少操作，用自己的照片和音乐做出短片。

## 怎么用

操作就四步：

1. 拖入图片，调整顺序。
2. 从本地选择音乐。
3. 选择朋友圈图集、活动回顾、产品展示或生日祝福模板，填写字幕。
4. 预览后点击导出，保存竖屏视频到本机。

项目支持直接导出 MP4（浏览器不支持时会自动回退到 WebM），照片顺序可以在照片列表中拖动调整。编辑过程中，模板、照片、字幕、转场和导出格式会自动保存为本机草稿；重新打开页面后可以继续上次的内容，音乐文件需要重新选择。

在照片区也可以粘贴素材直链：支持 URL 路径以 `.jpg`、`.jpeg`、`.png`、`.webp`、`.gif`、`.avif`、`.bmp`、`.svg` 结尾的图片，`.mp4`、`.webm`、`.mov`、`.m4v` 结尾的视频，以及 `.mp3`、`.m4a`、`.wav`、`.ogg`、`.flac`、`.aac` 结尾的音频。链接可以一行一个，也可以从分享文案中粘贴；导入时会提取其中的 HTTP(S) 链接。图片进入图集，视频提取首帧进入图集，音频设为背景音乐。

浏览器会直接请求粘贴的链接（不携带登录凭据）。若链接不是媒体直链、服务器拒绝跨域访问、需要登录，或浏览器无法解码，素材可能抓取失败。请先用浏览器下载到本地，再把文件拖入照片区或通过设备选择。成功导入全部链接后输入框会清空；有失败项时会保留原文，方便调整后重试。

抖音、B站等平台的分享链接通常是网页地址，网页端无法直接解析出媒体文件。可以先用独立开源项目 [LinkDownloader](https://github.com/MoyerZhang-Claude/link-downloader) 下载视频或图片，再将下载文件拖进一键成片。LinkDownloader 是 GPL 许可的独立项目；本项目没有包含或嵌入它的代码。

当前可在 Node 中运行测试，无需安装依赖或构建：

```sh
node core.test.js
```

Node 调用示例：

```js
const { TEMPLATES, TRANSITIONS, buildTimeline, transitionProgress, captionLayout } = require('./core.js');
const template = TEMPLATES[0];
const timeline = buildTimeline(3, template.duration, 1);
const progress = transitionProgress(2.5, timeline[0].transitionStart, timeline[0].transitionEnd);
const caption = captionLayout(template, '把美好留在这一刻');
console.log(TRANSITIONS, timeline, progress, caption);
```

浏览器在现有页面中按顺序加入以下脚本即可使用，所有接口挂在 `OneClickClipCore` 上：

```html
<script src="./core.js"></script>
<script>
  const core = window.OneClickClipCore;
  const timeline = core.buildTimeline(3, 3, 1);
  const caption = core.captionLayout(core.TEMPLATES[0], '美好的一天');
  console.log(timeline, caption);
</script>
```

## 核心接口

`TEMPLATES` 是只读数组，每项包含 `id`、`name`、画幅 `width/height`、默认转场 `transition`、每图秒数 `duration` 和 `captionStyle`。字幕样式包含 `fontFamily`、基准字号 `fontSize`、`color`、描边颜色 `strokeColor` 和宽度 `strokeWidth`。字号及描边以 1080 × 1920 为基准。

| 模板 | 画幅 | 默认转场 | 每图秒数 | 基准字号 | 字色 | 描边颜色 / 宽度 |
| --- | --- | --- | --- | --- | --- | --- |
| 朋友圈图集 | 1080 × 1920 | 淡化 | 3 | 48 | #FFFFFF | #222222 / 3 |
| 活动回顾 | 1080 × 1920 | 左右滑 | 2.5 | 52 | #FFFFFF | #000000 / 4 |
| 产品展示 | 1080 × 1920 | 推近 | 4 | 46 | #FFFFFF | #111111 / 3 |
| 生日祝福 | 1080 × 1920 | 淡化 | 3.5 | 56 | #FFE6A7 | #713C5B / 4 |

`TRANSITIONS` 为只读列表：自动、淡化、推近、左右滑。“自动”供未来界面选择模板默认转场；当前核心提供选项和进度计算，具体动画由后续渲染层实现。

`buildTimeline(imageCount, duration, transitionDuration)` 返回图片片段数组：

```js
[
  { index: 0, start: 0, end: 3, transitionStart: 2, transitionEnd: 3 },
  { index: 1, start: 2, end: 5, transitionStart: 4, transitionEnd: 5 },
  { index: 2, start: 4, end: 7, transitionStart: 7, transitionEnd: 7 }
]
```

时间单位均为秒。每图时长包含转场，相邻图片重叠，总时长为 `图片数 × 每图时长 − (图片数 − 1) × 转场时长`；空图集返回 `[]`，总时长为 0。图片数须为非负安全整数，每图时长须为正有限数字，转场时长须为有限数字且在 0 到每图时长的一半之间，避免三张图片同时参与转场。末图没有离场转场，其转场起止均为片段结束时间；播放区间使用 `[start, end)`，最后一帧由渲染层处理。无效参数会抛出异常。

`transitionProgress(time, start, end)` 返回线性进度 0～1；转场前为 0，结束后为 1。零时长在起点由 0 变为 1。三个参数须为有限数字，结束时间不得早于开始时间。只在确有下一张图片时使用离场转场进度。

`captionLayout({ width, height, captionStyle? }, caption)` 接受正有限宽高和字符串字幕，也可直接把模板作为第一个参数。返回 `fontSize`、`x/y`、`lines`、`lineHeight`、`maxWidth`、颜色、描边和对齐方式等渲染数据。`x/y` 是首行顶部中心坐标，后续行依次增加 `lineHeight`。字幕水平居中，底部留出画幅高度的 12%。字号和描边随画幅等比缩放，超大自定义字号另受安全区限制。

布局保留显式换行，按每个 Unicode 码点占一字宽估算自动换行，最多三行；超长文案加省略号并返回 `truncated: true`，原文保留在 `text`。空字幕的 `lines` 为 `[]`，渲染层应跳过绘制。这里不做字体实际测量或复杂表情字形分析，后续预览层可结合实际字体细化。函数不改写传入对象。

## 技术栈与文件

原生 JavaScript，无第三方依赖、打包工具或后端。浏览器通过全局对象使用，Node 通过 `module.exports` 使用。

- `core.js`：模板、转场列表、时间线和字幕布局纯逻辑，不访问 DOM。
- `core.test.js`：使用 Node 内置 `assert` 测试，并用内置 `vm` 验证浏览器全局导出。
- `README.md`：项目说明、接口约定与后续计划。

## 本地处理

图片、视频首帧和音乐在浏览器内读取、预览、合成和保存，本项目不设置素材上传接口，也不接入统计、云端素材或远程字体。使用直链导入时，浏览器会向用户粘贴的素材地址发起请求；这些请求直接访问对应来源，可能受来源服务器的跨域策略限制。文档不包含私人信息。

## 后续计划

- 增加照片排序、音乐音量调节和裁切。
- 扩展更多可识别的媒体直链格式。
- 补充取消导出和移动端浏览器兼容验证。
