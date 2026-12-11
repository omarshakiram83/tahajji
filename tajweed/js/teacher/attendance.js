import { h, toast, errToast, fd, empty } from '../core/ui.js';
import { sb, q } from '../core/sb.js';

const ST = [['present', 'حاضر', 'ok'], ['late', 'متأخر', 'warn'], ['absent', 'غائب', 'bad'], ['excused', 'معذور', 'soft']];
export async function attendance(main) {
  const [students, lessons] = await Promise.all([q(sb.from('profiles').select('id,full_name').eq('role', 'student').eq('active', true).order('full_name')), q(sb.from('lessons').select('key,title').order('sort'))]);
  const date = h('input.input', { type: 'date', value: new Date().toLocaleDateString('en-CA'), onchange: load });
  const lesson = h('select.input', h('option', { value: '' }, 'الدرس (اختياري)'), lessons.map(l => h('option', { value: l.key }, l.title)));
  const list = h('div.list'); const hist = h('div');
  main.replaceChildren(h('div.page-head', h('h1', 'الحضور والغياب')), h('div.filters', h('label.field', h('span', 'تاريخ الحصة'), date), h('label.field', h('span', 'الدرس'), lesson)), list,
    h('div.btn-row', h('button.btn.primary', { type: 'button', onclick: saveAll }, '💾 حفظ الحضور')), h('section.panel', h('h2', 'السجل'), hist));
  const choice = {};
  async function load() {
    const rows = await q(sb.from('attendance').select('*').eq('session_date', date.value));
    rows.forEach(r => { choice[r.student_id] = r.status; if (r.lesson_key) lesson.value = r.lesson_key; });
    if (!students.length) return list.replaceChildren(empty('لا يوجد طلاب'));
    list.replaceChildren(...students.map(s => h('div.row-card', h('span.avatar', s.full_name.slice(0, 1)), h('b.grow', s.full_name),
      h('div.seg', ST.map(([k, l, c]) => h('button.seg-b.' + c + (choice[s.id] === k ? '.on' : ''), { type: 'button', onclick: e => { choice[s.id] = k; e.target.parentNode.querySelectorAll('button').forEach(b => b.classList.remove('on')); e.target.classList.add('on'); } }, l))))));
    const all = await q(sb.from('attendance').select('session_date,status').order('session_date', { ascending: false }).limit(300));
    const byDate = {}; all.forEach(a => { (byDate[a.session_date] = byDate[a.session_date] || { present: 0, absent: 0, late: 0, excused: 0 })[a.status]++; });
    hist.replaceChildren(...(Object.keys(byDate).length ? Object.entries(byDate).map(([d, c]) => h('div.row-link', { onclick: () => { date.value = d; load(); } }, h('b', fd(d)), h('small', `حاضر ${c.present} • متأخر ${c.late} • غائب ${c.absent} • معذور ${c.excused}`))) : [empty('لا يوجد سجل بعد')]));
  }
  async function saveAll() {
    const rows = Object.entries(choice).map(([sid, st]) => ({ student_id: sid, session_date: date.value, status: st, lesson_key: lesson.value || null }));
    if (!rows.length) return toast('حدّد حالة الطلاب', 'warn');
    try { await q(sb.from('attendance').upsert(rows, { onConflict: 'student_id,session_date' })); toast('تم حفظ الحضور ✓'); load(); } catch (e) { errToast(e); }
  }
  await load();
}
