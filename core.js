(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.OneClickClipCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TRANSITIONS = Object.freeze(['自动', '淡化', '推近', '左右滑']);
  const EXPORT_FORMATS = Object.freeze({
    mp4: Object.freeze({
      label: 'MP4', extension: 'mp4',
      mimeTypes: Object.freeze(['video/mp4;codecs=avc1,mp4a', 'video/mp4'])
    }),
    webm: Object.freeze({
      label: 'WebM', extension: 'webm',
      mimeTypes: Object.freeze(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'])
    })
  });
  const TEMPLATES = Object.freeze([
    { id: 'moments', name: '朋友圈图集', width: 1080, height: 1920,
      transition: '淡化', duration: 3,
      captionStyle: { fontFamily: 'sans-serif', fontSize: 48, color: '#FFFFFF',
        strokeColor: '#222222', strokeWidth: 3 } },
    { id: 'event', name: '活动回顾', width: 1080, height: 1920,
      transition: '左右滑', duration: 2.5,
      captionStyle: { fontFamily: 'sans-serif', fontSize: 52, color: '#FFFFFF',
        strokeColor: '#000000', strokeWidth: 4 } },
    { id: 'product', name: '产品展示', width: 1080, height: 1920,
      transition: '推近', duration: 4,
      captionStyle: { fontFamily: 'sans-serif', fontSize: 46, color: '#FFFFFF',
        strokeColor: '#111111', strokeWidth: 3 } },
    { id: 'birthday', name: '生日祝福', width: 1080, height: 1920,
      transition: '淡化', duration: 3.5,
      captionStyle: { fontFamily: 'sans-serif', fontSize: 56, color: '#FFE6A7',
        strokeColor: '#713C5B', strokeWidth: 4 } }
  ].map(function (template) {
    Object.freeze(template.captionStyle);
    return Object.freeze(template);
  }));

  function parseHttpUrl(value) {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value.trim());
      return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
    } catch (_) {
      return null;
    }
  }

  function classifyLink(url) {
    const parsed = parseHttpUrl(url);
    if (!parsed) return null;
    const pathname = parsed.pathname.toLowerCase();
    if (/\.(jpg|jpeg|png|webp|gif|avif|bmp|svg)$/.test(pathname)) return 'image';
    if (/\.(mp4|webm|mov|m4v)$/.test(pathname)) return 'video';
    if (/\.(mp3|m4a|wav|ogg|flac|aac)$/.test(pathname)) return 'audio';
    return null;
  }

  function parseLinkList(text) {
    if (typeof text !== 'string') return [];
    const links = [];
    const seen = new Set();
    for (const part of text.split(/\s+/)) {
      const start = part.search(/https?:\/\//i);
      // 分享文案可紧贴链接；去掉尾部中文标点后保留原始链接字符串。
      const link = (start < 0 ? part : part.slice(start)).trim()
        .replace(/[，。；、！？：）】》〉」』〕｝”’…]+$/u, '');
      if (parseHttpUrl(link) && !seen.has(link)) {
        seen.add(link);
        links.push(link);
      }
    }
    return links;
  }

  function exportMimeCandidates(format) {
    if (!Object.prototype.hasOwnProperty.call(EXPORT_FORMATS, format)) {
      throw new RangeError('导出格式不受支持');
    }
    return EXPORT_FORMATS[format].mimeTypes.slice();
  }

  function exportFileExtension(format) {
    if (!Object.prototype.hasOwnProperty.call(EXPORT_FORMATS, format)) {
      throw new RangeError('导出格式不受支持');
    }
    return EXPORT_FORMATS[format].extension;
  }

  function finite(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(name + '必须是有限数字');
    }
  }

  // 每图时长包含转场；相邻图片重叠，末图没有离场转场。单位：秒。
  function buildTimeline(imageCount, duration, transitionDuration) {
    if (!Number.isSafeInteger(imageCount) || imageCount < 0) {
      throw new RangeError('图片数必须是非负安全整数');
    }
    finite(duration, '每图时长');
    finite(transitionDuration, '转场时长');
    if (duration <= 0 || transitionDuration < 0 || transitionDuration > duration / 2) {
      throw new RangeError('每图时长须大于0，转场时长须在0到每图时长的一半之间');
    }
    const step = duration - transitionDuration;
    if (imageCount > 0 && !Number.isFinite((imageCount - 1) * step + duration)) {
      throw new RangeError('时间线总时长超出数值范围');
    }
    return Array.from({ length: imageCount }, function (_, index) {
      const start = index * step;
      const end = start + duration;
      return { index: index, start: start, end: end,
        transitionStart: index < imageCount - 1 ? end - transitionDuration : end,
        transitionEnd: end };
    });
  }

  // 线性进度，区间外钳制到0或1；零时长在起点瞬间完成。
  function transitionProgress(time, start, end) {
    finite(time, '当前时间');
    finite(start, '转场开始时间');
    finite(end, '转场结束时间');
    if (end < start) throw new RangeError('结束时间不能早于开始时间');
    if (end === start) return time < start ? 0 : 1;
    // 先比较端点，避免极大时间值相减溢出。
    if (time <= start) return 0;
    if (time >= end) return 1;
    const span = end - start;
    return Number.isFinite(span)
      ? (time - start) / span
      : (time / 2 - start / 2) / (end / 2 - start / 2);
  }

  // frame可直接传模板；字幕按每个Unicode码点占一字宽保守估算。
  function captionLayout(frame, caption) {
    if (!frame || typeof frame !== 'object') throw new TypeError('画幅必须是对象');
    finite(frame.width, '画幅宽度');
    finite(frame.height, '画幅高度');
    if (frame.width <= 0 || frame.height <= 0) throw new RangeError('画幅宽高须大于0');
    if (typeof caption !== 'string') throw new TypeError('字幕必须是字符串');
    const style = Object.assign({}, TEMPLATES[0].captionStyle, frame.captionStyle);
    finite(style.fontSize, '字幕字号');
    finite(style.strokeWidth, '字幕描边');
    if (style.fontSize <= 0 || style.strokeWidth < 0) {
      throw new RangeError('字幕字号须大于0，描边须不小于0');
    }
    const scale = Math.min(frame.width / 1080, frame.height / 1920);
    const maxWidth = frame.width * 0.84;
    // 限制极大自定义字号，保证三行字幕仍在底部安全区内。
    const fontSize = Math.min(style.fontSize * scale, frame.height * 0.06, maxWidth);
    const lineHeight = fontSize * 1.35;
    const columns = Math.max(1, Math.floor(maxWidth / fontSize));
    const lines = [];
    let truncated = false;
    if (caption.length > 0) {
      const paragraphs = caption.replace(/\r\n?/g, '\n').split('\n');
      outer: for (const paragraph of paragraphs) {
        const chars = Array.from(paragraph);
        for (let offset = 0; offset < Math.max(1, chars.length); offset += columns) {
          if (lines.length === 3) { truncated = true; break outer; }
          lines.push(chars.slice(offset, offset + columns).join(''));
        }
      }
    }
    if (truncated) {
      lines[2] = Array.from(lines[2]).slice(0, columns - 1).join('') + '…';
    }
    return { text: caption, lines: lines, truncated: truncated,
      fontSize: fontSize, fontFamily: style.fontFamily, color: style.color,
      strokeColor: style.strokeColor, strokeWidth: style.strokeWidth * scale,
      x: frame.width / 2, y: frame.height * 0.88 - lines.length * lineHeight,
      lineHeight: lineHeight, maxWidth: maxWidth,
      textAlign: 'center', textBaseline: 'top' };
  }

  return Object.freeze({ TEMPLATES: TEMPLATES, TRANSITIONS: TRANSITIONS, EXPORT_FORMATS: EXPORT_FORMATS,
    buildTimeline: buildTimeline, transitionProgress: transitionProgress,
    captionLayout: captionLayout, classifyLink: classifyLink, parseLinkList: parseLinkList,
    exportMimeCandidates: exportMimeCandidates, exportFileExtension: exportFileExtension });
});
