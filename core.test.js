'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('./core.js');
let passed = 0;

function test(name, run) {
  run();
  passed += 1;
  console.log('通过：' + name);
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' ≈ ' + expected);
}

test('四个竖屏模板及字幕样式齐全，默认值可直接使用', function () {
  assert.deepEqual(core.TEMPLATES.map(t => t.name),
    ['朋友圈图集', '活动回顾', '产品展示', '生日祝福']);
  assert.equal(new Set(core.TEMPLATES.map(t => t.id)).size, 4);
  for (const template of core.TEMPLATES) {
    assert.equal(template.width / template.height, 9 / 16);
    assert.ok(core.TRANSITIONS.includes(template.transition));
    assert.ok(template.duration > 0);
    assert.ok(template.captionStyle.fontSize > 0);
    assert.ok(template.captionStyle.fontFamily);
    assert.match(template.captionStyle.color, /^#[0-9A-F]{6}$/i);
    assert.match(template.captionStyle.strokeColor, /^#[0-9A-F]{6}$/i);
    assert.ok(template.captionStyle.strokeWidth > 0);
    assert.equal(core.buildTimeline(2, template.duration, 0.5).length, 2);
    assert.equal(core.captionLayout(template, '你好').color, template.captionStyle.color);
  }
});

test('转场列表完整，公共配置不可被意外改写', function () {
  assert.deepEqual(core.TRANSITIONS, ['自动', '淡化', '推近', '左右滑']);
  assert.throws(() => core.TRANSITIONS.push('其他'), TypeError);
  assert.throws(() => { core.TEMPLATES[0].captionStyle.fontSize = 1; }, TypeError);
});

test('导出格式候选顺序和文件后缀固定，错误格式会拒绝', function () {
  assert.deepEqual(core.exportMimeCandidates('mp4'), ['video/mp4;codecs=avc1,mp4a', 'video/mp4']);
  assert.deepEqual(core.exportMimeCandidates('webm'), [
    'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'
  ]);
  assert.equal(core.exportFileExtension('mp4'), 'mp4');
  assert.equal(core.exportFileExtension('webm'), 'webm');
  assert.throws(() => core.exportMimeCandidates('avi'), RangeError);
  assert.throws(() => core.exportFileExtension('avi'), RangeError);
});

test('时间线按重叠转场计算起止，末图无离场转场', function () {
  assert.deepEqual(core.buildTimeline(3, 3, 1), [
    { index: 0, start: 0, end: 3, transitionStart: 2, transitionEnd: 3 },
    { index: 1, start: 2, end: 5, transitionStart: 4, transitionEnd: 5 },
    { index: 2, start: 4, end: 7, transitionStart: 7, transitionEnd: 7 }
  ]);
});

test('空图集、单图、零转场和小数秒', function () {
  assert.deepEqual(core.buildTimeline(0, 3, 0.5), []);
  assert.deepEqual(core.buildTimeline(1, 3, 1), [
    { index: 0, start: 0, end: 3, transitionStart: 3, transitionEnd: 3 }
  ]);
  assert.deepEqual(core.buildTimeline(2, 3, 0).map(s => [s.start, s.end]), [[0, 3], [3, 6]]);
  near(core.buildTimeline(3, 2.5, 0.4)[2].end, 6.7);
  assert.equal(core.buildTimeline(3, 2, 1)[2].start, 2);
});

test('时间线拒绝无效数量、时长、过长转场及溢出', function () {
  for (const count of [-1, 1.5, NaN, Infinity, '3', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => core.buildTimeline(count, 3, 1), RangeError);
  }
  for (const duration of [0, -1, NaN, Infinity, '3']) {
    assert.throws(() => core.buildTimeline(2, duration, 0));
  }
  for (const duration of [-1, 1.6, NaN, Infinity, '1']) {
    assert.throws(() => core.buildTimeline(2, 3, duration));
  }
  assert.throws(() => core.buildTimeline(3, Number.MAX_VALUE, 0), RangeError);
});

test('转场进度覆盖前后、端点、中点和零时长', function () {
  for (const [time, expected] of [[1, 0], [2, 0], [2.5, 0.5], [3, 1], [4, 1]]) {
    assert.equal(core.transitionProgress(time, 2, 3), expected);
  }
  assert.equal(core.transitionProgress(1, 2, 2), 0);
  assert.equal(core.transitionProgress(2, 2, 2), 1);
  assert.equal(core.transitionProgress(3, 2, 2), 1);
  assert.equal(core.transitionProgress(0, -Number.MAX_VALUE, Number.MAX_VALUE), 0.5);
  assert.throws(() => core.transitionProgress(0, 2, 1), RangeError);
  for (const args of [[NaN, 0, 1], [0, Infinity, 1], [0, 0, '1']]) {
    assert.throws(() => core.transitionProgress(...args), TypeError);
  }
});

test('字幕字号、坐标、行高和描边随画幅同比缩放', function () {
  const full = core.captionLayout({ width: 1080, height: 1920 }, '美好的一天');
  const half = core.captionLayout({ width: 540, height: 960 }, '美好的一天');
  assert.equal(full.fontSize, 48);
  assert.equal(full.x, 540);
  for (const key of ['fontSize', 'x', 'y', 'lineHeight', 'maxWidth', 'strokeWidth']) {
    near(half[key], full[key] / 2);
  }
  assert.equal(full.textAlign, 'center');
  assert.equal(full.textBaseline, 'top');
});

test('字幕处理空文案、换行、长文和Unicode，不修改输入', function () {
  const frame = { width: 1080, height: 1920 };
  const before = JSON.stringify(frame);
  assert.deepEqual(core.captionLayout(frame, '').lines, []);
  assert.deepEqual(core.captionLayout(frame, '第一行\r\n第二行').lines, ['第一行', '第二行']);
  const text = '图'.repeat(100);
  const layout = core.captionLayout(frame, text);
  assert.equal(layout.text, text);
  assert.equal(layout.lines.length, 3);
  assert.ok(layout.truncated);
  assert.ok(layout.lines[2].endsWith('…'));
  assert.ok(layout.y >= 0);
  assert.ok(layout.y + layout.lines.length * layout.lineHeight <= frame.height * 0.88 + 1e-9);
  const emoji = core.captionLayout(frame, '😀'.repeat(20));
  assert.equal(emoji.lines.join(''), '😀'.repeat(20));
  assert.equal(emoji.truncated, false);
  assert.equal(JSON.stringify(frame), before);
});

test('字幕支持模板样式、极端比例和字号，并校验输入', function () {
  for (const frame of [
    { width: 1920, height: 1080 },
    { width: 100, height: 1000 },
    { width: 1080, height: 1920, captionStyle: { fontSize: 10000 } }
  ]) {
    const layout = core.captionLayout(frame, '字幕'.repeat(100));
    assert.ok(layout.y >= 0);
    assert.ok(layout.x > 0 && layout.x < frame.width);
    assert.ok(layout.fontSize <= layout.maxWidth);
  }
  for (const frame of [null, {}, { width: 0, height: 1920 },
    { width: 1080, height: Infinity }, { width: 1080, height: -1 },
    { width: 1080, height: 1920, captionStyle: { fontSize: 0 } },
    { width: 1080, height: 1920, captionStyle: { strokeWidth: -1 } }]) {
    assert.throws(() => core.captionLayout(frame, '字幕'));
  }
  assert.throws(() => core.captionLayout({ width: 1080, height: 1920 }, null), TypeError);
});

test('链接类型覆盖所有扩展名、大小写、首尾空白和查询片段', function () {
  const extensions = {
    image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'svg'],
    video: ['mp4', 'webm', 'mov', 'm4v'],
    audio: ['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac']
  };
  for (const [type, names] of Object.entries(extensions)) {
    for (const name of names) {
      assert.equal(core.classifyLink('http://example.com/file.' + name), type);
      assert.equal(core.classifyLink(' \tHTTPS://example.com/file.' + name.toUpperCase() +
        '?download=1&file=other.txt#preview.mp4\n'), type);
    }
  }
});

test('链接类型拒绝非HTTP、无效URL、非字符串及无支持扩展名的路径', function () {
  for (const value of [null, undefined, 42, true, {}, [], new URL('https://example.com/a.jpg'),
    '', '   ', 'not a URL', 'https://', 'https://exa mple.com/a.jpg',
    'https://[invalid]/a.mp4', 'https://example.com:99999/a.mp3',
    '/relative/a.jpg', '//example.com/a.jpg', 'ftp://example.com/a.jpg',
    'file:///tmp/a.mp4', 'data:image/png;base64,AAAA', 'javascript:alert(1)',
    'https://example.com', 'https://example.com/download?file=a.jpg#b.mp4',
    'https://example.jpg', 'https://example.com/a.jpg/',
    'https://example.com/a.jpg/other', 'https://example.com/a.jpg.exe',
    'https://example.com/a.txt', 'https://example.com/a.']) {
    assert.equal(core.classifyLink(value), null);
  }
});

test('链接列表按空白分隔、保序去重并保留原始URL和未知类型链接', function () {
  const first = 'https://example.com/a.JPG?x=1#preview';
  const second = 'http://example.com/watch';
  const third = 'HTTPS://example.com/file.txt';
  assert.deepEqual(core.parseLinkList(' \n' + first + '\r\n' + second + '\t' + first +
    '  ' + third + '\u3000' + second + '\n'), [first, second, third]);
  assert.deepEqual(core.parseLinkList('https://example.com https://example.com/'),
    ['https://example.com', 'https://example.com/']);
});

test('链接列表过滤非HTTP、无效URL、空内容和非字符串输入', function () {
  for (const value of [null, undefined, 42, true, {}, [], '', ' \t\r\n']) {
    assert.deepEqual(core.parseLinkList(value), []);
  }
  assert.deepEqual(core.parseLinkList('说明 ftp://example.com/a.jpg file:///tmp/a.mp4 ' +
    'javascript:alert(1) data:image/png;base64,AAAA //example.com /relative ' +
    'https:// https://[invalid]/a.mp4 https://example.com:99999/a.mp3 ' +
    'http://example.com/good.mp3'), ['http://example.com/good.mp3']);
});

test('分享文案提取紧贴的HTTP链接，去掉尾部中文标点并去重', function () {
  const image = 'https://example.com/photo.jpg?size=large#preview';
  const video = 'http://example.com/video.mp4';
  const audio = 'HTTPS://example.com/audio.MP3';
  assert.deepEqual(core.parseLinkList('分享图片：' + image + '，。；、）】》\n' +
    '【视频：' + video + '】 快来听：' + audio + '！\n' +
    '再次分享：' + image + '。 无效链接：https://'), [image, video, audio]);
  for (const punctuation of ['，', '。', '；', '、', '）', '】', '》', '！', '？',
    '：', '〉', '」', '』', '〕', '｝', '”', '’', '…']) {
    assert.deepEqual(core.parseLinkList('分享：' + image + punctuation), [image]);
  }
  assert.deepEqual(core.parseLinkList('链接：https://example.com/中文.png?name=你好&next=1#图'),
    ['https://example.com/中文.png?name=你好&next=1#图']);
});

test('普通浏览器脚本导出与CommonJS一致，无需DOM和第三方依赖', function () {
  const context = vm.createContext({ URL: URL });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8'), context);
  const browser = context.OneClickClipCore;
  assert.deepEqual(Object.keys(browser).sort(), Object.keys(core).sort());
  assert.equal(JSON.stringify(browser.TEMPLATES), JSON.stringify(core.TEMPLATES));
  assert.equal(JSON.stringify(browser.TRANSITIONS), JSON.stringify(core.TRANSITIONS));
  assert.equal(JSON.stringify(browser.buildTimeline(3, 3, 1)), JSON.stringify(core.buildTimeline(3, 3, 1)));
  assert.equal(browser.transitionProgress(2.5, 2, 3), 0.5);
  assert.equal(JSON.stringify(browser.captionLayout(browser.TEMPLATES[0], '你好')),
    JSON.stringify(core.captionLayout(core.TEMPLATES[0], '你好')));
  assert.equal(browser.classifyLink('https://example.com/a.PNG?x=1#preview'), 'image');
  assert.equal(browser.classifyLink('ftp://example.com/a.mp4'), null);
  assert.equal(JSON.stringify(browser.parseLinkList(
    '分享：https://example.com/a.png。 https://example.com/a.png http://example.com/watch')),
    JSON.stringify(['https://example.com/a.png', 'http://example.com/watch']));
  assert.deepEqual(Object.keys(context), ['URL', 'OneClickClipCore']);
});

console.log('全部通过，共 ' + passed + ' 组测试。');
