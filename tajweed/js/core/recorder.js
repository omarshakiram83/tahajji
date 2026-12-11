// مسجل الصوت: بدء، إيقاف مؤقت واستكمال، استماع قبل الإرسال، إعادة، حذف
import { h, toast, fmtTime } from './ui.js';

export function pickMime() {
  const c = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/ogg;codecs=opus'];
  if (!window.MediaRecorder) return null;
  return c.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
}
export const extFor = mime => /mp4|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm';

// يعيد عنصر واجهة + وعد بالنتيجة عبر onReady(blob, seconds)
export function recorderWidget({ onChange, label = 'سجّل تلاوتك' } = {}) {
  let rec, stream, chunks = [], blob = null, secs = 0, tick, state = 'idle', ac, analyser, raf;
  const time = h('span.rec-time', '0:00');
  const meter = h('div.rec-meter', h('i'));
  const audio = h('audio.rec-audio', { controls: true, hidden: true, preload: 'metadata' });
  const status = h('span.rec-status', label);
  const bStart = h('button.btn.rec-start', { type: 'button', onclick: () => start() }, '🎙 بدء التسجيل');
  const bPause = h('button.btn', { type: 'button', hidden: true, onclick: () => pauseResume() }, '⏸ إيقاف مؤقت');
  const bStop = h('button.btn.primary', { type: 'button', hidden: true, onclick: () => stop() }, '⏹ إنهاء');
  const bRedo = h('button.btn', { type: 'button', hidden: true, onclick: () => reset(true) }, '↺ إعادة التسجيل');
  const bDel = h('button.btn.danger-ghost', { type: 'button', hidden: true, onclick: () => reset(false) }, '🗑 حذف');
  const el = h('div.recorder', h('div.rec-top', h('span.rec-dot'), status, time, meter), h('div.rec-btns', bStart, bPause, bStop, bRedo, bDel), audio);
  const ui = () => {
    el.dataset.state = state;
    bStart.hidden = state !== 'idle'; bPause.hidden = !(state === 'rec' || state === 'paused'); bStop.hidden = bPause.hidden;
    bRedo.hidden = bDel.hidden = state !== 'done'; audio.hidden = state !== 'done';
    bPause.textContent = state === 'paused' ? '▶ استكمال' : '⏸ إيقاف مؤقت';
    status.textContent = { idle: label, rec: 'جارٍ التسجيل…', paused: 'متوقف مؤقتًا', done: 'استمع لتسجيلك قبل الإرسال' }[state];
    time.textContent = fmtTime(secs);
  };
  async function start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast('المتصفح لا يدعم التسجيل. استخدم Safari أو Chrome حديثًا.', 'err', 6000);
    const mime = pickMime(); if (mime === null) return toast('المتصفح لا يدعم التسجيل الصوتي', 'err');
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { return toast('لم يُسمح باستخدام الميكروفون. فعّل الإذن من إعدادات المتصفح ثم أعد المحاولة.', 'err', 7000); }
    chunks = []; secs = 0;
    rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    rec.ondataavailable = e => e.data && e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' });
      audio.src = URL.createObjectURL(blob); state = 'done'; ui(); stopStream();
      onChange && onChange(blob, secs);
    };
    rec.start(1000); state = 'rec'; ui();
    tick = setInterval(() => { if (state === 'rec') { secs++; time.textContent = fmtTime(secs); } }, 1000);
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); analyser = ac.createAnalyser(); ac.createMediaStreamSource(stream).connect(analyser); const data = new Uint8Array(analyser.fftSize);
      const loop = () => { analyser.getByteTimeDomainData(data); let m = 0; for (const v of data) m = Math.max(m, Math.abs(v - 128)); meter.firstChild.style.width = Math.min(100, m / 1.1) + '%'; raf = requestAnimationFrame(loop); }; loop(); } catch { }
  }
  function pauseResume() {
    if (!rec) return;
    if (state === 'rec') { if (rec.pause && rec.state === 'recording') { rec.pause(); state = 'paused'; } else toast('هذا الجهاز لا يدعم الإيقاف المؤقت، استخدم «إنهاء»', 'warn'); }
    else if (state === 'paused') { rec.resume(); state = 'rec'; }
    ui();
  }
  function stop() { if (rec && rec.state !== 'inactive') rec.stop(); clearInterval(tick); }
  function stopStream() { stream && stream.getTracks().forEach(t => t.stop()); cancelAnimationFrame(raf); try { ac && ac.close(); } catch { } meter.firstChild.style.width = '0'; }
  function reset(again) { blob = null; secs = 0; audio.removeAttribute('src'); state = 'idle'; ui(); onChange && onChange(null, 0); if (again) start(); }
  ui();
  return { el, get blob() { return blob; }, get seconds() { return secs; }, get mime() { return blob ? blob.type : ''; }, reset: () => reset(false), destroy: () => { stop(); stopStream(); } };
}

