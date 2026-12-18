# 一键成片

一键成片的目标是：把图片拖进网页，选择本地音乐，套用模板，一键导出竖屏视频。纯前端、零第三方依赖，素材在本地处理，不上传。

已实现：四种模板一键套用、拖拽加图、每图字幕、转场选择、示例图一键试玩、画布预览、带进度条的视频导出与下载。

## 给谁用

面向不会剪辑的小白：整理朋友圈照片、回顾活动、展示产品或制作生日祝福。希望少设置、少操作，用自己的照片和音乐做出短片。

## 怎么用

操作就四步：

1. 拖入图片，调整顺序。
2. 从本地选择音乐。
3. 选择朋友圈图集、活动回顾、产品展示或生日祝福模板，填写字幕。
4. 预览后点击导出，保存竖屏视频到本机。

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

## 本地处理，不上传

当前核心不读取图片或音乐、不发起网络请求，也不保存素材。完整产品将通过浏览器读取用户主动选择的本地文件，在设备内预览、合成和保存；不设置上传接口，不接入统计、云端素材或远程字体。文档和代码不含私人信息、外部链接或外部资源引用。

## 后续计划

- 增加图片拖拽、排序、删除和字幕编辑界面。
- 接入本地音乐选择、音量调节、裁切和淡入淡出。
- 用 Canvas 绘制图片、字幕和各类转场，提供竖屏预览。
- 接入浏览器原生媒体能力完成音画合成与视频导出，并检测支持的格式。
- 补充导出进度、取消、内存回收、失败提示和移动端兼容验证。
