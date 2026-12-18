'use strict';
/*
 * 一键成片 — 为小白和图省事的人做的网页剪辑小工具。
 * 拖图片 + 选一段音乐 + 填起止秒数 → 导出竖屏视频。
 * 全部在浏览器本地处理，素材不上传。
 */
const $ = id => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d');

let images = [];        // {img, url, name}
let audioFile = null;
let audioEl = null;
let audioCtx = null, gainNode = null, streamDest = null;
let playing = false, rafId = null;

const mime = window.MediaRecorder
  ? ClipCore.pickMimeType(m => MediaRecorder.isTypeSupported(m))
  : null;
$('mimeInfo').textContent = mime
  ? '当前浏览器可导出 ' + (mime.includes('mp4') ? 'MP4' : 'WebM')
  : '当前浏览器不支持导出，请用 Chrome 打开';

/* ---------- 图片 ---------- */
function addImageFiles(files) {
  [...files].filter(f => f.type.startsWith('image/')).forEach(file => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { images.push({ img, url, name: file.name }); renderThumbs(); drawFrame(0); };
    img.src = url;
  });
}
function renderThumbs() {
  $('thumbs').innerHTML = images.map((it, i) =>
    `<li><img src="${it.url}" alt=""><button data-del="${i}" title="删掉这张">×</button>${i + 1}. ${it.name.slice(0, 10)}</li>`
  ).join('');
  document.querySelectorAll('[data-del]').forEach(btn =>
    btn.onclick = () => { images.splice(+btn.dataset.del, 1); renderThumbs(); drawFrame(0); });
}
$('imgInput').onchange = e => addImageFiles(e.target.files);
const drop = $('drop');
['dragover', 'dragleave', 'drop'].forEach(ev =>
  drop.addEventListener(ev, e => {
    e.preventDefault();
    drop.classList.toggle('over', ev === 'dragover');
    if (ev === 'drop') addImageFiles(e.dataTransfer.files);
  }));

// 示例图：没有素材也能先试，渐变图当占位
$('sampleBtn').onclick = () => {
  const palettes = [['#2e4a3a', '#d9b96a'], ['#31435f', '#e8e2d2'], ['#5b3a2e', '#e6c39a'],
                    ['#3a2e4a', '#c9b8e6'], ['#20302a', '#f2e7c9']];
  palettes.forEach(([a, b], i) => {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 1920);
    grad.addColorStop(0, a); grad.addColorStop(1, b);
    g.fillStyle = grad; g.fillRect(0, 0, 1080, 1920);
    g.fillStyle = 'rgba(255,255,255,.85)';
    g.font = '120px system-ui'; g.textAlign = 'center';
    g.fillText(String(i + 1), 540, 1000);
    const img = new Image();
    img.onload = () => { images.push({ img, url: c.toDataURL(), name: '示例图' + (i + 1) }); renderThumbs(); drawFrame(0); };
    img.src = c.toDataURL();
  });
};

/* ---------- 音乐 ---------- */
$('audioInput').onchange = e => {
  audioFile = e.target.files[0] || null;
  $('audioName').textContent = audioFile ? audioFile.name : '还没选，不选就是静默视频';
  if (audioFile) {
    audioEl = new Audio(URL.createObjectURL(audioFile));
    audioEl.preload = 'metadata';
    audioEl.onloadedmetadata = () => {
      $('endSec').value = audioEl.duration.toFixed(1);
      setStatus('音乐总长 ' + ClipCore.formatTime(audioEl.duration) + '，改起止秒数就能截段。');
    };
  }
};

function settings() {
  const [w, h] = $('sizeSel').value.split('x').map(Number);
  const start = Math.max(0, +$('startSec').value || 0);
  let end = +$('endSec').value || 0;
  if (audioEl && isFinite(audioEl.duration)) {
    if (!end || end > audioEl.duration) end = audioEl.duration;
  }
  const total = audioFile ? Math.max(0.5, end - start)
                          : images.length * Math.max(1, +$('perSec').value || 5);
  return {
    w, h, start, end, total,
    fade: +$('fadeSec').value || 0,
    zoom: $('zoomChk').checked,
    title: $('titleText').value.trim()
  };
}

