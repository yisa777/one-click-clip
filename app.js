(function () {
  'use strict';

  function init() {
    const core = window.OneClickClipCore;
    const ids = ['templates', 'dropZone', 'imageInput', 'imageList',
      'imageItemTemplate', 'musicInput', 'transitionSelect', 'demoBtn',
      'linkInput', 'linkImportBtn', 'previewBtn', 'exportBtn', 'stage',
      'exportProgress', 'downloadLink', 'status'];
    const ui = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
    if (ids.some(id => !ui[id])) return;
    const say = message => { ui.status.textContent = message; };
    const ctx = ui.stage.getContext('2d');
    if (!core || !ctx) {
      say('无法初始化编辑器，请确认 core.js 已加载且浏览器支持 Canvas。');
      ui.previewBtn.disabled = ui.exportBtn.disabled = true;
      return;
    }

    const FPS = 30;
    const items = [];
    let nextId = 0;
    let frame;
    let timeline = [];
    let total = 0;
    let currentTime = 0;
    let importing = false;
    let exporting = false;
    let preview = null;
    let recording = null;
    let downloadURL = null;
    let musicFile = null;
    let audioContext = null;
    let musicCache = null;
    const previewHelp = document.getElementById('preview-help');
    const musicHelp = document.getElementById('music-help');
    const emptyHint = document.querySelector('.image-empty');
    const formatTag = document.querySelector('.format-tag');
    const removeMusic = document.createElement('button');
    removeMusic.type = 'button';
    removeMusic.className = 'button button-secondary';
    removeMusic.textContent = '移除音乐';
    removeMusic.hidden = true;
    ui.musicInput.insertAdjacentElement('afterend', removeMusic);

    function clearDownload() {
      ui.downloadLink.hidden = true;
      ui.downloadLink.removeAttribute('href');
      if (downloadURL) URL.revokeObjectURL(downloadURL);
      downloadURL = null;
      ui.exportProgress.value = 0;
      ui.exportProgress.textContent = '0%';
    }

    function controls() {
      const busy = importing || exporting;
      document.querySelectorAll('#templates button, #imageList input, #imageList button')
        .forEach(element => { element.disabled = busy; });
      [ui.imageInput, ui.musicInput, ui.transitionSelect, ui.demoBtn, removeMusic]
        .forEach(element => { element.disabled = busy; });
      [ui.linkInput, ui.linkImportBtn].forEach(element => { element.disabled = busy; });
      ui.previewBtn.disabled = busy || items.length === 0;
      ui.exportBtn.disabled = busy || items.length === 0;
      ui.previewBtn.textContent = preview ? '■ 停止预览' : '▶ 预览短片';
      ui.exportBtn.textContent = exporting ? '正在导出…' : '↓ 导出视频';
      ui.dropZone.setAttribute('aria-disabled', String(busy));
      ui.stage.setAttribute('aria-busy', String(exporting));
      if (emptyHint) emptyHint.hidden = items.length > 0;
    }

    function rebuildTimeline() {
      timeline = core.buildTimeline(items.length, frame.duration, Math.min(0.7, frame.duration / 2));
      total = timeline.length ? timeline[timeline.length - 1].end : 0;
      if (previewHelp) {
        previewHelp.textContent = `${frame.name} · 每图 ${frame.duration} 秒 · ` +
          `${items.length} 张照片 · 总时长 ${total.toFixed(1)} 秒`;
      }
    }

    function stopSource(source) {
      if (!source) return;
      try { source.stop(); } catch (_) { /* 已结束的音源无需再次停止。 */ }
      source.disconnect();
    }

    function stopPreview() {
      if (!preview) return;
      cancelAnimationFrame(preview.raf);
      stopSource(preview.source);
      preview = null;
      controls();
    }

    function edited() {
      stopPreview();
      clearDownload();
      rebuildTimeline();
      drawFrame(0);
      controls();
    }

    function generateTemplates() {
      const existing = new Map(Array.from(ui.templates.querySelectorAll('[data-template]'))
        .map(button => [button.dataset.template, button]));
      const fragment = document.createDocumentFragment();
      core.TEMPLATES.forEach(template => {
        const original = existing.get(template.id);
        const button = original ? original.cloneNode(true) : document.createElement('button');
        button.type = 'button';
        button.className = 'template-btn';
        button.dataset.template = template.id;
        button.setAttribute('aria-pressed', 'false');
        if (!original) {
          const art = document.createElement('span');
          art.className = `template-art art-${template.id}`;
          art.setAttribute('aria-hidden', 'true');
          const name = document.createElement('strong');
          name.textContent = template.name;
          button.append(art, name);
        }
        button.addEventListener('click', () => applyTemplate(template));
        fragment.append(button);
      });
      ui.templates.replaceChildren(fragment);
      ui.transitionSelect.replaceChildren(...core.TRANSITIONS.map(name => {
        const option = document.createElement('option');
        option.value = option.textContent = name;
        return option;
      }));
    }

    function applyTemplate(template, announce = true) {
      if (importing || exporting) return;
      frame = { ...template, captionStyle: { ...template.captionStyle } };
      ui.transitionSelect.value = frame.transition;
      ui.stage.width = frame.width;
      ui.stage.height = frame.height;
      ui.stage.style.aspectRatio = `${frame.width} / ${frame.height}`;
      ui.stage.setAttribute('aria-label', `${template.name}短片预览画面`);
      const gcd = (a, b) => b ? gcd(b, a % b) : a;
      const divisor = gcd(frame.width, frame.height);
      if (formatTag) {
        formatTag.textContent = `${frame.width / divisor}:${frame.height / divisor} ` +
          (frame.height > frame.width ? '竖屏' : frame.height < frame.width ? '横屏' : '方形');
      }
      ui.templates.querySelectorAll('[data-template]').forEach(button => {
        const selected = button.dataset.template === template.id;
        button.classList.toggle('selected', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      edited();
      if (announce) say(`已应用「${frame.name}」的画幅、转场、每图时长和字幕样式。`);
    }

    function renderList() {
      const fragment = document.createDocumentFragment();
      items.forEach((item, index) => {
        const row = ui.imageItemTemplate.content.firstElementChild.cloneNode(true);
        const thumbnail = row.querySelector('img');
        thumbnail.src = item.url;
        thumbnail.alt = `第 ${index + 1} 张：${item.name}`;
        const input = row.querySelector('.caption-input');
        input.id = `caption-${item.id}`;
        input.value = item.caption;
        row.querySelector('label').htmlFor = input.id;
        input.addEventListener('input', () => {
          if (exporting || importing) return;
          item.caption = input.value;
          stopPreview();
          clearDownload();
          drawFrame(currentTime);
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'button button-secondary remove-image';
        remove.textContent = '删除';
        remove.setAttribute('aria-label', `删除第 ${index + 1} 张照片：${item.name}`);
        remove.addEventListener('click', () => {
          if (exporting || importing) return;
          stopPreview();
          items.splice(items.indexOf(item), 1);
          URL.revokeObjectURL(item.url);
          renderList();
          edited();
          const buttons = ui.imageList.querySelectorAll('.remove-image');
          (buttons[Math.min(index, buttons.length - 1)] || ui.demoBtn).focus();
          say(`已删除照片，剩余 ${items.length} 张。`);
        });
        row.append(remove);
        fragment.append(row);
      });
      ui.imageList.replaceChildren(fragment);
    }

    function loadImage(blob, name, caption = '') {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => {
          if (!image.naturalWidth || !image.naturalHeight) {
            URL.revokeObjectURL(url);
            reject(new Error('图片尺寸无效'));
            return;
          }
          resolve({ id: ++nextId, image, url, name, caption });
        };
        image.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('图片无法解码'));
        };
        image.src = url;
      });
    }

    function videoFirstFrame(blob) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        let settled = false;
        const timer = setTimeout(() => finish(new Error('视频读取超时')), 15000);
        function finish(error, result) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          video.removeEventListener('loadeddata', onFrame);
          video.removeEventListener('error', onError);
          video.removeAttribute('src');
          video.load();
          URL.revokeObjectURL(url);
          if (error) reject(error); else resolve(result);
        }
        function onError() { finish(new Error('视频无法解码')); }
        function onFrame() {
          if (!video.videoWidth || !video.videoHeight) {
            finish(new Error('视频没有可读取的画面'));
            return;
          }
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const paint = canvas.getContext('2d');
          if (!paint) { finish(new Error('浏览器无法读取视频画面')); return; }
          try {
            paint.drawImage(video, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(imageBlob => imageBlob
              ? finish(null, imageBlob)
              : finish(new Error('视频首帧转图片失败')), 'image/png');
          } catch (_) { finish(new Error('视频首帧读取失败')); }
        }
        video.addEventListener('loadeddata', onFrame, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.src = url;
        video.load();
      });
    }

    function fileNameFromUrl(link, fallback) {
      try {
        const segment = new URL(link).pathname.split('/').filter(Boolean).pop();
        return segment ? decodeURIComponent(segment) : fallback;
      } catch (_) { return fallback; }
    }

    function setMusic(file) {
      musicFile = file;
      musicCache = null;
      removeMusic.hidden = false;
      if (musicHelp) musicHelp.textContent = `已选择：${file.name}。音乐较短时自动循环。`;
    }

    async function importLinks() {
      if (importing || exporting) return;
      const links = core.parseLinkList(ui.linkInput.value);
      if (!links.length) { say('请先粘贴链接，再点击导入。'); return; }
      stopPreview();
      importing = true;
      controls();
      say(`正在导入 ${links.length} 个链接…`);
      let added = 0;
      let failed = 0;
      let nonDirect = 0;
      try {
        for (const link of links) {
          try {
            const kind = core.classifyLink(link);
            if (!kind) { failed++; nonDirect++; continue; }
            const response = await fetch(link, { credentials: 'omit' });
            if (!response.ok) throw new Error('下载失败');
            const blob = await response.blob();
            if (!blob.size) throw new Error('内容为空');
            const name = fileNameFromUrl(link, kind === 'audio' ? '背景音乐' : `链接素材.${kind}`);
            if (kind === 'image') {
              items.push(await loadImage(blob, name));
            } else if (kind === 'video') {
              const frameBlob = await videoFirstFrame(blob);
              items.push(await loadImage(frameBlob, `${name}（首帧）`));
            } else if (kind === 'audio') {
              setMusic(new File([blob], name, { type: blob.type || 'audio/mpeg' }));
            }
            added++;
          } catch (_) { failed++; }
        }
        if (!failed) ui.linkInput.value = '';
        const summary = `链接导入完成：成功 ${added} 个，失败 ${failed} 个。`;
        say(summary + (failed
          ? `${nonDirect ? `其中 ${nonDirect} 个不是支持的媒体直链。` : ''} 这个链接浏览器抓不到，请先下载到本地再拖进来。失败的链接已保留，方便重试。`
          : '导入内容已在本机处理。'));
      } finally {
        importing = false;
        renderList();
        edited();
      }
    }

    async function importImages(makeEntries) {
      if (importing || exporting) return;
      stopPreview();
      importing = true;
      controls();
      say('正在本地读取图片…');
      let added = 0;
      let skipped = 0;
      try {
        const entries = await makeEntries();
        // 顺序解码，保持选择顺序并避免同时解码大量原图。
        for (const entry of entries) {
          try {
            items.push(await loadImage(entry.blob, entry.name, entry.caption));
            added++;
          } catch (_) { skipped++; }
        }
        say(`已添加 ${added} 张照片。` + (skipped ? `另有 ${skipped} 个文件无法作为图片读取，已跳过。` : '可填写字幕或直接预览。'));
      } catch (error) {
        say(`添加图片失败：${error.message}`);
      } finally {
        importing = false;
        renderList();
        edited();
      }
    }

    function addFiles(files) {
      const selected = Array.from(files);
      if (!selected.length) return;
      // 不依赖 MIME：部分设备的本地图片没有 type，由图片解码器判断。
      return importImages(() => selected.map(blob => ({ blob, name: blob.name || '本地图片' })));
    }

    async function demoEntries() {
      const palettes = [
        ['#ffba8b', '#da648b', '把美好留在这一刻', '日常的小确幸'],
        ['#63c5bd', '#325e9b', '一起走过的风景', '和喜欢的人一起出发'],
        ['#b09ade', '#514779', '每一份热爱都闪光', '发现生活里的小惊喜'],
        ['#ffd887', '#e78482', '愿每一天都有惊喜', '把今天变成珍贵的回忆']
      ];
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const paint = canvas.getContext('2d');
      if (!paint) throw new Error('浏览器无法生成示例图');
      const entries = [];
      for (const [index, colors] of palettes.entries()) {
        const gradient = paint.createLinearGradient(0, 0, 1080, 1920);
        gradient.addColorStop(0, colors[0]);
        gradient.addColorStop(1, colors[1]);
        paint.fillStyle = gradient;
        paint.fillRect(0, 0, 1080, 1920);
        paint.fillStyle = '#ffffff25';
        paint.beginPath();
        paint.arc(900, 440, 360, 0, Math.PI * 2);
        paint.fill();
        paint.beginPath();
        paint.arc(90, 1540, 460, 0, Math.PI * 2);
        paint.fill();
        paint.fillStyle = '#ffffff';
        paint.textAlign = 'center';
        paint.font = '600 30px sans-serif';
        paint.fillText('一键成片 · 本地示例', 540, 650);
        paint.font = 'bold 200px sans-serif';
        paint.fillText(String(index + 1).padStart(2, '0'), 540, 960);
        paint.font = 'bold 68px sans-serif';
        paint.fillText(colors[2], 540, 1130, 940);
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(result => result ? resolve(result) : reject(new Error('示例图生成失败')), 'image/png');
        });
        entries.push({ blob, name: `渐变示例 ${index + 1}.png`, caption: colors[3] });
      }
      return entries;
    }

    function transform(scale, offset) {
      ctx.translate(frame.width / 2 + offset, frame.height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-frame.width / 2, -frame.height / 2);
    }

    function drawPhoto(index, alpha = 1, scale = 1, offset = 0) {
      const image = items[index].image;
      const ratio = Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight);
      const width = image.naturalWidth * ratio;
      const height = image.naturalHeight * ratio;
      ctx.save();
      ctx.globalAlpha = alpha;
      transform(scale, offset);
      ctx.drawImage(image, (frame.width - width) / 2, (frame.height - height) / 2, width, height);
      ctx.restore();
    }

    function drawCaption(index, alpha = 1, offset = 0) {
      const layout = core.captionLayout(frame, items[index].caption);
      if (!layout.lines.length || alpha <= 0) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(offset, 0);
      ctx.font = `bold ${layout.fontSize}px ${layout.fontFamily}`;
      ctx.textAlign = layout.textAlign;
      ctx.textBaseline = layout.textBaseline;
      ctx.lineJoin = 'round';
      ctx.fillStyle = layout.color;
      ctx.strokeStyle = layout.strokeColor;
      ctx.lineWidth = layout.strokeWidth * 2;
      layout.lines.forEach((line, lineIndex) => {
        const y = layout.y + lineIndex * layout.lineHeight;
        if (layout.strokeWidth > 0) ctx.strokeText(line, layout.x, y, layout.maxWidth);
        ctx.fillText(line, layout.x, y, layout.maxWidth);
      });
      ctx.restore();
    }

    function drawFrame(time) {
      currentTime = Math.max(0, Math.min(time, total));
      ctx.clearRect(0, 0, frame.width, frame.height);
      ctx.fillStyle = '#1b3029';
      ctx.fillRect(0, 0, frame.width, frame.height);
      if (!items.length) {
        ctx.fillStyle = '#ecf3e7';
        ctx.font = 'bold 48px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('添加照片，让回忆动起来', frame.width / 2, frame.height / 2, frame.width * 0.84);
        return;
      }
      // 重叠区间先取尚未结束的前图，才能完整画出它与下一张的转场。
      const found = timeline.findIndex(clip => currentTime < clip.end);
      const index = found < 0 ? items.length - 1 : found;
      const clip = timeline[index];
      const progress = core.transitionProgress(currentTime, clip.transitionStart, clip.transitionEnd);
      if (index === items.length - 1 || progress <= 0) {
        drawPhoto(index);
        drawCaption(index);
        return;
      }
      const modes = core.TRANSITIONS.filter(mode => mode !== '自动');
      const mode = frame.transition === '自动' ? modes[index % modes.length] : frame.transition;
      if (mode === '左右滑') {
        const direction = index % 2 === 0 ? 1 : -1;
        const outgoing = -direction * frame.width * progress;
        const incoming = direction * frame.width * (1 - progress);
        drawPhoto(index, 1, 1, outgoing);
        drawPhoto(index + 1, 1, 1, incoming);
        drawCaption(index, 1, outgoing);
        drawCaption(index + 1, 1, incoming);
      } else {
        const zoom = mode === '推近';
        drawPhoto(index, 1, zoom ? 1 + 0.12 * progress : 1);
        // 下一张叠在不透明前图上，避免两张同时降 alpha 导致中途变黑。
        drawPhoto(index + 1, progress, zoom ? 1 + 0.16 * (1 - progress) : 1);
        drawCaption(index, 1 - progress);
        drawCaption(index + 1, progress);
      }
    }

    async function prepareMusic() {
      const file = musicFile;
      if (!file) return null;
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error('当前浏览器不支持音乐混音，请移除音乐后重试');
      if (!audioContext) audioContext = new AudioContext();
      // 点击处理函数内立即恢复音频上下文，保留用户手势授权。
      await audioContext.resume();
      if (!musicCache || musicCache.file !== file) {
        musicCache = { file, promise: file.arrayBuffer().then(data => audioContext.decodeAudioData(data)) };
      }
      let buffer;
      try { buffer = await musicCache.promise; } catch (_) {
        if (musicCache && musicCache.file === file) musicCache = null;
        throw new Error('音乐无法解码，请换一个音频文件或移除音乐');
      }
      if (audioContext.state !== 'running') throw new Error('音频未能启动，请再次点击播放或导出');
      return { context: audioContext, buffer };
    }

    function playMusic(music, destination) {
      if (!music) return null;
      const source = music.context.createBufferSource();
      source.buffer = music.buffer;
      source.loop = true;
      source.connect(destination || music.context.destination);
      source.start();
      return source;
    }

    async function previewClip() {
      if (importing || exporting || !items.length) return;
      if (preview) {
        stopPreview();
        say('预览已停止。');
        return;
      }
      const session = { raf: 0, source: null };
      preview = session;
      controls();
      say('正在准备预览…');
      try {
        const music = await prepareMusic();
        if (preview !== session) return;
        session.source = playMusic(music);
        const started = performance.now();
        say(`正在预览，共 ${total.toFixed(1)} 秒。`);
        const tick = now => {
          if (preview !== session) return;
          try {
            const time = Math.min((now - started) / 1000, total);
            drawFrame(time);
            if (time >= total) {
              stopPreview();
              say('预览结束，可以导出视频了。');
            } else session.raf = requestAnimationFrame(tick);
          } catch (error) {
            stopPreview();
            say(`预览失败：${error.message}`);
          }
        };
        drawFrame(0);
        session.raf = requestAnimationFrame(tick);
      } catch (error) {
        if (preview === session) {
          stopPreview();
          say(`预览失败：${error.message}`);
        }
      }
    }

    function setProgress(value) {
      ui.exportProgress.value = value;
      ui.exportProgress.textContent = `${Math.floor(value)}%`;
      ui.exportProgress.setAttribute('aria-valuetext', `${Math.floor(value)}%`);
    }

    async function exportClip() {
      if (importing || exporting || !items.length) return;
      if (!ui.stage.captureStream || !window.MediaRecorder) {
        say('当前浏览器不支持视频录制，请使用支持 Canvas 录制与 MediaRecorder 的浏览器。');
        return;
      }
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
        .find(type => window.MediaRecorder.isTypeSupported(type));
      if (!mimeType) {
        say('当前浏览器不支持导出 WebM 视频，请换用支持 WebM 录制的浏览器。');
        return;
      }
      stopPreview();
      exporting = true;
      clearDownload();
      controls();
      say('正在准备本地导出…');
      const session = { recorder: null, stream: null, destination: null, source: null, timer: 0 };
      recording = session;
      try {
        const music = await prepareMusic();
        drawFrame(0);
        session.stream = ui.stage.captureStream(FPS);
        if (music) {
          session.destination = music.context.createMediaStreamDestination();
          session.destination.stream.getAudioTracks().forEach(track => session.stream.addTrack(track));
        }
        const chunks = [];
        const recorder = new window.MediaRecorder(session.stream, { mimeType, videoBitsPerSecond: 6000000 });
        session.recorder = recorder;
        await new Promise((resolve, reject) => {
          let failure = null;
          recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
          recorder.onerror = event => {
            failure = event.error || new Error('录制器出错');
            reject(failure);
          };
          recorder.onstop = () => {
            if (failure) reject(failure);
            else resolve();
          };
          recorder.start(250);
          session.source = playMusic(music, session.destination);
          const started = performance.now();
          say(`正在导出 ${total.toFixed(1)} 秒视频，请保持页面打开…`);
          const tick = () => {
            try {
              const time = Math.min((performance.now() - started) / 1000, total);
              drawFrame(time);
              setProgress(Math.min(99, time / total * 100));
              if (time >= total) {
                stopSource(session.source);
                session.source = null;
                // 给 captureStream 留一帧时间采集最后一张，随后等待最终数据块。
                session.timer = setTimeout(() => {
                  try { if (recorder.state !== 'inactive') recorder.stop(); } catch (error) { reject(error); }
                }, Math.ceil(2000 / FPS));
              } else session.timer = setTimeout(tick, 1000 / FPS);
            } catch (error) { reject(error); }
          };
          tick();
        });
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
        if (!blob.size) throw new Error('未录到视频内容，请重试');
        downloadURL = URL.createObjectURL(blob);
        ui.downloadLink.href = downloadURL;
        ui.downloadLink.download = `一键成片-${frame.id}-${Date.now()}.webm`;
        ui.downloadLink.textContent = `下载视频到设备（${(blob.size / 1024 / 1024).toFixed(1)} MB）`;
        ui.downloadLink.hidden = false;
        setProgress(100);
        say('导出完成！点击下载视频。照片和音乐全程只在本机处理。');
      } catch (error) {
        setProgress(0);
        say(`导出失败：${error.message || '请重试'}`);
      } finally {
        clearTimeout(session.timer);
        stopSource(session.source);
        if (session.recorder && session.recorder.state !== 'inactive') {
          try { session.recorder.stop(); } catch (_) { /* 失败时仍需回收轨道。 */ }
        }
        if (session.stream) session.stream.getTracks().forEach(track => track.stop());
        if (session.destination) {
          session.destination.disconnect();
          session.destination.stream.getTracks().forEach(track => track.stop());
        }
        recording = null;
        exporting = false;
        controls();
      }
    }

    ui.imageInput.addEventListener('change', () => {
      const files = Array.from(ui.imageInput.files);
      ui.imageInput.value = '';
      addFiles(files);
    });
    let dragDepth = 0;
    ui.dropZone.addEventListener('dragenter', event => {
      event.preventDefault();
      if (!importing && !exporting) {
        dragDepth++;
        ui.dropZone.classList.add('is-dragover');
      }
    });
    ui.dropZone.addEventListener('dragover', event => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = importing || exporting ? 'none' : 'copy';
    });
    ui.dropZone.addEventListener('dragleave', event => {
      event.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) ui.dropZone.classList.remove('is-dragover');
    });
    ui.dropZone.addEventListener('drop', event => {
      event.preventDefault();
      dragDepth = 0;
      ui.dropZone.classList.remove('is-dragover');
      if (event.dataTransfer) addFiles(event.dataTransfer.files);
    });
    // 拖出投放区时也阻止浏览器直接打开本地文件。
    ['dragover', 'drop'].forEach(name => window.addEventListener(name, event => { event.preventDefault(); }));
    ui.demoBtn.addEventListener('click', () => importImages(demoEntries));
    ui.linkImportBtn.addEventListener('click', importLinks);
    ui.transitionSelect.addEventListener('change', () => {
      if (importing || exporting) return;
      frame.transition = ui.transitionSelect.value;
      edited();
      say(`已选择${frame.transition === '自动' ? '自动轮换' : frame.transition}转场。`);
    });
    ui.musicInput.addEventListener('change', () => {
      if (importing || exporting) return;
      const selected = ui.musicInput.files[0];
      if (!selected) return;
      setMusic(selected);
      edited();
      say(`已选择音乐「${selected.name}」，预览和导出时会加入。`);
    });
    removeMusic.addEventListener('click', () => {
      if (importing || exporting) return;
      musicFile = musicCache = null;
      ui.musicInput.value = '';
      removeMusic.hidden = true;
      if (musicHelp) musicHelp.textContent = '从设备里选一首音乐，不选也能制作。';
      edited();
      say('已移除背景音乐。');
    });
    ui.previewBtn.addEventListener('click', previewClip);
    ui.exportBtn.addEventListener('click', exportClip);
    window.addEventListener('pagehide', event => {
      stopPreview();
      if (recording) {
        clearTimeout(recording.timer);
        stopSource(recording.source);
        recording.source = null;
        if (recording.recorder && recording.recorder.state !== 'inactive') recording.recorder.stop();
        if (recording.stream) recording.stream.getTracks().forEach(track => track.stop());
      }
      if (event.persisted) return;
      items.forEach(item => URL.revokeObjectURL(item.url));
      if (downloadURL) URL.revokeObjectURL(downloadURL);
      if (audioContext) audioContext.close().catch(() => {});
    });

    generateTemplates();
    applyTemplate(core.TEMPLATES[0], false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
