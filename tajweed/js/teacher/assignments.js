import { h, toast, errToast, modal, confirmDialog, empty, fdt, ago, toLocalInput, KIND_LABEL, TYPE_LABEL, STATUS_LABEL } from '../core/ui.js';
import { sb, q, rpc } from '../core/sb.js';
import { waButton, phonesOf, WA_TEXT } from '../core/wa.js';
import { questionEditor, blankQuestion, validateQuestion, toItem, keyText } from './qedit.js';

export async function assignments(main) {
  const rows = await q(sb.from('assignments').select('*, assignment_targets(student_id), attempts(id,status,student_id)').order('created_at', { ascending: false }));
  main.replaceChildren(h('div.page-head', h('h1', 'الواجبات والاختبارات'), h('a.btn.primary', { href: '#/t/assignment/new' }, '＋ إنشاء واجب أو اختبار')),
    rows.length ? h('div.list', rows.map(a => {
      const pend = a.attempts.filter(x => x.status === 'submitted').length;
      const done = new Set(a.attempts.filter(x => x.status !== 'draft').map(x => x.student_id)).size;
      return h('a.row-card', { href: '#/t/results/' + a.id },
        h('span.kind-ic', { title: KIND_LABEL[a.kind] }, { homework: '📝', quiz: '✅', review: '🔁', recitation: '🎙' }[a.kind]),
        h('div.grow', h('b', a.title), h('small', `${KIND_LABEL[a.kind]} • ${a.total_points} درجة • ${a.due_at ? 'التسليم: ' + fdt(a.due_at) : 'بدون موعد'}`)),
        h('span.pill' + (a.published ? '.ok' : ''), a.published ? 'منشور' : 'مسودة'),
        h('span.pill.soft', `سلّم ${done}/${a.assignment_targets.length}`), pend ? h('span.pill.warn', pend + ' بانتظار التصحيح') : null);
    })) : empty('لا توجد واجبات بعد'));
}

