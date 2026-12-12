import { h, toast, errToast, modal, confirmDialog, promptDialog, empty } from '../core/ui.js';
import { sb, q } from '../core/sb.js';
import { builtinLesson, resolveLesson, flatten, lessonToMarkup } from '../present/curricula.js';
import { renderSlide } from '../present/render.js';

export async function lessons(main) {
  let rows = await q(sb.from('lessons').select('*').eq('course_id', 'tajweed1').order('sort'));
  const list = h('div.list');
  main.replaceChildren(h('div.page-head', h('h1', 'الدروس'), h('div.btn-row', h('button.btn', { type: 'button', onclick: addLesson }, '＋ درس جديد'), h('a.btn.primary', { href: '#', onclick: e => { e.preventDefault(); window.open(location.pathname + '#/present', 'tajweed-present', 'popup=yes,width=1280,height=800'); } }, '▶ وضع العرض'))),
    h('p.muted', 'الدروس مغلقة على الطلاب حتى تفتحها. يُفتح الدرس تلقائيًا عندما تعرضه في الحصة (▶ عرض أو «بدء الحصة»)، ويمكنك فتحه أو إغلاقه يدويًا بزر 🔒/🔓. كما يمكنك ترتيب الدروس وتعديل محتواها.'),
    h('div.btn-row', h('button.btn.sm', { type: 'button', onclick: () => setAll(false) }, '🔒 إغلاق كل الدروس'), h('button.btn.sm', { type: 'button', onclick: () => setAll(true) }, '🔓 فتح كل الدروس')), list);
  function draw() {
    list.replaceChildren(...rows.map((r, i) => {
      const L = resolveLesson(r); const n = flatten(L).length;
      return h('div.row-card' + (r.hidden ? '.dim' : ''), h('span.lesson-ic', L.icon || '📖'),
        h('div.grow', h('b', `${i + 1}. ${r.title}`), h('small', `${n} شريحة` + (r.custom_markup ? ' • محتوى مخصص' : r.builtin ? ' • من المنهج' : '') + (r.hidden ? ' • مخفي عن الطلاب' : '') + (r.is_open ? ' • 🔓 مفتوح للطلاب' : ' • 🔒 مغلق على الطلاب'))),
        h('div.row-actions',
          h('button.icon-btn', { type: 'button', title: 'لأعلى', onclick: () => move(i, -1) }, '▲'), h('button.icon-btn', { type: 'button', title: 'لأسفل', onclick: () => move(i, 1) }, '▼'),
          h('button.btn.sm', { type: 'button', onclick: () => window.open(location.pathname + '#/present/' + r.key, 'tajweed-present', 'popup=yes,width=1280,height=800') }, '▶ عرض'),
          h('a.btn.sm', { href: '#/t/lesson-edit/' + r.key }, '✎ تعديل'),
          h('button.btn.sm', { type: 'button', onclick: () => rename(r) }, 'إعادة تسمية'),
          h('button.btn.sm' + (r.is_open ? '.ok' : '.warn'), { type: 'button', title: r.is_open ? 'الطلاب يستطيعون فتح هذا الدرس — اضغط لإغلاقه' : 'الدرس مغلق على الطلاب — اضغط لفتحه', onclick: () => toggleOpen(r) }, r.is_open ? '🔓 مفتوح للطلاب' : '🔒 مغلق'),
          h('button.btn.sm', { type: 'button', onclick: () => toggleHide(r) }, r.hidden ? '👁 إظهار' : '🙈 إخفاء'),
          r.builtin ? null : h('button.btn.sm.danger-ghost', { type: 'button', onclick: () => del(r) }, '🗑')));
    }));
  }
  async function move(i, d) {
    const j = i + d; if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    draw();
    try { await Promise.all(rows.map((r, k) => r.sort !== k + 1 ? q(sb.from('lessons').update({ sort: k + 1 }).eq('key', r.key)).then(() => r.sort = k + 1) : null)); } catch (e) { errToast(e); }
  }
  async function rename(r) { const t = await promptDialog('اسم الدرس', { value: r.title }); if (!t) return; await q(sb.from('lessons').update({ title: t.trim() }).eq('key', r.key)); r.title = t.trim(); draw(); }
  async function toggleOpen(r) { try { await q(sb.from('lessons').update({ is_open: !r.is_open }).eq('key', r.key)); r.is_open = !r.is_open; toast(r.is_open ? '🔓 فُتح الدرس للطلاب' : '🔒 أُغلق الدرس'); draw(); } catch (e) { errToast(e); } }
  async function setAll(open) { if (!await confirmDialog(open ? 'فتح كل الدروس للطلاب؟' : 'إغلاق كل الدروس على الطلاب؟')) return; try { await q(sb.from('lessons').update({ is_open: open }).eq('course_id', 'tajweed1')); rows.forEach(r => r.is_open = open); draw(); toast('تم ✓'); } catch (e) { errToast(e); } }
  async function toggleHide(r) { await q(sb.from('lessons').update({ hidden: !r.hidden }).eq('key', r.key)); r.hidden = !r.hidden; draw(); }
  async function del(r) { if (!await confirmDialog('حذف الدرس «' + r.title + '»؟', { danger: true, okLabel: 'حذف' })) return; await q(sb.from('lessons').delete().eq('key', r.key)); rows = rows.filter(x => x !== r); draw(); }
  async function addLesson() {
    const t = await promptDialog('درس جديد', { label: 'عنوان الدرس' }); if (!t) return;
    const key = 'c' + Date.now().toString(36);
    try { await q(sb.from('lessons').insert({ key, course_id: 'tajweed1', title: t.trim(), sort: rows.length + 1, builtin: false, custom_markup: '# ' + t.trim() + '\n> التعريف: اكتب هنا' })); location.hash = '#/t/lesson-edit/' + key; } catch (e) { errToast(e); }
  }
  draw();
}

