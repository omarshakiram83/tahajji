import { h, toast, errToast, fd, fdt, ago, empty, ring, pct, KIND_LABEL, STATUS_LABEL, shuffle } from '../core/ui.js';
import { sb, q, rpc, state } from '../core/sb.js';
import { loadLessons } from '../present/curricula.js';

export function assignmentState(a) {
  const late = a.due_at && new Date(a.due_at) < new Date();
  if (!a.last_status || a.last_status === 'draft') return late ? ['late', 'متأخر', 'bad'] : ['todo', a.last_status === 'draft' ? 'بدأته ولم تسلّمه' : 'مطلوب', 'warn'];
  if (a.last_status === 'returned') return ['todo', 'أُعيد إليك للتصحيح', 'warn'];
  if (a.last_status === 'submitted') return ['wait', 'بانتظار التصحيح', 'soft'];
  return ['done', 'مُصحَّح', 'ok'];
}

export async function home(main) {
  rpc('ensure_due_reminders').catch(() => {});
  const [sum, list, fb] = await Promise.all([rpc('student_summary'), rpc('my_assignments'), q(sb.from('feedback').select('*').is('read_at', null).order('created_at', { ascending: false }).limit(5))]);
  const todo = list.filter(a => assignmentState(a)[0] === 'todo' || assignmentState(a)[0] === 'late');
  const lp = pct(sum.lessons_done, sum.lessons_total);
  const hour = new Date().getHours();
  main.replaceChildren(
    h('section.hero', h('div', h('h1', `${hour < 12 ? 'صباح الخير' : 'مساء الخير'} يا ${state.profile.full_name} 🌿`), h('p', 'وفقك الله في تعلّم كتابه وإتقان تلاوته. ﴿وَرَتِّلِ ٱلۡقُرۡءَانَ تَرۡتِيلًا﴾')),
      h('div.hero-rings', ring(lp, 'تقدّم المنهج'), ring(Math.round(sum.avg_percent || 0), 'متوسط الدرجات'))),
    h('div.stats', stat('📖', `${sum.lessons_done} / ${sum.lessons_total}`, 'دروس درستها'), stat('📝', `${sum.submitted} / ${sum.assigned}`, 'واجبات مسلّمة'),
      stat('⏳', todo.length, 'واجبات متبقية'), stat('🎙', sum.recordings, 'تسجيلات'), sum.late ? stat('⚠️', sum.late, 'متأخرة') : null),
    h('section.panel', h('h2', 'المطلوب منك الآن'), todo.length ? h('div.list', todo.map(a => assignmentRow(a))) : empty('لا توجد واجبات مطلوبة الآن. أحسنت! ✓')),
    fb.length ? h('section.panel', h('h2', 'ملاحظات جديدة من المعلم'), h('div.list', fb.map(f => h('a.row-link', { href: '#/s/feedback' }, h('span', f.kind === 'audio' ? '🔊' : '💬'), h('div.grow', h('b', f.kind === 'audio' ? 'رسالة صوتية' : (f.body || '').slice(0, 90)), h('small', ago(f.created_at))))))) : null,
    h('div.quick', h('a.quick-card', { href: '#/s/lessons' }, '📖', h('b', 'الدروس')), h('a.quick-card', { href: '#/s/recordings' }, '🎙', h('b', 'سجّل تلاوة')),
      h('a.quick-card', { href: '#/s/cards' }, '🗂', h('b', 'بطاقات الحفظ')), h('a.quick-card', { href: '#/s/grades' }, '📊', h('b', 'درجاتي'))));
}
const stat = (ic, v, l) => h('div.stat', h('span.stat-ic', ic), h('b', String(v)), h('small', l));

export function assignmentRow(a) {
  const [, label, tone] = assignmentState(a);
  const due = a.due_at ? (new Date(a.due_at) < new Date() ? 'انتهى: ' : 'التسليم: ') + fdt(a.due_at) : 'بدون موعد';
  return h('a.row-link', { href: '#/s/assignment/' + a.id }, h('span.kind-ic', a.kind === 'quiz' ? '🧪' : a.kind === 'recitation' ? '🎙' : '📝'),
    h('div.grow', h('b', a.title), h('small', `${KIND_LABEL[a.kind] || ''} • ${due}`)),
    a.last_status === 'graded' ? h('span.score', `${+a.last_score} / ${+a.total_points}`) : null, h('span.tag.' + tone, label));
}

