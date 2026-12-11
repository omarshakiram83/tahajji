import { h, toast, errToast, modal, confirmDialog, empty, TYPE_LABEL, shuffle } from '../core/ui.js';
import { sb, q } from '../core/sb.js';
import { questionEditor, blankQuestion, validateQuestion, keyText, toItem } from './qedit.js';

export async function bank(main) {
  const lessons = await q(sb.from('lessons').select('key,title').order('sort'));
  const lname = k => (lessons.find(l => l.key === k) || {}).title || '—';
  let rows = [], selected = new Set(), showAns = false, tab = 'q';
  const fLesson = h('select.input', { onchange: draw }, h('option', { value: '' }, 'كل الدروس'), lessons.map(l => h('option', { value: l.key }, l.title)));
  const fType = h('select.input', { onchange: draw }, h('option', { value: '' }, 'كل الأنواع'), Object.entries(TYPE_LABEL).map(([k, v]) => h('option', { value: k }, v)));
  const fDiff = h('select.input', { onchange: draw }, h('option', { value: '' }, 'كل المستويات'), ['سهل', 'متوسط', 'صعب'].map((v, i) => h('option', { value: i + 1 }, v)));
  const fText = h('input.input', { placeholder: 'بحث…', oninput: draw });
  const ansT = h('label.check', h('input', { type: 'checkbox', onchange: e => { showAns = e.target.checked; draw(); } }), ' إظهار الإجابات');
  const list = h('div.list');
  const selBar = h('div.sel-bar', { hidden: true });
  const tabs = h('div.tabs', h('button.tab.on', { type: 'button', onclick: () => setTab('q') }, '🗂 الأسئلة'), h('button.tab', { type: 'button', onclick: () => setTab('f') }, '🃏 بطاقات الحفظ'));
  const qPane = h('div', h('div.filters', fLesson, fType, fDiff, fText, ansT), selBar, list);
  const fPane = h('div', { hidden: true });
  main.replaceChildren(h('div.page-head', h('h1', 'بنك الأسئلة والمراجعة'), h('div.btn-row',
    h('button.btn.primary', { type: 'button', onclick: () => edit() }, '＋ سؤال جديد'), h('button.btn', { type: 'button', onclick: reviewQuiz }, '🎯 اختبار مراجعة شامل'))), tabs, qPane, fPane);
  function setTab(t) { tab = t; tabs.children[0].classList.toggle('on', t === 'q'); tabs.children[1].classList.toggle('on', t === 'f'); qPane.hidden = t !== 'q'; fPane.hidden = t !== 'f'; if (t === 'f') flashcards(fPane, lessons); }

  async function load() { rows = await q(sb.from('questions').select('*').order('lesson_key').order('created_at')); draw(); }
  function draw() {
    const txt = fText.value.trim();
    const vis = rows.filter(r => (!fLesson.value || r.lesson_key === fLesson.value) && (!fType.value || r.type === fType.value) && (!fDiff.value || r.difficulty === +fDiff.value) && (!txt || (r.prompt + JSON.stringify(r.data)).includes(txt)));
    list.replaceChildren(...(vis.length ? vis.map(r => {
      const { item, key } = toItem(r);
      return h('div.q-card' + (selected.has(r.id) ? '.sel' : ''),
        h('input', { type: 'checkbox', checked: selected.has(r.id), onchange: e => { e.target.checked ? selected.add(r.id) : selected.delete(r.id); syncSel(); e.target.closest('.q-card').classList.toggle('sel', e.target.checked); } }),
        h('div.grow', h('div.q-tags', h('span.pill', TYPE_LABEL[r.type]), h('span.pill.soft', lname(r.lesson_key)), r.topic ? h('span.pill.soft', r.topic) : null, h('span.pill.soft', ['سهل', 'متوسط', 'صعب'][r.difficulty - 1]), h('span.pill.soft', r.points + ' درجة')),
          h('p.q-prompt', r.prompt || (r.data.rule ? 'استخرج: ' + r.data.rule : '')), r.type === 'mcq' ? h('ol.q-opts', r.data.options.map((o, i) => h('li' + (showAns && r.answer.correct === i ? '.ok' : ''), o))) : null,
          showAns && !['mcq', 'audio', 'file'].includes(r.type) ? h('p.q-key', '✓ ' + keyText(item, key)) : null),
        h('div.row-actions', h('button.btn.sm', { type: 'button', onclick: () => edit(r) }, '✎'), h('button.btn.sm.danger-ghost', { type: 'button', onclick: () => del(r) }, '🗑')));
    }) : [empty('لا توجد أسئلة مطابقة')]));
    syncSel();
  }
  function syncSel() {
    selBar.hidden = !selected.size;
    selBar.replaceChildren(h('span', `تم تحديد ${selected.size} سؤال`), h('button.btn.primary.sm', { type: 'button', onclick: () => toBuilder([...selected]) }, '📝 إنشاء واجب/اختبار منها'), h('button.btn.sm', { type: 'button', onclick: () => { selected.clear(); draw(); } }, 'إلغاء التحديد'));
  }
  function edit(r) {
    const obj = r ? JSON.parse(JSON.stringify(r)) : blankQuestion('mcq');
    if (!r && fLesson.value) obj.lesson_key = fLesson.value;
    modal(r ? 'تعديل سؤال' : 'سؤال جديد', questionEditor(obj, { lessons }), { wide: true, actions: [{ label: 'حفظ', cls: 'primary', onClick: async () => {
      const err = validateQuestion(obj); if (err) { toast(err, 'warn'); return false; }
      const row = { type: obj.type, prompt: obj.prompt, data: obj.data, answer: obj.answer, points: obj.points, difficulty: obj.difficulty, topic: obj.topic || null, lesson_key: obj.lesson_key || null };
      try { if (r) await q(sb.from('questions').update(row).eq('id', r.id)); else await q(sb.from('questions').insert(row)); toast('تم الحفظ ✓'); load(); } catch (e) { errToast(e); return false; }
    } }, { label: 'إلغاء' }] });
  }
  async function del(r) { if (!await confirmDialog('حذف هذا السؤال من البنك؟ (لا يؤثر على الواجبات المرسلة سابقًا)', { danger: true, okLabel: 'حذف' })) return; await q(sb.from('questions').delete().eq('id', r.id)); toast('تم الحذف'); load(); }
  function toBuilder(ids, title) { sessionStorage.setItem('tajweed-builder-seed', JSON.stringify({ ids, title })); location.hash = '#/t/assignment/new'; }
  function reviewQuiz() {
    const checks = lessons.map(l => h('label.check', h('input', { type: 'checkbox', value: l.key, checked: true }), ' ' + l.title));
    const n = h('input.input.num', { type: 'number', value: 15, min: 1 });
    const autoOnly = h('input', { type: 'checkbox', checked: true });
    modal('اختبار مراجعة شامل', h('div.form', h('p.muted', 'اختر الدروس وعدد الأسئلة، وستُختار أسئلة عشوائية من البنك.'), h('div.check-grid', checks), h('label.field', h('span', 'عدد الأسئلة'), n), h('label.check', autoOnly, ' أسئلة تُصحح تلقائيًا فقط')), { wide: true, actions: [{ label: 'متابعة', cls: 'primary', onClick: () => {
      const keys = checks.map(c => c.firstChild).filter(c => c.checked).map(c => c.value);
      const pool = rows.filter(r => keys.includes(r.lesson_key) && (!autoOnly.checked || ['mcq', 'tf', 'fill', 'match', 'order', 'extract'].includes(r.type)));
      if (!pool.length) { toast('لا توجد أسئلة كافية', 'warn'); return false; }
      toBuilder(shuffle(pool).slice(0, +n.value || 15).map(r => r.id), 'اختبار مراجعة شامل');
    } }, { label: 'إلغاء' }] });
  }
  await load();
}

