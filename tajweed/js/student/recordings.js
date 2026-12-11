import { h, toast, errToast, fdt, ago, empty, fmtTime } from '../core/ui.js';
import { sb, q, rpc, state, upload, signedUrl, uid } from '../core/sb.js';
import { recorderWidget, audioPlayer, extFor } from '../core/recorder.js';
import { loadLessons } from '../present/curricula.js';

const RST = { new: ['بانتظار الاستماع', 'soft'], reviewed: ['تمت المراجعة', 'ok'], redo: ['مطلوب إعادة القراءة', 'warn'] };

export async function myRecordings(main) {
  const lessons = await loadLessons('tajweed1');
  const title = h('input.input', { placeholder: 'ماذا تقرأ؟ مثال: سورة الملك ١–٥' });
  const lesson = h('select.input', h('option', { value: '' }, 'الدرس (اختياري)'), lessons.map(L => h('option', { value: L.key }, L.title)));
  const rec = recorderWidget({ label: 'ابدأ التسجيل' });
  const send = h('button.btn.primary', { type: 'button', onclick: async () => {
    if (!rec.blob) return toast('سجّل تلاوتك أولًا', 'warn');
    send.disabled = true; send.textContent = '… جارٍ الإرسال';
    try {
      const path = `${state.profile.id}/${uid()}.${extFor(rec.mime)}`;
      await upload('recordings', path, rec.blob, rec.mime);
      await q(sb.from('recordings').insert({ student_id: state.profile.id, path, mime: rec.mime, duration_sec: Math.round(rec.seconds), title: title.value.trim() || 'تلاوة', lesson_key: lesson.value || null }));
      rec.reset(); title.value = ''; toast('تم إرسال التسجيل للمعلم ✓'); load();
    } catch (e) { errToast(e); } finally { send.disabled = false; send.textContent = '📤 أرسل للمعلم'; }
  } }, '📤 أرسل للمعلم');
  const list = h('div.list');
  main.replaceChildren(h('h1', 'تسجيلاتي'),
    h('section.panel.rec-panel', h('h2', '🎙 تسجيل تلاوة جديدة'), h('div.grid2', h('label.field', h('span', 'العنوان'), title), h('label.field', h('span', 'الدرس'), lesson)), rec.el,
      h('p.muted.small', 'يمكنك الإيقاف المؤقت والاستماع قبل الإرسال وإعادة التسجيل أو الحذف.'), h('div.btn-row', send)),
    h('section.panel', h('h2', 'سجل التسجيلات'), list));
  async function load() {
    const rows = await q(sb.from('recordings').select('*, recording_marks(*), feedback(*)').order('created_at', { ascending: false }));
    list.replaceChildren(...(rows.length ? rows.map(r => {
      const [l, tone] = RST[r.status];
      const det = h('div.rec-detail');
      return h('details.rec-row', { ontoggle: e => { if (e.target.open && !det.childNodes.length) fill(r, det); } },
        h('summary', h('span', '🎙'), h('div.grow', h('b', r.title || 'تلاوة'), h('small', fdt(r.created_at) + (r.duration_sec ? ' • ' + fmtTime(r.duration_sec) : ''))), h('span.tag.' + tone, l)), det);
    }) : [empty('لم ترسل أي تسجيل بعد')]));
  }
  async function fill(r, det) {
    const url = await signedUrl('recordings', r.path);
    const marks = (r.recording_marks || []).sort((a, b) => a.at_sec - b.at_sec);
    const p = audioPlayer(url, { marks });
    det.append(p.el);
    if (marks.length) det.append(h('div.marks', h('b', 'مواضع نبّه عليها المعلم:'), marks.map(m => h('button.mark-chip', { type: 'button', onclick: () => p.seek(m.at_sec) }, `⏱ ${fmtTime(m.at_sec)} — ${m.note}`))));
    const rating = Object.entries(r.rating || {}).filter(([, v]) => v);
    if (rating.length) det.append(h('div.rating-view', rating.map(([k, v]) => h('span.rate', k + ' ', '★'.repeat(v) + '☆'.repeat(5 - v)))));
    if (r.teacher_comment) det.append(h('div.teacher-note', h('b', '💬 ملاحظة المعلم: '), r.teacher_comment));
    for (const f of (r.feedback || [])) det.append(await feedbackView(f));
    if (r.status === 'redo') det.append(h('div.warn-box', 'طلب المعلم إعادة القراءة. سجّل التلاوة مرة أخرى من الأعلى بعد مراجعة الملاحظات.'));
  }
  load();
}

async function feedbackView(f) {
  if (!f.read_at) rpc('mark_feedback_read', { p_id: f.id }).catch(() => {});
  if (f.kind === 'audio' && f.audio_path) {
    const url = await signedUrl('recordings', f.audio_path).catch(() => null);
    return h('div.feedback-card', h('small', '🔊 رد صوتي من المعلم • ' + ago(f.created_at)), url ? audioPlayer(url).el : h('p.muted', 'تعذّر التحميل'), f.body ? h('p', f.body) : null);
  }
  return h('div.feedback-card', h('small', '💬 ' + ago(f.created_at)), h('p', f.body || ''));
}

export async function feedback(main) {
  const rows = await q(sb.from('feedback').select('*, recordings(title), attempts(assignment_id, assignments(title))').order('created_at', { ascending: false }));
  const list = h('div.list');
  main.replaceChildren(h('h1', 'ملاحظات المعلم'), list);
  if (!rows.length) return list.append(empty('لا توجد ملاحظات بعد'));
  for (const f of rows) {
    const v = await feedbackView(f);
    const ctx = f.recordings?.title ? 'على تسجيل: ' + f.recordings.title : f.attempts?.assignments?.title ? 'على: ' + f.attempts.assignments.title : 'ملاحظة عامة';
    list.append(h('div.fb-wrap' + (f.read_at ? '' : '.unread'), h('b', ctx), v));
  }
}