export async function lessonsList(main) {
  // العناوين وحالة الفتح من الخادم؛ المحتوى لا يُرسل إلا للدروس المفتوحة
  const [lessons, prog] = await Promise.all([rpc('student_lessons'), q(sb.from('lesson_progress').select('lesson_key,status'))]);
  const done = new Set(prog.map(p => p.lesson_key));
  const openCount = lessons.filter(L => L.is_open).length;
  main.replaceChildren(h('div.page-head', h('h1', 'الدروس')),
    h('p.muted', openCount ? 'افتح أي درس مفتوح لمراجعته شريحةً شريحة. الدروس المقفلة 🔒 يفتحها المعلم عند شرحها في الحصة.' : 'لم يُفتح أي درس بعد. تُفتح الدروس عندما يشرحها المعلم في الحصة، وسيصلك إشعار.'),
    h('div.cards-grid', lessons.map((L, i) => h('div.card.lesson-card' + (done.has(L.key) ? '.done' : '') + (L.is_open ? '' : '.locked'),
      h('div.lesson-num', L.is_open ? String(i + 1) : '🔒'), h('b', L.title),
      h('small', !L.is_open ? 'مغلق — يفتحه المعلم' : done.has(L.key) ? '✓ تمت دراسته' : 'مفتوح'),
      L.is_open ? h('div.row-actions', h('a.btn.primary.sm', { href: '#/s/lesson/' + L.key }, '▶ افتح الدرس'),
        done.has(L.key) ? null : h('button.btn.sm', { type: 'button', onclick: async e => { try { await q(sb.from('lesson_progress').insert({ student_id: state.profile.id, lesson_key: L.key, status: 'completed' })); toast('بارك الله فيك ✓'); lessonsList(main); } catch (er) { errToast(er); } } }, '✓ أنهيت دراسته')) : null))));
}

export async function grades(main) {
  const [sum, list] = await Promise.all([rpc('student_summary'), rpc('my_assignments')]);
  const graded = list.filter(a => a.last_status === 'graded');
  main.replaceChildren(h('h1', 'درجاتي'),
    h('div.stats', h('div.stat-ring', ring(Math.round(sum.avg_percent || 0), 'المتوسط العام')), stat('✓', graded.length, 'مُصحَّحة'), stat('⏳', list.filter(a => a.last_status === 'submitted').length, 'بانتظار التصحيح')),
    h('section.panel', h('h2', 'النتائج'), graded.length ? h('table.table', h('thead', h('tr', h('th', 'العنوان'), h('th', 'النوع'), h('th', 'الدرجة'), h('th', 'النسبة'))),
      h('tbody', graded.map(a => h('tr', { onclick: () => location.hash = '#/s/assignment/' + a.id, style: { cursor: 'pointer' } }, h('td', a.title), h('td', KIND_LABEL[a.kind]), h('td', `${+a.last_score} / ${+a.total_points}`), h('td', pct(a.last_score, a.total_points) + '%'))))) : empty('لا توجد نتائج بعد')),
    sum.topics.length ? h('section.panel', h('h2', 'مستواك في الموضوعات'), h('div.bars', sum.topics.map(t => h('div.bar-row', h('span', t.topic), h('div.bar', h('i', { style: { width: (t.percent || 0) + '%' }, class: t.percent >= 80 ? 'ok' : t.percent < 60 ? 'bad' : 'mid' })), h('b', (t.percent || 0) + '%'))))) : null);
}

export async function cards(main) {
  const [rows, lessons] = await Promise.all([q(sb.from('flashcards').select('*')), loadLessons('tajweed1')]);
  const sel = h('select.input', h('option', { value: '' }, 'كل الدروس'), lessons.map(L => h('option', { value: L.key }, L.title)));
  const stage = h('div.fc-stage');
  let deck = [], i = 0, known = new Set();
  const build = () => { deck = shuffle(rows.filter(r => !sel.value || r.lesson_key === sel.value)); i = 0; known = new Set(); draw(); };
  sel.onchange = build;
  function draw() {
    if (!deck.length) return stage.replaceChildren(empty('لا توجد بطاقات'));
    if (i >= deck.length) return stage.replaceChildren(h('div.fc-done', h('h2', 'انتهت البطاقات 🎉'), h('p', `عرفت ${known.size} من ${deck.length}`), h('button.btn.primary', { type: 'button', onclick: () => { deck = deck.filter(c => !known.has(c.id)); i = 0; known = new Set(); draw(); } }, 'راجع ما لم تعرفه'), h('button.btn', { type: 'button', onclick: build }, 'ابدأ من جديد')));
    const c = deck[i];
    const card = h('button.flashcard', { type: 'button', onclick: () => card.classList.toggle('flip') }, h('div.fc-front', h('small', 'اضغط لرؤية الجواب'), h('b', c.front)), h('div.fc-back', h('p', c.back)));
    stage.replaceChildren(h('div.fc-count', `${i + 1} / ${deck.length}`), card, h('div.btn-row.center', h('button.btn.bad', { type: 'button', onclick: () => { i++; draw(); } }, '✗ لم أعرفه'), h('button.btn.ok', { type: 'button', onclick: () => { known.add(c.id); i++; draw(); } }, '✓ عرفته')));
  }
  main.replaceChildren(h('div.page-head', h('h1', 'بطاقات الحفظ'), sel), h('p.muted', 'بطاقات التعاريف والمصطلحات من المنهج. اقرأ المصطلح وتذكّر تعريفه ثم اقلب البطاقة.'), stage);
  build();
}