async function flashcards(pane, lessons) {
  const lname = k => (lessons.find(l => l.key === k) || {}).title || '—';
  const list = h('div.cards-grid');
  pane.replaceChildren(h('div.btn-row', h('button.btn.primary', { type: 'button', onclick: () => edit() }, '＋ بطاقة جديدة'), h('span.muted', 'تظهر البطاقات للطلاب في صفحة «بطاقات الحفظ» لحفظ التعريفات.')), list);
  async function load() {
    const rows = await q(sb.from('flashcards').select('*').order('lesson_key').order('created_at'));
    list.replaceChildren(...(rows.length ? rows.map(c => h('div.card.fc-admin', h('small.pill.soft', lname(c.lesson_key)), h('b', c.front), h('p', c.back),
      h('div.row-actions', h('button.btn.sm', { type: 'button', onclick: () => edit(c) }, '✎'), h('button.btn.sm.danger-ghost', { type: 'button', onclick: async () => { if (await confirmDialog('حذف البطاقة؟', { danger: true })) { await q(sb.from('flashcards').delete().eq('id', c.id)); load(); } } }, '🗑')))) : [empty('لا توجد بطاقات')]));
  }
  function edit(c) {
    const f = h('input.input', { value: c?.front || '', placeholder: 'الوجه الأمامي (المصطلح)' });
    const b = h('textarea.input', { rows: 3, placeholder: 'الوجه الخلفي (التعريف)' }, c?.back || '');
    const l = h('select.input', h('option', { value: '' }, '—'), lessons.map(x => h('option', { value: x.key, selected: c?.lesson_key === x.key }, x.title)));
    modal(c ? 'تعديل بطاقة' : 'بطاقة جديدة', h('div.form', h('label.field', h('span', 'الدرس'), l), h('label.field', h('span', 'المصطلح'), f), h('label.field', h('span', 'التعريف'), b)), { actions: [{ label: 'حفظ', cls: 'primary', onClick: async () => {
      const row = { front: f.value.trim(), back: b.value.trim(), lesson_key: l.value || null };
      if (!row.front || !row.back) { toast('أكمل الوجهين', 'warn'); return false; }
      try { c ? await q(sb.from('flashcards').update(row).eq('id', c.id)) : await q(sb.from('flashcards').insert(row)); load(); } catch (e) { errToast(e); return false; }
    } }, { label: 'إلغاء' }] });
  }
  await load();
}
