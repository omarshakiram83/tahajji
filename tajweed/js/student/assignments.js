import { h, toast, errToast, fdt, empty, confirmDialog, KIND_LABEL, STATUS_LABEL, TYPE_LABEL, debounce, pct } from '../core/ui.js';
import { sb, q, rpc, state, upload, signedUrl, uid } from '../core/sb.js';
import { recorderWidget, audioPlayer, extFor } from '../core/recorder.js';
import { md } from '../present/render.js';
import { assignmentRow, assignmentState } from './home.js';

export async function myAssignments(main) {
  rpc('ensure_due_reminders').catch(() => {});
  const list = await rpc('my_assignments');
  const groups = { todo: [], late: [], wait: [], done: [] };
  list.forEach(a => groups[assignmentState(a)[0]].push(a));
  const tabs = [['todo', 'المطلوبة'], ['late', 'المتأخرة'], ['wait', 'بانتظار التصحيح'], ['done', 'المُصحَّحة']];
  let cur = groups.todo.length || !groups.late.length ? 'todo' : 'late';
  const body = h('div.list'), bar = h('div.tabs');
  const draw = () => {
    bar.replaceChildren(...tabs.map(([k, l]) => h('button.tab' + (k === cur ? '.on' : ''), { type: 'button', onclick: () => { cur = k; draw(); } }, `${l} (${groups[k].length})`)));
    body.replaceChildren(...(groups[cur].length ? groups[cur].map(assignmentRow) : [empty('لا يوجد شيء هنا')]));
  };
  main.replaceChildren(h('h1', 'واجباتي واختباراتي'), bar, body); draw();
}