/* ---------- 画一帧 ---------- */
function drawCover(img, alpha, scale) {
  const cw = canvas.width, ch = canvas.height;
  const base = Math.max(cw / img.width, ch / img.height) * scale;
  const dw = img.width * base, dh = img.height * base;
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
  ctx.globalAlpha = 1;
}
function drawFrame(t) {
  const s = settings();
  if (canvas.width !== s.w || canvas.height !== s.h) { canvas.width = s.w; canvas.height = s.h; }
  ctx.fillStyle = '#171410'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!images.length) {
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.font = Math.round(canvas.width * 0.045) + 'px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('拖几张图片进来，这里就是预览', canvas.width / 2, canvas.height / 2);
    return;
  }
  const plan = ClipCore.planSegments(images.length, s.total, s.fade);
  ClipCore.frameState(t, plan).forEach(f =>
    drawCover(images[f.index].img, f.alpha, ClipCore.zoomScale(f.progress, s.zoom)));
  if (s.title) {
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    const bh = canvas.height * 0.09;
    ctx.fillRect(0, canvas.height - bh, canvas.width, bh);
    ctx.fillStyle = '#fff';
    ctx.font = '600 ' + Math.round(canvas.width * 0.042) + 'px system-ui';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.title, canvas.width / 2, canvas.height - bh / 2);
  }
}
$('sizeSel').onchange = () => drawFrame(0);
$('titleText').oninput = () => drawFrame(0);
drawFrame(0);

/* ---------- 播放（预览 / 导出共用） ---------- */
function ensureAudioGraph() {
  if (!audioEl || audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const src = audioCtx.createMediaElementSource(audioEl);
  gainNode = audioCtx.createGain();
  streamDest = audioCtx.createMediaStreamDestination();
  src.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  gainNode.connect(streamDest);
}

function play(onDone, recorder) {
  const s = settings();
  if (!images.length) { setStatus('先拖几张图片进来，或者点「用示例图」。'); return; }
  playing = true;
  const t0 = performance.now();
  if (audioEl) {
    ensureAudioGraph();
    audioCtx.resume();
    audioEl.currentTime = s.start;
    audioEl.play();
  }
  const tick = now => {
    if (!playing) return;
    const t = (now - t0) / 1000;
    if (t >= s.total) { stop(); onDone && onDone(); return; }
    drawFrame(t);
    if (gainNode) gainNode.gain.value = ClipCore.audioGain(t, s.total, 1.5, 2.5);
    $('progress').hidden = false;
    $('progress').value = t / s.total;
    setStatus((recorder ? '导出中 ' : '预览中 ') +
      ClipCore.formatTime(t) + ' / ' + ClipCore.formatTime(s.total));
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}
function stop() {
  playing = false;
  cancelAnimationFrame(rafId);
  if (audioEl) audioEl.pause();
  $('progress').hidden = true;
  $('previewBtn').disabled = $('exportBtn').disabled = false;
}
function setStatus(msg) { $('status').textContent = msg; }

$('previewBtn').onclick = () => {
  if (playing) { stop(); setStatus('已停止预览。'); return; }
  play(() => setStatus('预览完了，满意就点导出。'));
};

$('exportBtn').onclick = () => {
  if (!images.length) { setStatus('先拖几张图片进来，或者点「用示例图」。'); return; }
  if (!mime) { setStatus('这个浏览器不支持导出，换 Chrome 打开再试。'); return; }
  $('downloadWrap').innerHTML = '';
  $('previewBtn').disabled = $('exportBtn').disabled = true;

  const stream = canvas.captureStream(30);
  if (audioEl) {
    ensureAudioGraph();
    streamDest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
  }
  const chunks = [];
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    const url = URL.createObjectURL(new Blob(chunks, { type: mime }));
    $('downloadWrap').innerHTML =
      `<a href="${url}" download="一键成片.${ext}">⬇ 下载视频（${ext.toUpperCase()}）</a>`;
    setStatus('导完了，点上面的链接下载。');
  };
  recorder.start(250);
  play(() => recorder.stop(), recorder);
};
