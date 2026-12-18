'use strict';
const assert = require('assert');
const C = require('./core.js');

// 均分：5 张图、35 秒 → 每张 7 秒
const plan = C.planSegments(5, 35, 1);
assert.strictEqual(plan.per, 7);
assert.strictEqual(plan.segments[4].end, 35);

// 淡化不能超过单张一半
assert.strictEqual(C.planSegments(2, 4, 10).fade, 1);

// 普通时刻只有一张图，alpha=1
let f = C.frameState(3, plan);
assert.strictEqual(f.length, 1);
assert.strictEqual(f[0].index, 0);
assert.strictEqual(f[0].alpha, 1);

// 淡化中点：两张图各一半
f = C.frameState(6.5, plan);
assert.strictEqual(f.length, 2);
assert.ok(Math.abs(f[0].alpha - 0.5) < 1e-9);
assert.ok(Math.abs(f[1].alpha - 0.5) < 1e-9);
assert.strictEqual(f[1].index, 1);

// 最后一张不淡出到不存在的图
f = C.frameState(34.9, plan);
assert.strictEqual(f.length, 1);
assert.strictEqual(f[0].index, 4);

// 缓推
assert.strictEqual(C.zoomScale(0, true), 1);
assert.ok(Math.abs(C.zoomScale(1, true) - 1.08) < 1e-9);
assert.strictEqual(C.zoomScale(1, false), 1);

// 音频淡入淡出
assert.strictEqual(C.audioGain(0, 35, 2, 3), 0);
assert.strictEqual(C.audioGain(10, 35, 2, 3), 1);
assert.ok(Math.abs(C.audioGain(33.5, 35, 2, 3) - 0.5) < 1e-9);

// 格式选择：MP4 优先，不支持退 WebM
assert.strictEqual(C.pickMimeType(() => true).startsWith('video/mp4'), true);
assert.strictEqual(C.pickMimeType(m => m.includes('webm')).startsWith('video/webm'), true);
assert.strictEqual(C.pickMimeType(() => false), null);

assert.strictEqual(C.formatTime(65.25), '1:05.3');
assert.throws(() => C.planSegments(0, 10, 1));

console.log('core.test.js: all passed');
