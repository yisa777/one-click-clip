/*
 * one-click-clip 核心计算：时间均分、淡化、缓推。
 * 纯函数，不碰 DOM，浏览器和 Node 测试共用。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClipCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  // 把总时长均分给每张图；淡化时长不能超过单张时长的一半
  function planSegments(count, totalSeconds, fadeSeconds) {
    if (!count || count < 1) throw new Error('至少需要一张图片');
    if (!(totalSeconds > 0)) throw new Error('总时长必须大于 0');
    var per = totalSeconds / count;
    var fade = clamp(fadeSeconds || 0, 0, per / 2);
    var segments = [];
    for (var i = 0; i < count; i++) {
      segments.push({ index: i, start: i * per, end: (i + 1) * per, duration: per });
    }
    return { count: count, total: totalSeconds, per: per, fade: fade, segments: segments };
  }

  /*
   * 某个时刻画面上该画哪些图：
   * 返回 [{index, alpha, progress}]，progress 是这张图自己的进度（用来算缓推缩放）。
   * 淡化期间返回两张：当前图 alpha 渐减、下一张 alpha 渐增。
   */
  function frameState(t, plan) {
    t = clamp(t, 0, plan.total - 0.0001);
    var i = Math.min(plan.count - 1, Math.floor(t / plan.per));
    var seg = plan.segments[i];
    var progress = clamp((t - seg.start) / seg.duration, 0, 1);
    var fadeStart = seg.end - plan.fade;
    if (plan.fade > 0 && i < plan.count - 1 && t >= fadeStart) {
      var k = clamp((t - fadeStart) / plan.fade, 0, 1);
      var next = plan.segments[i + 1];
      return [
        { index: i, alpha: 1 - k, progress: progress },
        { index: i + 1, alpha: k, progress: clamp((t - next.start) / next.duration, 0, 1) }
      ];
    }
    return [{ index: i, alpha: 1, progress: progress }];
  }

  // 缓推缩放：从 1.0 慢慢推到 1+amount；关掉时恒为 1
  function zoomScale(progress, enabled, amount) {
    if (!enabled) return 1;
    return 1 + (amount == null ? 0.08 : amount) * clamp(progress, 0, 1);
  }

  // 音频淡入淡出增益
  function audioGain(t, total, fadeIn, fadeOut) {
    var g = 1;
    if (fadeIn > 0 && t < fadeIn) g = Math.min(g, t / fadeIn);
    if (fadeOut > 0 && t > total - fadeOut) g = Math.min(g, Math.max(0, (total - t) / fadeOut));
    return clamp(g, 0, 1);
  }

  function formatTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    var m = Math.floor(seconds / 60);
    var s = seconds - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  // 导出格式：优先 MP4，不支持就退 WebM；都没有返回 null
  function pickMimeType(isSupported) {
    var candidates = [
      'video/mp4;codecs=avc1.640028,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm'
    ];
    for (var i = 0; i < candidates.length; i++) {
      if (isSupported(candidates[i])) return candidates[i];
    }
    return null;
  }

  return {
    clamp: clamp,
    planSegments: planSegments,
    frameState: frameState,
    zoomScale: zoomScale,
    audioGain: audioGain,
    formatTime: formatTime,
    pickMimeType: pickMimeType
  };
});