// مشغل متقدم للمعلم: سرعة، تقديم/تأخير، علامات زمنية
export function audioPlayer(src, { marks = [], onMark, onSeekMark } = {}) {
  const a = h('audio', { src, preload: 'metadata' });
  const cur = h('span.ap-time', '0:00'), dur = h('span.ap-time', '0:00');
  const bar = h('input.ap-bar', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'موضع التشغيل', oninput: e => { if (a.duration) a.currentTime = a.duration * e.target.value / 1000; } });
  const markLayer = h('div.ap-marks');
  const play = h('button.btn.primary.ap-play', { type: 'button', onclick: () => a.paused ? a.play() : a.pause() }, '▶');
  const speed = h('select.ap-speed', { title: 'سرعة التشغيل', onchange: e => a.playbackRate = +e.target.value }, [0.5, 0.75, 1, 1.25, 1.5, 2].map(s => h('option', { value: s, selected: s === 1 }, s + '×')));
  const skip = d => h('button.btn.sm', { type: 'button', onclick: () => a.currentTime = Math.max(0, a.currentTime + d) }, d > 0 ? `+${d}ث` : `${d}ث`);
  const markBtn = onMark ? h('button.btn.sm.accent', { type: 'button', title: 'وضع علامة خطأ عند الموضع الحالي', onclick: () => onMark(a.currentTime) }, '📍 علامة خطأ هنا') : null;
  a.addEventListener('play', () => play.textContent = '⏸'); a.addEventListener('pause', () => play.textContent = '▶');
  a.addEventListener('timeupdate', () => { cur.textContent = fmtTime(a.currentTime); if (a.duration && isFinite(a.duration)) bar.value = 1000 * a.currentTime / a.duration; });
  a.addEventListener('loadedmetadata', () => { fixDuration(a).then(() => { dur.textContent = fmtTime(a.duration); drawMarks(); }); });
  function drawMarks(list = marks) {
    marks = list; markLayer.replaceChildren(...(a.duration && isFinite(a.duration) ? list.map(m => h('button.ap-mark', { type: 'button', title: fmtTime(m.at_sec) + ' — ' + m.note, style: { right: (100 * m.at_sec / a.duration) + '%' }, onclick: () => { a.currentTime = m.at_sec; onSeekMark && onSeekMark(m); } })) : []));
  }
  const el = h('div.aplayer', a, h('div.ap-row', play, cur, h('div.ap-track', bar, markLayer), dur), h('div.ap-row.ap-tools', skip(-5), skip(5), speed, markBtn));
  return { el, audio: a, setMarks: drawMarks, seek: t => { a.currentTime = t; a.play(); } };
}
// بعض ملفات webm لا تحمل المدة؛ هذه حيلة لحسابها
function fixDuration(a) {
  return new Promise(res => {
    if (a.duration && isFinite(a.duration)) return res();
    a.currentTime = 1e7;
    a.addEventListener('timeupdate', function f() { a.removeEventListener('timeupdate', f); a.currentTime = 0; res(); });
  });
}