export async function lessonEditor(main, key) {
  const r = await q(sb.from('lessons').select('*').eq('key', key).single());
  const b = builtinLesson(key);
  const ta = h('textarea.input.code', { rows: 24, spellcheck: false }, r.custom_markup || (b ? lessonToMarkup(b) : ''));
  const preview = h('div.preview-stage');
  const drawPreview = () => {
    const L = resolveLesson({ ...r, custom_markup: ta.value });
    preview.replaceChildren(...flatten(L).slice(0, 40).map(f => { const s = renderSlide(f.slide, { lessonTitle: L.title, sectionTitle: f.section }); s.querySelectorAll('.frag').forEach(x => x.classList.add('in')); return h('div.preview-slide', s); }));
  };
  let t; ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(drawPreview, 500); });
  main.replaceChildren(h('div.page-head', h('h1', 'تعديل: ' + r.title), h('div.btn-row',
    h('button.btn.primary', { type: 'button', onclick: save }, '💾 حفظ'),
    b && r.custom_markup ? h('button.btn.warn', { type: 'button', onclick: restore }, '↺ إرجاع للمحتوى الأصلي التفاعلي') : null,
    h('a.btn', { href: '#/t/lessons' }, '→ الدروس'))),
    b && !r.custom_markup ? h('p.warn-box', 'هذا الدرس يستخدم المحتوى التفاعلي الأصلي (مخططات ورسوم وتلوين). عند الحفظ هنا سيُستبدل بنسخة نصية مبسطة يمكنك تعديلها، ويمكنك الإرجاع للأصل في أي وقت.') : null,
    h('details.help', h('summary', 'طريقة الكتابة'), h('ul',
      h('li', h('code', '# عنوان'), ' بداية شريحة جديدة بعنوان'), h('li', h('code', '---'), ' فاصل بين الشرائح'), h('li', h('code', '## عنوان فرعي')),
      h('li', h('code', '> المصطلح: التعريف'), ' بطاقة تعريف'), h('li', h('code', '- عنصر'), ' قائمة'), h('li', h('code', '؟ السؤال | الجواب'), ' سؤال يظهر جوابه بالنقر'),
      h('li', h('code', '! فائدة'), ' مربع فائدة'), h('li', h('code', '﴿نص الآية﴾'), ' سطر قرآني (لتلوين حرف: ضعه بين [ ] أو { })'),
      h('li', 'كل سطر يظهر بنقرة مستقلة أثناء العرض. ويمكن استخدام **غامق** و ==مصطلح مميز==.'))),
    h('div.editor-split', ta, preview));
  drawPreview();
  async function save() { try { await q(sb.from('lessons').update({ custom_markup: ta.value, updated_at: new Date().toISOString() }).eq('key', key)); r.custom_markup = ta.value; toast('تم الحفظ ✓'); } catch (e) { errToast(e); } }
  async function restore() { if (!await confirmDialog('حذف التعديلات والعودة للمحتوى الأصلي؟')) return; await q(sb.from('lessons').update({ custom_markup: null }).eq('key', key)); toast('تمت الاستعادة'); location.hash = '#/t/lessons'; }
}
