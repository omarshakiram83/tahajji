import { h, modal, toast, errToast, fdt, ago, empty, fmtTime, promptDialog } from '../core/ui.js';
import { sb, q, signedUrl, upload, uid, onState } from '../core/sb.js';
import { audioPlayer, recorderWidget, extFor } from '../core/recorder.js';
import { waButton, phonesOf, WA_TEXT } from '../core/wa.js';

const ST = { new: ['جديد', 'warn'], reviewed: ['تمت المراجعة', 'ok'], redo: ['مطلوب إعادة', 'bad'] };
export const RULES = ['مخارج الحروف', 'الغنة', 'أحكام النون الساكنة والتنوين', 'أحكام الميم الساكنة', 'المدود', 'القلقلة', 'التفخيم والترقيق', 'الوقف والابتداء'];

export async function recordings(main) {
  const students = await q(sb.from('profiles').select('id,full_name').eq('role', 'student').order('full_name'));
  const fS = h('select.input', { onchange: load }, h('option', { value: '' }, 'كل الطلاب'), students.map(s => h('option', { value: s.id }, s.full_name)));
  const fT = h('select.input', { onchange: load }, h('option', { value: '' }, 'كل الحالات'), Object.entries(ST).map(([k, v]) => h('option', { value: k }, v[0])));
  const list = h('div.list');
  main.replaceChildren(h('div.page-head', h('h1', 'التسجيلات الصوتية')), h('div.filters', fS, fT), list);
  async function load() {
    let qq = sb.from('recordings').select('*, profiles(full_name), assignment:assignments(title)').order('created_at', { ascending: false }).limit(200);
    if (fS.value) qq = qq.eq('student_id', fS.value); if (fT.value) qq = qq.eq('status', fT.value);
    const rows = await q(qq);
    list.replaceChildren(...(rows.length ? rows.map(r => h('a.row-card', { href: '#/t/recording/' + r.id }, h('span.kind-ic', '🎙'),
      h('div.grow', h('b', r.profiles?.full_name + ' — ' + (r.title || r.assignment?.title || 'تسجيل')), h('small', fdt(r.created_at) + (r.duration_sec ? ' • ' + fmtTime(r.duration_sec) : ''))),
      h('span.pill.' + ST[r.status][1], ST[r.status][0]))) : [empty('لا توجد تسجيلات')]));
  }
  const off = onState(t => { if (t === 'change:recordings') load(); }); window.addEventListener('hashchange', off, { once: true });
  await load();
}