export async function builder(main, id) {
  const isNew = id === 'new';
  const [lessons, students, bankQs] = await Promise.all([
    q(sb.from('lessons').select('key,title').order('sort')),
    q(sb.from('profiles').select('id,full_name').eq('role', 'student').eq('active', true).order('full_name')),
    q(sb.from('questions').select('*').order('lesson_key'))]);
  let a = { title: '', description: '', kind: 'homework', lesson_key: null, due_at: null, allow_retry: false, max_attempts: 1, auto_release: false, show_key: true, published: false };
  let items = [], targets = new Set(students.map(s => s.id)), locked = false;
  if (!isNew) {
    a = await q(sb.from('assignments').select('*').eq('id', id).single());
    const its = await q(sb.from('assignment_items').select('*, assignment_keys(answer)').eq('assignment_id', id).order('position'));
    items = its.map(it => { const k = it.assignment_keys?.answer || {}; return k._spec || { type: it.type, prompt: it.prompt, data: it.data, answer: k, points: it.points, topic: it.topic, _raw: true }; });
    targets = new Set((await q(sb.from('assignment_targets').select('student_id').eq('assignment_id', id))).map(t => t.student_id));
    locked = (await q(sb.from('attempts').select('id').eq('assignment_id', id).limit(1))).length > 0;
  } else {
    const seed = JSON.parse(sessionStorage.getItem('tajweed-builder-seed') || 'null'); sessionStorage.removeItem('tajweed-builder-seed');
    if (seed) { items = seed.ids.map(i => bankQs.find(b => b.id === i)).filter(Boolean).map(b => JSON.parse(JSON.stringify(b))); if (seed.title) { a.title = seed.title; a.kind = 'review'; } }
  }
  const f = {
    title: h('input.input', { value: a.title, placeholder: 'مثال: واجب أحكام النون الساكنة' }),
    desc: h('textarea.input', { rows: 2, placeholder: 'تعليمات للطالب (اختياري)' }, a.description || ''),
    kind: h('select.input', Object.entries(KIND_LABEL).map(([k, v]) => h('option', { value: k, selected: a.kind === k }, v))),
    lesson: h('select.input', h('option', { value: '' }, '—'), lessons.map(l => h('option', { value: l.key, selected: a.lesson_key === l.key }, l.title))),
    due: h('input.input', { type: 'datetime-local', value: toLocalInput(a.due_at) }),
    retry: h('input', { type: 'checkbox', checked: a.allow_retry }), max: h('input.input.num', { type: 'number', min: 1, value: a.max_attempts }),
    auto: h('input', { type: 'checkbox', checked: a.auto_release }), key: h('input', { type: 'checkbox', checked: a.show_key }),
    saveBank: h('input', { type: 'checkbox', checked: false })
  };
  const tList = h('div.check-grid', students.map(s => h('label.check', h('input', { type: 'checkbox', checked: targets.has(s.id), onchange: e => e.target.checked ? targets.add(s.id) : targets.delete(s.id) }), ' ' + s.full_name)));
  const itemsBox = h('div.items-box');
  const totalEl = h('b');
  function drawItems() {
    itemsBox.replaceChildren(...items.map((it, i) => h('div.item-card', h('div.item-head', h('b', `السؤال ${i + 1}`), h('span.pill.soft', TYPE_LABEL[it.type]),
      locked ? null : h('div.row-actions', h('button.icon-btn', { type: 'button', title: 'لأعلى', onclick: () => { if (i) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; drawItems(); } } }, '▲'), h('button.icon-btn', { type: 'button', title: 'لأسفل', onclick: () => { if (i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; drawItems(); } } }, '▼'), h('button.icon-btn', { type: 'button', title: 'حذف', onclick: () => { items.splice(i, 1); drawItems(); } }, '✕'))),
      locked ? h('p', it.prompt) : questionEditor(it, { lessons, showMeta: false }))));
    if (!items.length) itemsBox.append(empty('أضف أسئلة من البنك أو أنشئ سؤالًا جديدًا'));
    totalEl.textContent = items.reduce((s, x) => s + (+x.points || 0), 0);
  }
  itemsBox.addEventListener('input', () => totalEl.textContent = items.reduce((s, x) => s + (+x.points || 0), 0));
  function addNew() { const t = h('select.input', Object.entries(TYPE_LABEL).map(([k, v]) => h('option', { value: k }, v))); modal('نوع السؤال', t, { actions: [{ label: 'إضافة', cls: 'primary', onClick: () => { const b = blankQuestion(t.value); b._new = true; items.push(b); drawItems(); } }] }); }
  function fromBank() {
    const filter = h('select.input', h('option', { value: '' }, 'كل الدروس'), lessons.map(l => h('option', { value: l.key, selected: l.key === f.lesson.value }, l.title)));
    const box = h('div.bank-pick'); const sel = new Set();
    const draw = () => box.replaceChildren(...bankQs.filter(b => !filter.value || b.lesson_key === filter.value).map(b => h('label.bank-row', h('input', { type: 'checkbox', checked: sel.has(b.id), onchange: e => e.target.checked ? sel.add(b.id) : sel.delete(b.id) }), h('span.pill.soft', TYPE_LABEL[b.type]), h('span', b.prompt || b.data.rule))));
    filter.onchange = draw; draw();
    modal('اختيار من بنك الأسئلة', h('div', filter, box), { wide: true, actions: [{ label: 'إضافة المحدد', cls: 'primary', onClick: () => { sel.forEach(i => items.push(JSON.parse(JSON.stringify(bankQs.find(b => b.id === i))))); drawItems(); } }] });
  }
  const pubBtn = h('button.btn.primary', { type: 'button', onclick: () => save(true) }, a.published ? '💾 حفظ التعديلات' : '🚀 حفظ ونشر للطلاب');
  main.replaceChildren(
    h('div.page-head', h('h1', isNew ? 'واجب / اختبار جديد' : 'تعديل: ' + a.title), h('div.btn-row', a.published ? null : h('button.btn', { type: 'button', onclick: () => save(false) }, '💾 حفظ كمسودة'), pubBtn)),
    locked ? h('p.warn-box', 'بدأ بعض الطلاب حل هذا الواجب، لذلك لا يمكن تعديل الأسئلة. يمكنك تعديل البيانات والموعد والطلاب.') : null,
    h('section.panel', h('h2', 'البيانات'), h('div.form-grid', h('label.field', h('span', 'العنوان'), f.title), h('label.field', h('span', 'النوع'), f.kind), h('label.field', h('span', 'الدرس'), f.lesson), h('label.field', h('span', 'موعد التسليم'), f.due)),
      h('label.field', h('span', 'التعليمات'), f.desc),
      h('div.form-grid', h('label.check', f.retry, ' السماح بإعادة المحاولة'), h('label.field.narrow', h('span', 'أقصى عدد للمحاولات'), f.max), h('label.check', f.auto, ' إظهار النتيجة فورًا (إذا كانت كل الأسئلة تصحح تلقائيًا)'), h('label.check', f.key, ' إظهار الإجابات الصحيحة للطالب بعد التصحيح'))),
    h('section.panel', h('h2', 'إرسال إلى'), h('div.btn-row', h('button.btn.sm', { type: 'button', onclick: () => { students.forEach(s => targets.add(s.id)); tList.querySelectorAll('input').forEach(c => c.checked = true); } }, 'كل الطلاب'), h('button.btn.sm', { type: 'button', onclick: () => { targets.clear(); tList.querySelectorAll('input').forEach(c => c.checked = false); } }, 'إلغاء الكل')), tList),
    h('section.panel', h('div.page-head', h('h2', 'الأسئلة'), h('span', 'المجموع: ', totalEl, ' درجة')), itemsBox,
      locked ? null : h('div.btn-row', h('button.btn', { type: 'button', onclick: addNew }, '＋ سؤال جديد'), h('button.btn', { type: 'button', onclick: fromBank }, '🗂 من بنك الأسئلة'), h('label.check', f.saveBank, ' حفظ الأسئلة الجديدة في البنك أيضًا'))));
  drawItems();

  async function save(publish) {
    if (!f.title.value.trim()) return toast('اكتب عنوان الواجب', 'warn');
    if (!items.length) return toast('أضف سؤالًا واحدًا على الأقل', 'warn');
    if (!locked) for (const [i, it] of items.entries()) { if (it._raw) continue; const e = validateQuestion(it); if (e) return toast(`السؤال ${i + 1}: ${e}`, 'warn'); }
    if (publish && !targets.size) return toast('اختر طالبًا واحدًا على الأقل', 'warn');
    const row = { title: f.title.value.trim(), description: f.desc.value.trim() || null, kind: f.kind.value, lesson_key: f.lesson.value || null,
      due_at: f.due.value ? new Date(f.due.value).toISOString() : null, allow_retry: f.retry.checked, max_attempts: Math.max(1, +f.max.value || 1), auto_release: f.auto.checked, show_key: f.key.checked,
      total_points: items.reduce((s, x) => s + (+x.points || 0), 0) };
    try {
      let aid = id;
      if (isNew) aid = (await q(sb.from('assignments').insert(row).select('id').single())).id;
      else await q(sb.from('assignments').update(row).eq('id', id));
      if (!locked) {
        await q(sb.from('assignment_items').delete().eq('assignment_id', aid));
        for (const [i, it] of items.entries()) {
          let item, key;
          if (it._raw) { item = { position: i, type: it.type, prompt: it.prompt, data: it.data, points: it.points, topic: it.topic }; key = it.answer; }
          else ({ item, key } = toItem(it, i));
          const spec = it._raw ? undefined : { type: it.type, prompt: it.prompt, data: it.data, answer: it.answer, points: it.points, topic: it.topic, lesson_key: it.lesson_key, id: it.id };
          const ins = await q(sb.from('assignment_items').insert({ ...item, assignment_id: aid }).select('id').single());
          await q(sb.from('assignment_keys').insert({ item_id: ins.id, answer: { ...key, _spec: spec } }));
          if (f.saveBank.checked && it._new) await q(sb.from('questions').insert({ type: it.type, prompt: it.prompt, data: it.data, answer: it.answer, points: it.points, topic: it.topic || null, lesson_key: f.lesson.value || null }));
        }
      }
      await q(sb.from('assignment_targets').delete().eq('assignment_id', aid));
      if (targets.size) await q(sb.from('assignment_targets').insert([...targets].map(s => ({ assignment_id: aid, student_id: s }))));
      if (publish) await rpc('publish_assignment', { p_assignment: aid });
      toast(publish ? 'تم النشر ✓ وصل الواجب إلى الطلاب' : 'تم الحفظ ✓');
      location.hash = '#/t/results/' + aid;
    } catch (e) { errToast(e); }
  }
}