export async function takeAssignment(main, aid) {
  let attemptId = null, data;
  const load = async (attempt) => { data = await rpc('student_assignment', { p_assignment: aid, p_attempt: attempt || null }); };
  await load();
  render();

  function render() {
    const a = data.assignment, t = data.attempt;
    const status = t ? t.status : null;
    const editable = status === 'draft';
    const reviewing = status === 'graded' || status === 'returned';
    const canStart = !t || status === 'returned' || (status !== 'draft' && a.allow_retry && data.attempts.length < Math.max(a.max_attempts, 1));
    const overdue = a.due_at && new Date(a.due_at) < new Date();
    const head = h('div.assign-head',
      h('div', h('small', KIND_LABEL[a.kind]), h('h1', a.title), a.description ? h('p', a.description) : null,
        h('div.meta', a.due_at ? h('span.tag.' + (overdue ? 'bad' : 'soft'), (overdue ? 'انتهى الموعد: ' : 'آخر موعد: ') + fdt(a.due_at)) : null,
          h('span.tag.soft', `الدرجة الكلية: ${+a.total_points}`), t ? h('span.tag', `المحاولة ${t.number} • ${STATUS_LABEL[status]}`) : null)),
      reviewing && t.total_score != null ? h('div.score-big', h('b', `${+t.total_score}`), h('small', `من ${+a.total_points}`), h('span', pct(t.total_score, a.total_points) + '%')) : null);
    const parts = [head];
    if (data.attempts.length > 1) parts.push(h('div.attempts-bar', 'المحاولات: ', data.attempts.map(x => h('button.chip' + (t && x.id === t.id ? '.on' : ''), { type: 'button', onclick: async () => { await load(x.id); render(); } }, `#${x.number} ${STATUS_LABEL[x.status]}${x.total_score != null ? ' (' + +x.total_score + ')' : ''}`))));
    if (reviewing && t.teacher_feedback) parts.push(h('div.teacher-note', h('b', '💬 ملاحظة المعلم: '), t.teacher_feedback));
    if (status === 'returned') parts.push(h('div.warn-box', 'أعاد المعلم هذا الواجب إليك لتصحيح الأخطاء. اقرأ الملاحظات ثم اضغط «ابدأ التصحيح» وعدّل إجاباتك وأعد التسليم.'));
    if (status === 'submitted') parts.push(h('div.info-box', '✓ تم التسليم في ' + fdt(t.submitted_at) + '. ستصلك النتيجة بعد التصحيح.'));
    if (!t) {
      parts.push(h('div.center-box', h('p', `عدد الأسئلة: ${data.items.length}`), h('button.btn.primary.lg', { type: 'button', onclick: start }, '▶ ابدأ')));
      main.replaceChildren(...parts); return;
    }
    if (canStart && reviewing) parts.push(h('div.btn-row', h('button.btn.primary', { type: 'button', onclick: start }, status === 'returned' ? '✎ ابدأ التصحيح' : '↻ محاولة جديدة')));
    attemptId = t.id;
    const items = data.items.map((it, i) => itemView(it, i, editable, reviewing));
    parts.push(h('div.items', items));
    if (editable) parts.push(h('div.submit-bar', h('span.save-state', 'تُحفظ إجاباتك تلقائيًا'), h('button.btn.primary.lg', { type: 'button', onclick: submit }, '📤 تسليم')));
    main.replaceChildren(...parts);
  }

  async function start() {
    try { const id = await rpc('start_attempt', { p_assignment: aid }); await load(id); render(); } catch (e) { errToast(e); }
  }
  async function submit() {
    const missing = data.items.filter(it => !answered(it)).length;
    if (!await confirmDialog(missing ? `لم تُجب عن ${missing} سؤال. هل تريد التسليم؟` : 'هل تريد تسليم الإجابات؟ لن تستطيع تعديلها بعد التسليم.', { okLabel: 'تسليم' })) return;
    try {
      await flushAll();
      const st = await rpc('submit_attempt', { p_attempt: attemptId });
      toast(st === 'graded' ? 'تم التسليم والتصحيح التلقائي ✓' : 'تم التسليم ✓ وأُرسل للمعلم');
      await load(attemptId); render();
    } catch (e) { errToast(e); }
  }

  const pending = new Map();
  async function flushAll() { await Promise.all([...pending.values()].map(f => f())); pending.clear(); }
  function saver(it) {
    const doSave = async () => { pending.delete(it.id); try { await rpc('save_answer', { p_attempt: attemptId, p_item: it.id, p_answer: it.answer || {} }); setSaved('✓ حُفظ'); } catch (e) { errToast(e); } };
    const deb = debounce(doSave, 700);
    return () => { pending.set(it.id, doSave); setSaved('… يحفظ'); deb(); };
  }
  function setSaved(t) { const el = main.querySelector('.save-state'); if (el) el.textContent = t; }

  function answered(it) {
    const a = it.answer || {};
    switch (it.type) {
      case 'mcq': return a.choice != null; case 'tf': return a.value != null;
      case 'fill': return (a.blanks || []).some(Boolean); case 'match': return (a.pairs || []).some(x => x != null);
      case 'order': return (a.order || []).length > 0; case 'extract': return (a.words || []).length > 0;
      case 'audio': return !!a.recording_id; case 'file': return !!a.path; default: return !!(a.text || '').trim();
    }
  }

  function itemView(it, i, editable, reviewing) {
    it.answer = it.answer || {};
    const save = editable ? saver(it) : () => {};
    const d = it.data || {}, a = it.answer;
    let body;
    const dis = !editable;
    switch (it.type) {
      case 'mcq': body = h('div.opts', (d.options || []).map((o, k) => h('label.opt' + (a.choice === k ? '.on' : '') + (reviewing && it.key ? (it.key.correct === k ? '.right' : a.choice === k ? '.wrong' : '') : ''),
        h('input', { type: 'radio', name: 'q' + it.id, checked: a.choice === k, disabled: dis, onchange: e => { a.choice = k; e.target.closest('.opts').querySelectorAll('.opt').forEach((x, j) => x.classList.toggle('on', j === k)); save(); } }), h('span', { html: md(o) })))); break;
      case 'tf': body = h('div.opts.row', [[true, '✓ صحيح'], [false, '✗ خطأ']].map(([v, l]) => h('label.opt' + (a.value === v ? '.on' : '') + (reviewing && it.key ? (it.key.value === v ? '.right' : a.value === v ? '.wrong' : '') : ''),
        h('input', { type: 'radio', name: 'q' + it.id, checked: a.value === v, disabled: dis, onchange: e => { a.value = v; e.target.closest('.opts').querySelectorAll('.opt').forEach(x => x.classList.toggle('on', x.contains(e.target))); save(); } }), h('span', l)))); break;
      case 'fill': {
        a.blanks = a.blanks || [];
        const segs = String(it.prompt || '').split('___'); let k = 0;
        body = h('p.fill-line', segs.flatMap((s, j) => j < segs.length - 1 ? [h('span', { html: md(s) }), ((n) => h('input.blank', { value: a.blanks[n] || '', disabled: dis, size: 10, oninput: e => { a.blanks[n] = e.target.value; save(); } }))(k++)] : [h('span', { html: md(s) })]));
        if (reviewing && it.key) body = h('div', body, h('small.key', 'الإجابة: ' + (it.key.blanks || []).map(b => [].concat(b)[0]).join(' ، ')));
        break; }
      case 'match': {
        a.pairs = a.pairs || [];
        body = h('div.match', (d.left || []).map((l, li) => h('div.match-row' + (reviewing && it.key ? (it.key.pairs[li] === a.pairs[li] ? '.right' : '.wrong') : ''), h('span.match-l', { html: md(l) }), h('span.arrow', '⟵'),
          h('select.input', { disabled: dis, onchange: e => { a.pairs[li] = e.target.value === '' ? null : +e.target.value; save(); } }, h('option', { value: '' }, '— اختر —'),
            (d.right || []).map((r, ri) => h('option', { value: ri, selected: a.pairs[li] === ri }, r))),
          reviewing && it.key && it.key.pairs[li] !== a.pairs[li] ? h('small.key', '✓ ' + d.right[it.key.pairs[li]]) : null)));
        break; }
      case 'order': {
        if (!(a.order || []).length) a.order = (d.items || []).map((_, k) => k);
        const ol = h('ol.order-list');
        const drawO = () => ol.replaceChildren(...a.order.map((idx, pos) => h('li' + (reviewing && it.key ? (it.key.order[pos] === idx ? '.right' : '.wrong') : ''), h('span.grow', { html: md(d.items[idx]) }),
          dis ? null : h('span.ord-btns', h('button.icon-btn', { type: 'button', disabled: pos === 0, onclick: () => { [a.order[pos - 1], a.order[pos]] = [a.order[pos], a.order[pos - 1]]; drawO(); save(); } }, '▲'),
            h('button.icon-btn', { type: 'button', disabled: pos === a.order.length - 1, onclick: () => { [a.order[pos + 1], a.order[pos]] = [a.order[pos], a.order[pos + 1]]; drawO(); save(); } }, '▼')))));
        drawO(); body = h('div', ol, reviewing && it.key ? h('small.key', 'الترتيب الصحيح: ' + it.key.order.map(x => d.items[x]).join(' ← ')) : null);
        break; }
      case 'extract': {
        a.words = a.words || [];
        const keyset = new Set((it.key && it.key.words) || []);
        body = h('div', d.rule ? h('p.muted', 'استخرج: ', h('b', d.rule), ' — اضغط على الكلمات') : null,
          h('div.extract-text.quran', (d.words || []).map((w, k) => { const s = String(k), on = a.words.includes(s);
            return h('button.word' + (on ? '.on' : '') + (reviewing && it.key ? (keyset.has(s) ? (on ? '.right' : '.missed') : on ? '.wrong' : '') : ''), { type: 'button', disabled: dis,
              onclick: e => { const j = a.words.indexOf(s); if (j >= 0) a.words.splice(j, 1); else a.words.push(s); e.target.classList.toggle('on'); save(); } }, w); })));
        break; }
      case 'define': case 'essay':
        body = h('div', h('textarea.input', { rows: it.type === 'essay' ? 6 : 3, disabled: dis, placeholder: 'اكتب إجابتك هنا', oninput: e => { a.text = e.target.value; save(); } }, a.text || ''),
          reviewing && it.key && it.key.model ? h('div.model-ans', h('b', 'الإجابة النموذجية: '), it.key.model) : null); break;
      case 'audio': body = audioItem(it, editable, save); break;
      case 'file': body = fileItem(it, editable, save); break;
      default: body = h('p', '—');
    }
    return h('section.item-card', h('div.item-head', h('span.item-n', String(i + 1)), h('span.tag.soft', TYPE_LABEL[it.type]), h('span.pts', reviewing && it.score != null ? `${+it.score} / ${+it.points}` : `${+it.points} درجة`)),
      it.type === 'fill' ? null : h('div.item-prompt', { html: md(it.prompt || '') }), body,
      reviewing && it.feedback ? h('div.teacher-note', h('b', '💬 '), it.feedback) : null);
  }

  function audioItem(it, editable, save) {
    const a = it.answer, d = it.data || {};
    const box = h('div.audio-item', d.text ? h('div.quran.recite-text', { html: md(d.text) }) : null);
    const cur = h('div');
    const showExisting = async () => {
      if (!a.recording_id) return cur.replaceChildren(h('p.muted', editable ? '' : 'لم تُرسل تسجيلًا'));
      try { const r = await q(sb.from('recordings').select('*').eq('id', a.recording_id).single()); const url = await signedUrl('recordings', r.path); cur.replaceChildren(h('p.ok-text', '✓ تسجيلك المرفق:'), audioPlayer(url).el); }
      catch { cur.replaceChildren(h('p.muted', 'تعذّر تحميل التسجيل')); }
    };
    showExisting(); box.append(cur);
    if (editable) {
      const rec = recorderWidget({ label: a.recording_id ? 'أعد التسجيل' : 'سجّل الآن' });
      const send = h('button.btn.primary', { type: 'button', onclick: async () => {
        if (!rec.blob) return toast('سجّل أولًا', 'warn');
        send.disabled = true; send.textContent = '… جارٍ الرفع';
        try {
          const path = `${state.profile.id}/${uid()}.${extFor(rec.mime)}`;
          await upload('recordings', path, rec.blob, rec.mime);
          const r = await q(sb.from('recordings').insert({ student_id: state.profile.id, assignment_id: data.assignment.id, item_id: it.id, lesson_key: data.assignment.lesson_key, title: data.assignment.title, path, mime: rec.mime, duration_sec: Math.round(rec.seconds) }).select().single());
          a.recording_id = r.id; save(); rec.reset(); toast('تم إرفاق التسجيل ✓'); showExisting();
        } catch (e) { errToast(e); } finally { send.disabled = false; send.textContent = '📎 أرفق التسجيل بالإجابة'; }
      } }, '📎 أرفق التسجيل بالإجابة');
      box.append(rec.el, send);
    }
    return box;
  }

  function fileItem(it, editable, save) {
    const a = it.answer; const cur = h('div');
    const show = () => cur.replaceChildren(a.path ? h('a.btn.sm', { href: '#', onclick: async e => { e.preventDefault(); window.open(await signedUrl('attachments', a.path), '_blank'); } }, '📎 ' + (a.name || 'الملف')) : h('p.muted', 'لم يُرفق ملف'));
    show();
    if (!editable) return cur;
    const inp = h('input', { type: 'file', accept: 'image/*,application/pdf,.doc,.docx', capture: undefined, onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 15 * 1024 * 1024) return toast('الحد الأقصى 15 ميغابايت', 'warn');
      try { const path = `${state.profile.id}/${uid()}-${f.name.replace(/[^\w.\-]/g, '_').slice(-60)}`; await upload('attachments', path, f, f.type); a.path = path; a.name = f.name; save(); show(); toast('تم رفع الملف ✓'); } catch (er) { errToast(er); }
    } });
    return h('div', cur, h('label.btn', '📷 اختر صورة أو ملفًا', inp));
  }
}
