import { h, modal, toast, errToast, fdt, TYPE_LABEL, STATUS_LABEL, AUTO_TYPES } from '../core/ui.js';
import { sb, q, rpc, signedUrl } from '../core/sb.js';
import { keyText, answerText } from './qedit.js';
import { audioPlayer } from '../core/recorder.js';
import { waButton, phonesOf, WA_TEXT } from '../core/wa.js';

export async function grading(main, attemptId) {
  const t = await q(sb.from('attempts').select('*, profiles(full_name), assignment:assignments(*)').eq('id', attemptId).single());
  const [items, answers, siblings] = await Promise.all([
    q(sb.from('assignment_items').select('*, assignment_keys(answer)').eq('assignment_id', t.assignment_id).order('position')),
    q(sb.from('attempt_answers').select('*').eq('attempt_id', attemptId)),
    q(sb.from('attempts').select('id,number,status').eq('assignment_id', t.assignment_id).eq('student_id', t.student_id).order('number'))]);
  const A = t.assignment;
  const phone = (await phonesOf([t.student_id]))[t.student_id];
  const sName = t.profiles?.full_name;
  const waFor = (st, total) => st === 'returned' ? WA_TEXT.returned(A.title) : WA_TEXT.graded(A.title, total, A.total_points);
  const byItem = Object.fromEntries(answers.map(a => [a.item_id, a]));
  const edits = {};
  const totalEl = h('b');
  const recalc = () => { let s = 0; for (const it of items) { const e = edits[it.id]; const a = byItem[it.id]; s += +(e?.score ?? a?.score ?? a?.auto_score ?? 0) || 0; } totalEl.textContent = `${Math.round(s * 100) / 100} / ${A.total_points}`; };
  const overall = h('textarea.input', { rows: 3, placeholder: 'ملاحظة عامة للطالب على هذا الواجب' }, t.teacher_feedback || '');
  const cards = await Promise.all(items.map(async (it, i) => {
    const a = byItem[it.id] || {}; const key = it.assignment_keys?.answer;
    const score = h('input.input.num', { type: 'number', min: 0, max: it.points, step: 0.25, value: a.score ?? a.auto_score ?? '', oninput: e => { (edits[it.id] = edits[it.id] || {}).score = e.target.value === '' ? null : +e.target.value; recalc(); } });
    const fb = h('textarea.input', { rows: 2, placeholder: 'ملاحظة على هذه الإجابة (اختياري)', oninput: e => (edits[it.id] = edits[it.id] || {}).feedback = e.target.value }, a.feedback || '');
    let answerView;
    if (it.type === 'audio') {
      const recId = a.answer?.recording_id;
      if (recId) { const r = await q(sb.from('recordings').select('*').eq('id', recId).maybeSingle()); answerView = r ? h('div', audioPlayer(await signedUrl('recordings', r.path)).el, h('a.btn.sm', { href: '#/t/recording/' + r.id }, '🎧 مراجعة متقدمة مع علامات الأخطاء')) : h('p.muted', 'التسجيل غير موجود'); }
      else answerView = h('p.muted', '— لم يُرسل تسجيلًا —');
    } else if (it.type === 'file') {
      answerView = a.answer?.path ? h('a.btn.sm', { href: '#', onclick: async e => { e.preventDefault(); window.open(await signedUrl('attachments', a.answer.path), '_blank'); } }, '📎 فتح الملف: ' + (a.answer.name || '')) : h('p.muted', '— لم يرفق ملفًا —');
    } else answerView = h('p.ans-text', answerText(it, a.answer));
    if (a.answer?.note && it.type !== 'essay') answerView = h('div', answerView, h('p.muted', 'ملاحظة الطالب: ' + a.answer.note));
    const auto = AUTO_TYPES.includes(it.type);
    return h('div.grade-card' + (auto ? (a.is_correct ? '.ok' : '.bad') : ''),
      h('div.item-head', h('b', `${i + 1}. ${it.prompt || ''}`), h('span.pill.soft', TYPE_LABEL[it.type]), auto ? h('span.pill' + (a.is_correct ? '.ok' : '.warn'), a.is_correct ? '✓ صحيح' : (a.auto_score ? 'جزئي' : '✗ خطأ')) : h('span.pill.warn', 'تصحيح يدوي')),
      it.type === 'audio' && it.data?.text ? h('p.quran-line', it.data.text) : null,
      h('div.ans-box', h('small', 'إجابة الطالب:'), answerView),
      key && keyText(it, key) ? h('div.key-box', h('small', auto ? 'الإجابة الصحيحة:' : 'الإجابة النموذجية:'), h('p', keyText(it, key))) : null,
      h('div.grade-row', h('label.field.narrow', h('span', `الدرجة (من ${it.points})`), score), h('label.field', h('span', 'ملاحظة'), fb)));
  }));
  main.replaceChildren(
    h('div.page-head', h('div', h('h1', 'تصحيح: ' + A.title), h('p.muted', `${t.profiles?.full_name} • المحاولة ${t.number} • ${STATUS_LABEL[t.status]} • سُلّم ${fdt(t.submitted_at)}`)),
      h('div.btn-row', siblings.length > 1 ? siblings.map(s => h('a.btn.sm' + (s.id === attemptId ? '.primary' : ''), { href: '#/t/attempt/' + s.id }, 'محاولة ' + s.number)) : null, h('a.btn', { href: '#/t/results/' + t.assignment_id }, '→ نتائج الواجب'))),
    ...cards,
    h('section.panel.sticky-foot', h('div.grade-total', 'المجموع: ', totalEl), h('label.field', h('span', 'ملاحظة عامة'), overall),
      h('div.btn-row',
        h('button.btn', { type: 'button', onclick: () => save(null) }, '💾 حفظ الدرجات'),
        h('button.btn.primary', { type: 'button', onclick: () => save('graded') }, '📤 اعتماد وإرسال النتيجة للطالب'),
        h('button.btn.warn', { type: 'button', onclick: () => save('returned') }, '↩ إعادة الواجب للطالب للتصحيح'),
        ['graded', 'returned'].includes(t.status) ? waButton(phone, sName, waFor(t.status, t.total_score), '💬 أبلغه عبر واتساب') : null)));
  recalc();
  let lastTotal = null;
  async function save(status) {
    try {
      for (const [itemId, e] of Object.entries(edits)) {
        const patch = {}; if ('score' in e) patch.score = e.score; if ('feedback' in e) patch.feedback = e.feedback || null;
        if (byItem[itemId]) await q(sb.from('attempt_answers').update(patch).eq('id', byItem[itemId].id));
        else await q(sb.from('attempt_answers').insert({ attempt_id: attemptId, item_id: itemId, answer: {}, ...patch }));
      }
      if (status) { const total = await rpc('finalize_attempt', { p_attempt: attemptId, p_status: status, p_feedback: overall.value.trim() || null }); lastTotal = total; toast(status === 'graded' ? `تم إرسال النتيجة (${total}) ✓` : 'أُعيد الواجب للطالب ✓'); const showWa = () => modal(status === 'graded' ? 'تم إرسال النتيجة ✓' : 'أُعيد الواجب ✓', h('div', h('p', 'وصل التنبيه للطالب داخل المنصة. هل تريد إبلاغه عبر واتساب أيضًا؟'), h('p', waButton(phone, sName, waFor(status, lastTotal), '💬 أرسل عبر واتساب'))));
        window.addEventListener('hashchange', () => setTimeout(showWa, 400), { once: true }); location.hash = '#/t/results/' + t.assignment_id; }
      else { await q(sb.from('attempts').update({ teacher_feedback: overall.value.trim() || null }).eq('id', attemptId)); toast('تم الحفظ ✓'); }
    } catch (e) { errToast(e); }
  }
}