export async function reviewRecording(main, id) {
  const r = await q(sb.from('recordings').select('*, profiles(full_name), assignment:assignments(title)').eq('id', id).single());
  const [marks, history, replies] = await Promise.all([
    q(sb.from('recording_marks').select('*').eq('recording_id', id).order('at_sec')),
    q(sb.from('recordings').select('id,title,created_at,status,rating').eq('student_id', r.student_id).order('created_at', { ascending: false }).limit(30)),
    q(sb.from('feedback').select('*').eq('recording_id', id).order('created_at'))]);
  const url = await signedUrl('recordings', r.path);
  const marksList = h('div.marks');
  const player = audioPlayer(url, { marks, onMark: async at => {
    player.audio.pause(); const note = await promptDialog('علامة خطأ عند ' + fmtTime(at), { label: 'وصف الخطأ', placeholder: 'مثال: لم تُظهر الغنة في «مِنْ نِعْمَةٍ»' });
    if (!note) return;
    try { const m = await q(sb.from('recording_marks').insert({ recording_id: id, at_sec: +at.toFixed(1), note }).select().single()); marks.push(m); marks.sort((a, b) => a.at_sec - b.at_sec); drawMarks(); } catch (e) { errToast(e); }
  } });
  function drawMarks() {
    player.setMarks(marks);
    marksList.replaceChildren(...(marks.length ? marks.map(m => h('div.mark-row', h('button.btn.sm', { type: 'button', onclick: () => player.seek(m.at_sec) }, '▶ ' + fmtTime(m.at_sec)), h('span.grow', m.note),
      h('button.icon-btn', { type: 'button', title: 'حذف', onclick: async () => { await q(sb.from('recording_marks').delete().eq('id', m.id)); marks.splice(marks.indexOf(m), 1); drawMarks(); } }, '✕'))) : [h('p.muted', 'شغّل التسجيل واضغط «📍 علامة خطأ هنا» عند موضع الخطأ.')]));
  }
  const rating = { ...r.rating };
  const ratingBox = h('div.rating-grid', RULES.map(rule => h('label.rate', h('span', rule), h('div.stars', [1, 2, 3, 4, 5].map(n => h('button.star' + (rating[rule] >= n ? '.on' : ''), { type: 'button', title: n + '/5', onclick: e => { rating[rule] = rating[rule] === n ? 0 : n; e.target.parentNode.querySelectorAll('.star').forEach((s, i) => s.classList.toggle('on', i < rating[rule])); } }, '★'))))));
  const comment = h('textarea.input', { rows: 3, placeholder: 'ملاحظاتك الكتابية للطالب' }, r.teacher_comment || '');
  const rec = recorderWidget({ label: 'سجّل ردًا صوتيًا للطالب (اختياري)' });
  const repliesBox = h('div', replies.map(f => replyView(f)));
  main.replaceChildren(
    h('div.page-head', h('div', h('h1', '🎧 ' + (r.title || r.assignment?.title || 'تسجيل')), h('p.muted', `${r.profiles?.full_name} • ${fdt(r.created_at)}`)), h('span.pill.' + ST[r.status][1], ST[r.status][0])),
    h('section.panel', player.el, h('h3', '📍 مواضع الأخطاء'), marksList),
    h('section.panel', h('h2', 'تقييم تطبيق الأحكام'), ratingBox),
    h('section.panel', h('h2', 'الملاحظات والرد'), comment, rec.el, repliesBox,
      h('div.btn-row', h('button.btn.primary', { type: 'button', onclick: () => save('reviewed') }, '✓ إرسال المراجعة للطالب'), h('button.btn.warn', { type: 'button', onclick: () => save('redo') }, '🔁 طلب إعادة القراءة'))),
    h('section.panel', h('h2', 'سجل تسجيلات الطالب (لمتابعة التطور)'), h('div.list', history.map(x => h('a.row-link' + (x.id === id ? '.on' : ''), { href: '#/t/recording/' + x.id }, h('span', '🎙'), h('div', h('b', x.title || 'تسجيل'), h('small', fdt(x.created_at))),
      h('small', avg(x.rating) ? '★ ' + avg(x.rating) : ''), h('span.pill.' + ST[x.status][1], ST[x.status][0]))))));
  drawMarks();
  async function save(status) {
    try {
      if (rec.blob) {
        const path = `${r.student_id}/replies/${uid()}.${extFor(rec.mime)}`;
        await upload('recordings', path, rec.blob, rec.mime);
        const f = await q(sb.from('feedback').insert({ student_id: r.student_id, recording_id: id, kind: 'audio', audio_path: path, body: comment.value.trim() || null }).select().single());
        repliesBox.append(replyView(f)); rec.reset();
      } else if (comment.value.trim() && comment.value.trim() !== (r.teacher_comment || '')) {
        await q(sb.from('feedback').insert({ student_id: r.student_id, recording_id: id, kind: 'text', body: comment.value.trim() }));
      }
      await q(sb.from('recordings').update({ status, teacher_comment: comment.value.trim() || null, rating }).eq('id', id));
      toast(status === 'redo' ? 'تم طلب إعادة القراءة ✓' : 'تم إرسال المراجعة ✓');
      const title = r.title || r.assignment?.title || 'التسجيل';
      const ph = (await phonesOf([r.student_id]))[r.student_id];
      modal(status === 'redo' ? 'تم طلب الإعادة ✓' : 'تمت المراجعة ✓', h('div', h('p', 'هل تريد إبلاغ الطالب عبر واتساب أيضًا؟'),
        h('p', waButton(ph, r.profiles?.full_name, status === 'redo' ? WA_TEXT.recRedo(title) : WA_TEXT.recReviewed(title)))));
    } catch (e) { errToast(e); }
  }
}
function replyView(f) {
  const box = h('div.reply', h('small', '↩ ردك ' + ago(f.created_at)), f.body ? h('p', f.body) : null);
  if (f.audio_path) signedUrl('recordings', f.audio_path).then(u => box.append(h('audio', { controls: true, src: u }))).catch(() => {});
  return box;
}
const avg = r => { const v = Object.values(r || {}).filter(x => x > 0); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : ''; };