export async function results(main, id) {
  const a = await q(sb.from('assignments').select('*').eq('id', id).single());
  const [targets, attempts, its] = await Promise.all([
    q(sb.from('assignment_targets').select('student_id, profiles(full_name)').eq('assignment_id', id)),
    q(sb.from('attempts').select('*').eq('assignment_id', id).order('number', { ascending: false })),
    q(sb.from('assignment_items').select('*, assignment_keys(answer)').eq('assignment_id', id).order('position'))]);
  const phones = await phonesOf(targets.map(t => t.student_id));
  const rows = targets.map(t => { const at = attempts.filter(x => x.student_id === t.student_id); return { name: t.profiles?.full_name, sid: t.student_id, last: at[0], all: at }; });
  main.replaceChildren(
    h('div.page-head', h('div', h('h1', a.title), h('p.muted', `${KIND_LABEL[a.kind]} • ${a.total_points} درجة • ${a.due_at ? 'التسليم ' + fdt(a.due_at) : 'بدون موعد'} • ${a.published ? 'منشور' : 'مسودة'}`)),
      h('div.btn-row', h('a.btn', { href: '#/t/assignment/' + id }, '✎ تعديل'),
        a.published ? null : h('button.btn.primary', { type: 'button', onclick: async () => { try { await rpc('publish_assignment', { p_assignment: id }); toast('تم النشر ✓'); results(main, id); } catch (e) { errToast(e); } } }, '🚀 نشر'),
        h('button.btn.danger-ghost', { type: 'button', onclick: async () => { if (await confirmDialog('حذف الواجب مع كل الإجابات؟', { danger: true, okLabel: 'حذف' })) { await q(sb.from('assignments').delete().eq('id', id)); location.hash = '#/t/assignments'; } } }, '🗑 حذف'))),
    a.description ? h('p.panel', a.description) : null,
    a.published && rows.length ? h('section.panel.wa-panel', h('h2', '💬 إبلاغ الطلاب عبر واتساب'),
      h('p.muted', 'اضغط الزر فيفتح واتساب برسالة جاهزة فيها رابط الدخول، ثم اضغط «إرسال» في واتساب.'),
      h('div.btn-row', rows.map(r => waButton(phones[r.sid], r.name, WA_TEXT.newAssignment(a), '💬 أبلغ ' + r.name + ' بالواجب')))) : null,
    h('section.panel', h('h2', 'حالة الطلاب'), rows.length ? h('table.tbl.full', h('thead', h('tr', ['الطالب', 'الحالة', 'المحاولات', 'الدرجة', 'التسليم', ''].map(x => h('th', x)))),
      h('tbody', rows.map(r => h('tr', h('td', r.name), h('td', h('span.pill.st-' + (r.last?.status || 'none'), r.last ? STATUS_LABEL[r.last.status] : 'لم يبدأ')),
        h('td', String(r.all.length)), h('td', r.last?.total_score != null ? `${r.last.total_score} / ${a.total_points}` : (r.last?.auto_score != null ? `تلقائي: ${r.last.auto_score}` : '—')),
        h('td', r.last?.submitted_at ? fdt(r.last.submitted_at) + (a.due_at && new Date(r.last.submitted_at) > new Date(a.due_at) ? ' ⚠ متأخر' : '') : '—'),
        h('td', r.all.filter(x => x.status !== 'draft').map(x => h('a.btn.sm', { href: '#/t/attempt/' + x.id }, x.status === 'submitted' ? '✍ تصحيح' : 'عرض #' + x.number))))))) : empty('لم يُحدد طلاب')),
    h('section.panel', h('h2', 'الأسئلة ومفاتيح الإجابة'), h('ol.key-list', its.map(it => h('li', h('b', it.prompt || it.data.rule || ''), h('span.pill.soft', TYPE_LABEL[it.type] + ' • ' + it.points), h('div.q-key', keyText(it, it.assignment_keys?.answer)))))));
}
