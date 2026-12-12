// وضع العرض/الحصة: شرائح تفاعلية + ظهور تدريجي + كتابة فوق الشرائح + سبورة + مؤقت
import { h, $, toast, errToast, debounce, modal, promptDialog } from '../core/ui.js';
import { sb, state, rpc, upload, uid } from '../core/sb.js';
import { renderSlide } from './render.js';
import { loadLessons, flatten } from './curricula.js';
import { Board, boardToolbar } from './board.js';

const LS = 'tajweed-present';
export async function mountPresenter(root, { mode = 'teacher', lessonKey } = {}) {
  const teacher = mode === 'teacher';
  document.body.classList.add('presenting');
  root.replaceChildren(h('div.loading', h('span.spinner'), 'جارٍ تحميل الدروس…'));
  let lessons = await loadLessons('tajweed1');
  let saved = JSON.parse(localStorage.getItem(LS + (teacher ? '' : '-s')) || '{}');
  if (teacher && sb && state.profile) {
    const { data } = await sb.from('teacher_state').select('data').eq('teacher_id', state.profile.id).maybeSingle();
    if (data && data.data && data.data.updated > (saved.updated || 0)) saved = data.data;
  }
  saved.pos = saved.pos || {};
  const prefs = Object.assign({ zoom: 1, arrows: 'rtl' }, saved.prefs || {});

  let cur = null, flat = [], si = 0, shown = 0, frags = [], slideEl = null;
  let ann = null, annBar = null, annStore = {}, board = null, boardWrap = null, boardId = null;

  // ---------- الهيكل ----------
  const stage = h('div.stage', { onclick: e => { if (e.target.closest('button,a,.ask,input,select,textarea,.board-toolbar') || ann) return; next(); } });
  const counter = h('span.pc-counter');
  const stepDots = h('span.pc-dots');
  const titleEl = h('span.pc-title');
  const progress = h('div.pc-progress', h('i'));
  const btn = (txt, title, fn, cls = '') => h('button.pc-btn' + cls, { type: 'button', title, 'aria-label': title, onclick: e => { e.stopPropagation(); fn(e); } }, txt);
  const annBtn = btn('✎', 'الكتابة فوق الشريحة (P)', () => toggleAnnotate());
  const controls = h('div.pc-bar',
    h('div.pc-left', btn('☰', 'اختيار الدرس (L)', () => pickLesson()), btn('§', 'فهرس الدرس – الانتقال لأي جزء (T)', () => toc()), titleEl),
    h('div.pc-mid', btn('→', 'السابق', () => prev()), counter, stepDots, btn('←', 'التالي', () => next())),
    h('div.pc-right',
      btn('A−', 'تصغير النص (-)', () => setZoom(prefs.zoom - 0.1)), btn('A+', 'تكبير النص (+)', () => setZoom(prefs.zoom + 0.1)),
      btn('◉', 'إظهار كل أجزاء الشريحة (A)', () => revealAll()),
      teacher ? annBtn : null,
      teacher ? btn('🖊', 'السبورة (B)', () => openBoard()) : null,
      teacher ? btn('⏱', 'مؤقت النشاط', () => timer()) : null,
      btn('⛶', 'ملء الشاشة (F)', () => fullscreen()),
      btn('⚙', 'إعدادات العرض', () => settings()),
      btn('⌂ خروج', teacher ? 'الخروج إلى لوحة المعلم' : 'الخروج إلى الدروس', () => exitPresenter(), '.pc-exit-btn')));
  // زر خروج ثابت ظاهر دائمًا (للمس على الجوال والآيباد حيث لا توجد لوحة مفاتيح)
  const exitFab = h('button.pc-exit', { type: 'button', title: 'خروج من العرض', 'aria-label': 'خروج من العرض', onclick: e => { e.stopPropagation(); exitPresenter(); } }, '✕');
  const app = h('div.presenter', stage, progress, controls, exitFab, h('div.pc-hint', 'انقر أو استخدم الأسهم للتقدم • H لإخفاء الأدوات'));
  root.replaceChildren(app);

  // إخفاء الأدوات تلقائيًا
  let hideT; const wake = () => { app.classList.remove('idle'); clearTimeout(hideT); hideT = setTimeout(() => app.classList.add('idle'), 2600); };
  app.addEventListener('pointermove', wake); wake();

  // ---------- التنقل ----------
  function openLesson(key, pos) {
    const found = lessons.find(l => l.key === key);
    if (!teacher && key && key === lessonKey && !found) {
      cur = null; flat = []; titleEl.textContent = '';
      stage.replaceChildren(h('div.locked-msg', h('div.lock-ic', '🔒'), h('h2', 'هذا الدرس مغلق'), h('p', 'يفتحه المعلم عند شرحه في الحصة، وسيصلك إشعار عند فتحه.')));
      return;
    }
    const row = found || lessons[0];
    if (!row) { cur = null; flat = []; stage.replaceChildren(h('div.locked-msg', h('div.lock-ic', teacher ? '📭' : '🔒'), h('h2', teacher ? 'لا توجد دروس' : 'لا توجد دروس مفتوحة بعد'), teacher ? null : h('p', 'تُفتح الدروس عندما يشرحها المعلم في الحصة.'))); return; }
    // فتح الدرس للطلاب تلقائيًا عندما يعرضه المعلم
    if (teacher && sb && row.is_open === false) {
      row.is_open = true;
      sb.from('lessons').update({ is_open: true }).eq('key', row.key).then(({ error }) => { if (error) { row.is_open = false; console.error(error); } else toast('🔓 فُتح درس «' + row.title + '» للطلاب'); });
    }
    closeAnnotate(); annStore = JSON.parse(localStorage.getItem(LS + '-ann-' + row.key) || '{}');
    cur = row; flat = flatten(row.lesson);
    const p = pos || saved.pos[row.key] || { slide: 0, step: 0 };
    titleEl.textContent = row.lesson.title;
    show(Math.min(p.slide, flat.length - 1), p.step);
    saved.lastLesson = row.key; persist();
    if (!teacher) history.replaceState(null, '', '#/s/lesson/' + row.key);
  }
  function show(i, step = 0) {
    if (ann) saveAnnotation();
    si = Math.max(0, Math.min(i, flat.length - 1));
    const f = flat[si];
    slideEl = renderSlide(f.slide, { lessonTitle: cur.lesson.title, sectionTitle: f.section, tone: f.tone });
    stage.replaceChildren(slideEl);
    frags = [...slideEl.querySelectorAll('.frag')];
    shown = Math.max(0, Math.min(step, frags.length));
    if (!teacher && prefs.studentAll) shown = frags.length;
    applyFrags(false);
    counter.textContent = `${si + 1} / ${flat.length}`;
    progress.firstChild.style.width = ((si + 1) / flat.length * 100) + '%';
    stage.style.setProperty('--zoom', prefs.zoom);
    if (ann) loadAnnotation();
    persist();
  }
  function applyFrags(scroll = true) {
    frags.forEach((f, i) => { f.classList.toggle('in', i < shown); f.classList.toggle('last', i === shown - 1); });
    stepDots.replaceChildren(...frags.map((_, i) => h('i' + (i < shown ? '.on' : ''))));
    if (scroll && shown > 0) frags[shown - 1].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    persist();
  }
  function next() { if (!cur) return; if (shown < frags.length) { shown++; applyFrags(); } else if (si < flat.length - 1) show(si + 1, 0); else toast('نهاية الدرس'); }
  function prev() { if (!cur) return; if (shown > 0) { shown--; applyFrags(); } else if (si > 0) { show(si - 1, 999); } }
  function revealAll() { shown = frags.length; applyFrags(false); }
  function setZoom(z) { prefs.zoom = Math.max(0.6, Math.min(2.2, +z.toFixed(2))); stage.style.setProperty('--zoom', prefs.zoom); persist(); }
  function fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else (app.requestFullscreen || app.webkitRequestFullscreen || (() => {})).call(app); }

  const persistRemote = debounce(() => {
    if (!teacher || !sb || !state.profile) return;
    sb.from('teacher_state').upsert({ teacher_id: state.profile.id, data: saved, updated_at: new Date().toISOString() }).then(() => {});
  }, 2500);
  function persist() {
    if (!cur) return;
    saved.pos[cur.key] = { slide: si, step: shown }; saved.prefs = prefs; saved.updated = Date.now();
    localStorage.setItem(LS + (teacher ? '' : '-s'), JSON.stringify(saved));
    persistRemote();
  }

  // ---------- القوائم ----------
  function pickLesson() {
    const m = modal('اختيار الدرس', h('div.lesson-pick', lessons.map((l, i) => h('button.lp-item' + (cur && l.key === cur.key ? '.on' : ''), { type: 'button', onclick: () => { m.close(); openLesson(l.key); } },
      h('span.lp-n', String(i + 1)), h('span.lp-ic', l.lesson.icon || '📖'), h('span.lp-t', l.lesson.title),
      saved.pos[l.key] ? h('small', 'آخر موضع: شريحة ' + (saved.pos[l.key].slide + 1)) : null))), { wide: true });
  }
  function toc() {
    const secs = cur.lesson.sections;
    let idx = 0;
    const body = h('div.toc', secs.map(sec => h('div.toc-sec', h('h4', sec.title), h('div.toc-items', sec.slides.map(sl => { const i = idx++; return h('button.toc-item' + (i === si ? '.on' : ''), { type: 'button', onclick: () => { m.close(); show(i, 0); } }, h('span', String(i + 1)), sl.t); })))));
    const m = modal('فهرس الدرس: ' + cur.lesson.title, body, { wide: true });
  }
  function settings() {
    const sel = h('select.input', h('option', { value: 'rtl' }, 'السهم الأيسر ← للتالي (اتجاه القراءة العربية)'), h('option', { value: 'ltr' }, 'السهم الأيمن → للتالي (مثل PowerPoint)'));
    sel.value = prefs.arrows;
    const all = h('input', { type: 'checkbox', checked: !!prefs.studentAll });
    modal('إعدادات العرض', h('div.form', h('label.field', h('span', 'اتجاه الأسهم'), sel), !teacher ? h('label.check', all, ' إظهار كل الأجزاء مباشرة') : null,
      h('p.muted', 'اختصارات: المسافة/Enter للتالي • F ملء الشاشة • T الفهرس • L الدروس • P الكتابة فوق الشريحة • B السبورة • A إظهار الكل • H إخفاء الأدوات • +/- حجم النص • Home بداية الدرس')),
      { actions: [{ label: 'حفظ', cls: 'primary', onClick: () => { prefs.arrows = sel.value; prefs.studentAll = all.checked; persist(); } }] });
  }

  // ---------- الكتابة فوق الشريحة ----------
  function toggleAnnotate() { ann ? closeAnnotate() : openAnnotate(); }
  function openAnnotate() {
    const layer = h('div.ann-layer'); app.append(layer);
    ann = new Board(layer, { transparent: true, onChange: () => saveAnnotation() });
    ann.color = '#c0392b'; ann.size = 4;
    annBar = boardToolbar(ann, { pages: false, compact: true, onClose: () => closeAnnotate() });
    app.append(annBar); annBtn.classList.add('on'); app.classList.add('annotating');
    loadAnnotation();
  }
  function closeAnnotate() { if (!ann) return; saveAnnotation(); ann.destroy(); ann.host.remove(); annBar.remove(); ann = null; annBtn.classList.remove('on'); app.classList.remove('annotating'); }
  function loadAnnotation() { if (!ann) return; const d = annStore[si]; ann.load(d ? { pages: [d] } : { pages: [{ bg: 'plain', items: [] }] }); }
  function saveAnnotation() { if (!ann || !cur) return; annStore[si] = ann.pages[0]; try { localStorage.setItem(LS + '-ann-' + cur.key, JSON.stringify(annStore)); } catch { } }

  // ---------- السبورة ----------
  async function openBoard(existing) {
    closeAnnotate();
    if (boardWrap) { boardWrap.hidden = false; app.classList.add('boarding'); return; }
    boardWrap = h('div.board-full'); app.append(boardWrap); app.classList.add('boarding');
    const host = h('div.board-host'); boardWrap.append(host);
    board = new Board(host, { background: 'plain' });
    board.color = '#1f2a2e';
    const local = existing ? null : JSON.parse(localStorage.getItem(LS + '-board-' + cur.key) || 'null');
    if (existing) { board.load(existing.data); boardId = existing.id; } else if (local) { board.load(local.data); boardId = local.id || null; }
    const autosave = debounce(() => localStorage.setItem(LS + '-board-' + cur.key, JSON.stringify({ id: boardId, data: board.toJSON() })), 800);
    const prevCh = board.onChange; board.onChange = () => { prevCh(); autosave(); };
    const insertEx = h('button.tb-btn', { type: 'button', title: 'إدراج مثال قرآني', onclick: async e => { e.stopPropagation(); const t = await promptDialog('إدراج نص أو مثال قرآني', { label: 'النص' }); if (t) board.addText(t, { px: 44, font: '"Amiri Quran", Amiri, serif' }); } }, '﴿﴾');
    const bar = boardToolbar(board, {
      onClose: () => { boardWrap.hidden = true; app.classList.remove('boarding'); },
      onSave: () => saveBoard(), onDownload: () => downloadBoard(), extra: [insertEx, h('button.tb-btn', { type: 'button', title: 'سبورة جديدة', onclick: e => { e.stopPropagation(); newBoard(); } }, '📄')]
    });
    boardWrap.append(bar);
  }
  function newBoard() { board.load({ pages: [{ bg: 'plain', items: [] }] }); boardId = null; board.onChange(); toast('سبورة جديدة'); }
  async function saveBoard() {
    if (!sb) return toast('الحفظ السحابي غير مُعدّ', 'err');
    const title = await promptDialog('حفظ السبورة', { label: 'عنوان السبورة', value: (cur ? cur.lesson.title + ' — ' : '') + new Date().toLocaleDateString('ar') });
    if (title == null) return;
    try {
      const id = boardId || uid();
      await upload('boards', `${id}/data.json`, new Blob([JSON.stringify(board.toJSON())], { type: 'application/json' }));
      await upload('boards', `${id}/thumb.png`, await board.exportPNG(0), 'image/png');
      const row = { id, title, lesson_key: cur ? cur.key : null, pages: board.pages.length, data_path: `${id}/data.json`, thumb_path: `${id}/thumb.png`, updated_at: new Date().toISOString() };
      const { error } = await sb.from('boards').upsert(row); if (error) throw error;
      boardId = id; localStorage.setItem(LS + '-board-' + cur.key, JSON.stringify({ id, data: board.toJSON() }));
      toast('تم حفظ السبورة في حسابك ✓');
    } catch (e) { errToast(e); }
  }
  async function downloadBoard() {
    const m = modal('تنزيل السبورة', h('p', 'اختر الصيغة:'), { actions: [
      { label: 'صورة PNG (الصفحة الحالية)', cls: 'primary', onClick: async () => saveBlob(await board.exportPNG(), 'سبورة.png') },
      { label: 'ملف PDF (كل الصفحات)', onClick: async () => saveBlob(await board.exportPDF(), 'سبورة.pdf') }] });
  }

  // ---------- المؤقت ----------
  let timerEl = null;
  function timer() {
    if (timerEl) { timerEl.remove(); timerEl = null; return; }
    let left = 0, total = 0, int = null;
    const disp = h('b.tm-d', '0:00');
    const set = s => { left = total = s; render(); };
    const render = () => { disp.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; timerEl.classList.toggle('warn', left <= 10 && left > 0); };
    const start = () => { if (int || !left) return; int = setInterval(() => { left--; render(); if (left <= 0) { clearInterval(int); int = null; beep(); timerEl.classList.add('done'); } }, 1000); };
    const pause = () => { clearInterval(int); int = null; };
    timerEl = h('div.timer', { onclick: e => e.stopPropagation() }, disp,
      h('div.tm-presets', [1, 2, 3, 5, 10].map(m => h('button', { type: 'button', onclick: () => { pause(); timerEl.classList.remove('done'); set(m * 60); } }, m + 'د'))),
      h('div.tm-ctl', h('button', { type: 'button', onclick: start }, '▶'), h('button', { type: 'button', onclick: pause }, '⏸'), h('button', { type: 'button', onclick: () => { pause(); set(total); timerEl.classList.remove('done'); } }, '↺'), h('button', { type: 'button', onclick: () => { pause(); timerEl.remove(); timerEl = null; } }, '✕')));
    app.append(timerEl); set(180);
  }

  // ---------- لوحة المفاتيح ----------
  const onKey = e => {
    if (e.target.closest('input,textarea,select') || document.querySelector('.modal-wrap')) return;
    const k = e.key;
    const nextKeys = prefs.arrows === 'rtl' ? ['ArrowLeft', 'ArrowDown'] : ['ArrowRight', 'ArrowDown'];
    const prevKeys = prefs.arrows === 'rtl' ? ['ArrowRight', 'ArrowUp'] : ['ArrowLeft', 'ArrowUp'];
    if (boardWrap && !boardWrap.hidden) { if (k === 'Escape' || k === 'b' || k === 'B') { boardWrap.hidden = true; app.classList.remove('boarding'); } if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); board.undo(); } return; }
    if (nextKeys.includes(k) || k === ' ' || k === 'Enter' || k === 'PageDown') { e.preventDefault(); next(); }
    else if (prevKeys.includes(k) || k === 'PageUp' || k === 'Backspace') { e.preventDefault(); prev(); }
    else if (k === 'Home') show(0, 0);
    else if (k === 'End') show(flat.length - 1, 0);
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === 't' || k === 'T') toc();
    else if (k === 'l' || k === 'L') pickLesson();
    else if (k === 'a' || k === 'A') revealAll();
    else if (k === 'h' || k === 'H') app.classList.toggle('chrome-off');
    else if ((k === 'p' || k === 'P') && teacher) toggleAnnotate();
    else if ((k === 'b' || k === 'B') && teacher) openBoard();
    else if (k === '+' || k === '=') setZoom(prefs.zoom + 0.1);
    else if (k === '-') setZoom(prefs.zoom - 0.1);
    else if (k === 'Escape' && ann) closeAnnotate();
    else if ((e.ctrlKey || e.metaKey) && k === 'z' && ann) { e.preventDefault(); ann.undo(); }
  };
  document.addEventListener('keydown', onKey);
  // تنظيف عند مغادرة الصفحة
  function exitPresenter() {
    try { if (ann) closeAnnotate(); if (boardWrap) { boardWrap.hidden = true; app.classList.remove('boarding'); } } catch (e) { console.error(e); }
    persist();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
    // نافذة الحصة المستقلة: أغلقها وارجع للمنصة؛ وإلا انتقل داخل الصفحة نفسها
    if (window.opener && !window.opener.closed && window.name === 'tajweed-present') { try { window.opener.focus(); } catch {} window.close(); }
    setTimeout(() => { location.hash = teacher ? '#/t' : '#/s/lessons'; }, 150);
  }
  const cleanup = () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('presenting'); window.removeEventListener('hashchange', cleanup); };
  window.addEventListener('hashchange', cleanup);

  openLesson(lessonKey || saved.lastLesson || (lessons[0] && lessons[0].key));
  return { openBoardWith: d => openBoard(d) };
}

export function saveBlob(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
function beep() {
  try { const ac = new (window.AudioContext || window.webkitAudioContext)(); [0, 0.35, 0.7].forEach(t => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(0.25, ac.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + t + 0.3); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.3); }); } catch { }
}
