// لوحة متابعة الطالب + تقرير PDF
import { h, modal, toast, errToast, fdt, fd, ago, empty, ring, pct, KIND_LABEL, STATUS_LABEL } from '../core/ui.js';
import { sb, q, rpc, upload, uid } from '../core/sb.js';
import { recorderWidget, extFor } from '../core/recorder.js';
import { RULES } from './recordings.js';
import { waButton, phonesOf, WA_TEXT } from '../core/wa.js';

export async function studentReport(main, sid) {
  const [sum, lessons, progress, attempts, recs, feedback, att] = await Promise.all([
    rpc('student_summary', { p_student: sid }),
    q(sb.from('lessons').select('key,title,hidden').order('sort')),
    q(sb.from('lesson_progress').select('*').eq('student_id', sid)),
    q(sb.from('attempts').select('*, assignment:assignments(title,kind,total_points,due_at)').eq('student_id', sid).order('started_at', { ascending: false })),
    q(sb.from('recordings').select('id,title,created_at,status,rating').eq('student_id', sid).order('created_at', { ascending: false })),
    q(sb.from('feedback').select('*').eq('student_id', sid).order('created_at', { ascending: false })),
    q(sb.from('attendance').select('*').eq('student_id', sid).order('session_date', { ascending: false }))]);
  const P = sum.profile;
  const visLessons = lessons.filter(l => !l.hidden);
  const doneSet = new Set(progress.map(p => p.lesson_key));
  const topics = sum.topics || [];
  const mastered = topics.filter(t => t.percent >= 80), review = topics.filter(t => t.percent < 60);
  // تقييمات التلاوة: متوسط كل حكم
  const ruleAvg = RULES.map(rule => { const v = recs.map(r => r.rating?.[rule]).filter(x => x > 0); return { rule, v: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }; }).filter(x => x.v != null);
  const note = h('textarea.input', { rows: 2, placeholder: 'اكتب ملاحظة للطالب تصله فورًا' });
  const rec = recorderWidget({ label: 'أو سجّل ملاحظة صوتية' });
  const lessonChecks = h('div.lesson-checks', visLessons.map(l => h('label.check' + (doneSet.has(l.key) ? '.on' : ''), h('input', { type: 'checkbox', checked: doneSet.has(l.key), onchange: async e => {
    try { if (e.target.checked) await q(sb.from('lesson_progress').upsert({ student_id: sid, lesson_key: l.key, status: 'taught' })); else await q(sb.from('lesson_progress').delete().eq('student_id', sid).eq('lesson_key', l.key)); e.target.parentNode.classList.toggle('on', e.target.checked); } catch (er) { errToast(er); }
  } }), ' ' + l.title)));
  const lessonPct = pct(sum.lessons_done, sum.lessons_total);
  main.replaceChildren(h('div.report',
    h('div.page-head.no-print', h('h1', 'متابعة الطالب'), h('div.btn-row', h('button.btn.primary', { type: 'button', onclick: () => window.print() }, '🖨 تقرير PDF'), h('a.btn', { href: '#/t/students' }, '→ الطلاب'))),
    h('div.print-only.print-head', h('h1', 'تقرير أداء الطالب'), h('p', 'منصة تجويد 1 — المعلم: عمر محمد سعدي — ' + fd(new Date()))),
    h('div.report-hero', h('span.avatar.lg', P.full_name.slice(0, 1)), h('div.grow', h('h2', P.full_name), h('p.muted', 'آخر نشاط: ' + (sum.last_activity ? ago(sum.last_activity) + ' (' + fdt(sum.last_activity) + ')' : 'لا يوجد'))),
      ring(lessonPct, 'التقدم في المنهج'), ring(sum.avg_percent || 0, 'متوسط الدرجات')),
    h('div.stat-row',
      st('📖', `${sum.lessons_done} / ${sum.lessons_total}`, 'دروس مكتملة'), st('📝', `${sum.submitted} / ${sum.assigned}`, 'واجبات مُسلَّمة'),
      st('⏰', sum.late, 'واجبات متأخرة'), st('🎙', sum.recordings, 'تسجيلات صوتية'),
      st('✅', sum.attendance.present + sum.attendance.late, 'حضور'), st('❌', sum.attendance.absent, 'غياب')),
    h('div.cols',
      h('section.panel', h('h2', '🌟 أحكام أتقنها'), mastered.length ? h('div.chips-flow', mastered.map(t => h('span.tag.ok', `${t.topic} ${t.percent}%`))) : h('p.muted', 'تظهر بعد تصحيح الواجبات (80% فأكثر)')),
      h('section.panel', h('h2', '🔁 أحكام تحتاج مراجعة'), review.length ? h('div.chips-flow', review.map(t => h('span.tag.bad', `${t.topic} ${t.percent}%`))) : h('p.muted', 'لا توجد أحكام أقل من 60%'))),
    topics.length ? h('section.panel', h('h2', '📊 الأداء حسب الموضوع'), h('div.bars-h', topics.map(t => h('div.bh-row', h('span.bh-t', t.topic), h('span.bh-bar', h('i', { style: { width: t.percent + '%' }, class: t.percent >= 80 ? 'ok' : t.percent < 60 ? 'bad' : '' })), h('b', t.percent + '%'))))) : null,
    ruleAvg.length ? h('section.panel', h('h2', '🎙 تقييم التلاوة (متوسط)'), h('div.bars-h', ruleAvg.map(r => h('div.bh-row', h('span.bh-t', r.rule), h('span.bh-bar', h('i', { style: { width: (r.v * 20) + '%' } })), h('b', r.v.toFixed(1) + '/5'))))) : null,
    h('section.panel', h('h2', '📖 الدروس التي درسها'), h('p.muted.no-print', 'حدّد الدروس التي أتمها الطالب؛ تظهر في صفحته ونسبة تقدمه.'), lessonChecks),
    h('section.panel', h('h2', '📝 نتائج الواجبات والاختبارات'), attempts.length ? h('table.tbl.full', h('thead', h('tr', ['الواجب', 'النوع', 'المحاولة', 'الحالة', 'الدرجة', 'التاريخ'].map(x => h('th', x)))),
      h('tbody', attempts.map(a => h('tr', h('td', h('a', { href: '#/t/attempt/' + a.id }, a.assignment?.title)), h('td', KIND_LABEL[a.assignment?.kind]), h('td', String(a.number)), h('td', STATUS_LABEL[a.status]),
        h('td', a.total_score != null ? `${a.total_score} / ${a.assignment?.total_points}` : '—'), h('td', fd(a.submitted_at || a.started_at)))))) : empty('لا توجد محاولات')),
    h('section.panel', h('h2', '🎙 سجل التسجيلات الصوتية'), recs.length ? h('div.list', recs.map(r => h('a.row-link', { href: '#/t/recording/' + r.id }, h('span', '🎙'), h('div', h('b', r.title || 'تسجيل'), h('small', fdt(r.created_at))), h('small', { reviewed: 'تمت المراجعة', new: 'جديد', redo: 'إعادة' }[r.status])))) : empty('لا توجد تسجيلات')),
    h('section.panel', h('h2', '📅 سجل الحضور والغياب'), att.length ? h('div.chips-flow', att.map(a => h('span.tag.' + ({ present: 'ok', late: 'warn', absent: 'bad', excused: 'soft' }[a.status]), fd(a.session_date) + ' — ' + ({ present: 'حاضر', late: 'متأخر', absent: 'غائب', excused: 'معذور' }[a.status])))) : empty('لم يُسجل حضور بعد')),
    h('section.panel', h('h2', '💬 ملاحظات المعلم'),
      h('div.no-print', note, rec.el, h('button.btn.primary', { type: 'button', onclick: sendNote }, '➤ إرسال للطالب')),
      feedback.length ? h('div.list', feedback.map(f => h('div.reply', h('small', fdt(f.created_at) + (f.read_at ? ' • قُرئت' : ' • لم تُقرأ بعد')), f.body ? h('p', f.body) : null, f.kind === 'audio' ? h('small', '🎧 رد صوتي') : null))) : empty('لا توجد ملاحظات'))));
  async function sendNote() {
    try {
      if (!note.value.trim() && !rec.blob) return toast('اكتب ملاحظة أو سجّل', 'warn');
      let audio_path = null;
      if (rec.blob) { audio_path = `${sid}/replies/${uid()}.${extFor(rec.mime)}`; await upload('recordings', audio_path, rec.blob, rec.mime); }
      await q(sb.from('feedback').insert({ student_id: sid, kind: audio_path ? 'audio' : 'text', body: note.value.trim() || null, audio_path }));
      toast('تم الإرسال ✓'); await studentReport(main, sid);
      const ph = (await phonesOf([sid]))[sid];
      const nm = (await q(sb.from('profiles').select('full_name').eq('id', sid).single())).full_name;
      modal('تم إرسال الملاحظة ✓', h('div', h('p', 'هل تريد إبلاغ الطالب عبر واتساب أيضًا؟'), h('p', waButton(ph, nm, WA_TEXT.note()))));
    } catch (e) { errToast(e); }
  }
}
const st = (ic, n, l) => h('div.stat-card', h('span.stat-ic', ic), h('b', String(n)), h('small', l));
