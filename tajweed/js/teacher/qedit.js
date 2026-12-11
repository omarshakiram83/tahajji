// محرر الأسئلة بكل أنواعها + تحويل سؤال البنك إلى بند واجب (مع خلط الخيارات ومفتاح منفصل)
import { h, shuffle, TYPE_LABEL } from '../core/ui.js';

export const TOPICS = ['تعاريف', 'مدخل علم التجويد', 'اللحن', 'أركان القراءة', 'مراتب القراءة', 'آداب التلاوة', 'الاستعاذة والبسملة', 'أوجه البدء والوصل', 'السكت',
  'الإظهار الحلقي', 'الإدغام', 'الإقلاب', 'الإخفاء الحقيقي', 'النون الساكنة والتنوين', 'الغنة ومراتبها', 'الإخفاء الشفوي', 'الإدغام الشفوي', 'الإظهار الشفوي', 'ميم الجمع',
  'لام التعريف', 'اللامات السواكن', 'التفخيم والترقيق', 'القلقلة', 'المد الطبيعي', 'المد المتصل والمنفصل', 'مد البدل', 'المد العارض واللين', 'المد اللازم', 'أقوى السببين', 'ألقاب المدود', 'تلاوة'];

export function blankQuestion(type = 'mcq') {
  const base = { type, prompt: '', data: {}, answer: {}, points: 1, difficulty: 1, topic: '', lesson_key: null };
  if (type === 'mcq') { base.data.options = ['', '', '']; base.answer.correct = 0; }
  if (type === 'tf') base.answer.value = true;
  if (type === 'fill') base.answer.blanks = [['']];
  if (type === 'match') { base.data.left = ['', '']; base.data.right = ['', '']; }
  if (type === 'order') base.data.items = ['', '', ''];
  if (type === 'extract') { base.data.text = ''; base.data.rule = ''; base.answer.words = []; }
  if (type === 'audio') { base.data.text = ''; base.points = 5; }
  if (type === 'essay' || type === 'define') base.answer.model = '';
  return base;
}

// محرر: يعدّل الكائن q مباشرة
export function questionEditor(q, { lessons = [], showMeta = true } = {}) {
  const box = h('div.qedit');
  const draw = () => {
    const typeSel = h('select.input', { onchange: e => { const nb = blankQuestion(e.target.value); Object.assign(q, { type: nb.type, data: nb.data, answer: nb.answer }); draw(); } },
      Object.entries(TYPE_LABEL).map(([k, v]) => h('option', { value: k, selected: q.type === k }, v)));
    const prompt = h('textarea.input', { rows: 2, placeholder: q.type === 'fill' ? 'اكتب الجملة وضع ___ مكان كل فراغ' : 'نص السؤال', oninput: e => { q.prompt = e.target.value; if (q.type === 'fill') syncBlanks(); } }, q.prompt);
    const pts = h('input.input.num', { type: 'number', min: 0, step: 0.5, value: q.points, oninput: e => q.points = +e.target.value || 0 });
    const meta = showMeta ? h('div.qe-meta',
      h('label.field', h('span', 'الدرس'), h('select.input', { onchange: e => q.lesson_key = e.target.value || null }, h('option', { value: '' }, '—'), lessons.map(l => h('option', { value: l.key, selected: q.lesson_key === l.key }, l.title)))),
      h('label.field', h('span', 'الموضوع'), h('input.input', { list: 'topics-dl', value: q.topic || '', oninput: e => q.topic = e.target.value }), h('datalist#topics-dl', TOPICS.map(t => h('option', { value: t })))),
      h('label.field', h('span', 'الصعوبة'), h('select.input', { onchange: e => q.difficulty = +e.target.value }, [1, 2, 3].map(d => h('option', { value: d, selected: q.difficulty === d }, ['سهل', 'متوسط', 'صعب'][d - 1]))))) : null;
    const specific = h('div.qe-specific');
    const syncBlanks = () => { const n = (q.prompt.match(/___/g) || []).length; q.answer.blanks = Array.from({ length: n }, (_, i) => (q.answer.blanks || [])[i] || ['']); renderSpecific(); };
    function renderSpecific() {
      const t = q.type; const d = q.data, a = q.answer;
      const listEditor = (arr, ph, extraFor) => h('div.qe-list', arr.map((v, i) => h('div.qe-li', extraFor ? extraFor(i) : null,
        h('input.input', { value: v, placeholder: ph + ' ' + (i + 1), oninput: e => arr[i] = e.target.value }),
        h('button.icon-btn', { type: 'button', title: 'حذف', onclick: () => { arr.splice(i, 1); if (t === 'mcq' && a.correct >= arr.length) a.correct = 0; renderSpecific(); } }, '✕'))),
        h('button.btn.sm', { type: 'button', onclick: () => { arr.push(''); renderSpecific(); } }, '＋ إضافة'));
      let body;
      if (t === 'mcq') body = h('div', h('small.muted', 'حدّد الإجابة الصحيحة بالدائرة'), listEditor(d.options, 'الخيار', i => h('input', { type: 'radio', name: 'mcq-correct-' + box.dataset.k, checked: a.correct === i, onchange: () => a.correct = i })));
      else if (t === 'tf') body = h('div.qe-tf', h('label.check', h('input', { type: 'radio', name: 'tf-' + box.dataset.k, checked: a.value === true, onchange: () => a.value = true }), ' صح'), h('label.check', h('input', { type: 'radio', name: 'tf-' + box.dataset.k, checked: a.value === false, onchange: () => a.value = false }), ' خطأ'));
      else if (t === 'fill') body = h('div', h('small.muted', 'الإجابات المقبولة لكل فراغ (افصل البدائل بـ / ). يُصحَّح بدون اعتبار للتشكيل.'), (a.blanks || []).map((alts, i) => h('label.field', h('span', 'الفراغ ' + (i + 1)), h('input.input', { value: alts.join(' / '), oninput: e => a.blanks[i] = e.target.value.split('/').map(s => s.trim()).filter(Boolean) }))));
      else if (t === 'match') body = h('div', h('small.muted', 'اكتب كل عنصر ومقابله الصحيح في نفس السطر؛ يُخلط العمود الثاني تلقائيًا للطالب.'), h('div.qe-list', d.left.map((v, i) => h('div.qe-li',
        h('input.input', { value: v, placeholder: 'العنصر ' + (i + 1), oninput: e => d.left[i] = e.target.value }), h('span', '⇄'),
        h('input.input', { value: d.right[i] || '', placeholder: 'المقابل', oninput: e => d.right[i] = e.target.value }),
        h('button.icon-btn', { type: 'button', onclick: () => { d.left.splice(i, 1); d.right.splice(i, 1); renderSpecific(); } }, '✕')))),
        h('button.btn.sm', { type: 'button', onclick: () => { d.left.push(''); d.right.push(''); renderSpecific(); } }, '＋ زوج جديد'));
      else if (t === 'order') body = h('div', h('small.muted', 'اكتب العناصر بالترتيب الصحيح؛ تُخلط للطالب تلقائيًا.'), listEditor(d.items, 'العنصر'));
      else if (t === 'extract') {
        const words = h('div.extract-pick');
        const drawWords = () => words.replaceChildren(...String(d.text || '').split(/\s+/).filter(Boolean).map((w, i) => h('button.word' + (a.words.includes(String(i)) ? '.on' : ''), { type: 'button', onclick: () => { const k = String(i); a.words = a.words.includes(k) ? a.words.filter(x => x !== k) : [...a.words, k]; drawWords(); } }, w)));
        body = h('div', h('label.field', h('span', 'النص القرآني'), h('textarea.input.quran-input', { rows: 2, oninput: e => { d.text = e.target.value; a.words = []; drawWords(); } }, d.text || '')),
          h('label.field', h('span', 'الحكم المطلوب استخراجه'), h('input.input', { value: d.rule || '', placeholder: 'مثال: الإخفاء الحقيقي', oninput: e => d.rule = e.target.value })),
          h('small.muted', 'انقر على الكلمات التي فيها الحكم (الإجابة الصحيحة):'), words);
        drawWords();
      }
      else if (t === 'audio') body = h('label.field', h('span', 'النص المطلوب تلاوته (اختياري)'), h('textarea.input.quran-input', { rows: 2, oninput: e => d.text = e.target.value }, d.text || ''));
      else if (t === 'define' || t === 'essay') body = h('label.field', h('span', 'الإجابة النموذجية (تظهر لك عند التصحيح)'), h('textarea.input', { rows: 2, oninput: e => a.model = e.target.value }, a.model || ''));
      else body = h('p.muted', 'يرفق الطالب صورة أو ملفًا ويصحّحه المعلم يدويًا.');
      specific.replaceChildren(body);
    }
    renderSpecific();
    box.replaceChildren(h('div.qe-top', h('label.field', h('span', 'نوع السؤال'), typeSel), h('label.field.narrow', h('span', 'الدرجة'), pts)), h('label.field', h('span', 'السؤال'), prompt), specific, meta);
  };
  box.dataset.k = Math.random().toString(36).slice(2, 8);
  draw();
  return box;
}

export function validateQuestion(q) {
  if (!q.prompt.trim() && q.type !== 'extract') return 'اكتب نص السؤال';
  if (q.type === 'mcq' && q.data.options.filter(o => o.trim()).length < 2) return 'أضف خيارين على الأقل';
  if (q.type === 'fill' && !(q.answer.blanks || []).length) return 'ضع ___ في مكان الفراغ';
  if (q.type === 'match' && q.data.left.some((l, i) => !l.trim() || !(q.data.right[i] || '').trim())) return 'أكمل كل أزواج التوصيل';
  if (q.type === 'order' && q.data.items.filter(Boolean).length < 2) return 'أضف عنصرين على الأقل';
  if (q.type === 'extract' && (!q.data.text.trim() || !q.answer.words.length)) return 'اكتب النص وحدد الكلمات الصحيحة';
  return null;
}

// سؤال من البنك ← بند واجب {item, key}
export function toItem(q, position = 0) {
  const d = JSON.parse(JSON.stringify(q.data || {})), a = q.answer || {};
  let data = {}, key = {};
  switch (q.type) {
    case 'mcq': data = { options: d.options.filter(o => o !== undefined) }; key = { correct: a.correct ?? 0 }; break;
    case 'tf': key = { value: !!a.value }; break;
    case 'fill': key = { blanks: a.blanks || [] }; data = { blanks: (a.blanks || []).length }; break;
    case 'match': { const n = d.left.length; let perm = shuffle([...Array(n).keys()]); if (n > 1 && perm.every((p, i) => p === i)) perm = perm.reverse();
      data = { left: d.left, right: perm.map(i => d.right[i]) }; key = { pairs: d.left.map((_, li) => perm.indexOf(li)) }; break; }
    case 'order': { const n = d.items.length; let perm = shuffle([...Array(n).keys()]); if (n > 1 && perm.every((p, i) => p === i)) perm = perm.reverse();
      data = { items: perm.map(i => d.items[i]) }; key = { order: [...Array(n).keys()].map(k => perm.indexOf(k)) }; break; }
    case 'extract': data = { words: String(d.text || '').split(/\s+/).filter(Boolean), rule: d.rule }; key = { words: (a.words || []).map(String) }; break;
    case 'audio': data = { text: d.text || '' }; break;
    case 'define': case 'essay': key = { model: a.model || '' }; break;
  }
  return { item: { position, type: q.type, prompt: q.prompt, data, points: q.points ?? 1, topic: q.topic || null, question_id: q.id || null }, key };
}

// عرض الإجابة الصحيحة نصيًا (للمعلم أو بعد التصحيح)
export function keyText(item, key) {
  if (!key) return '';
  const d = item.data || {};
  switch (item.type) {
    case 'mcq': return d.options?.[key.correct] ?? '';
    case 'tf': return key.value ? 'صح' : 'خطأ';
    case 'fill': return (key.blanks || []).map((b, i) => `(${i + 1}) ${[].concat(b).join(' / ')}`).join('  ');
    case 'match': return (d.left || []).map((l, i) => `${l} ← ${d.right[key.pairs[i]]}`).join('، ');
    case 'order': return (key.order || []).map(i => d.items[i]).join(' ← ');
    case 'extract': return (key.words || []).map(i => d.words[+i]).join('، ');
    case 'define': case 'essay': return key.model || '';
    default: return '';
  }
}
export function answerText(item, ans) {
  if (!ans || !Object.keys(ans).length) return '— لم يُجب —';
  const d = item.data || {};
  switch (item.type) {
    case 'mcq': return d.options?.[ans.choice] ?? '—';
    case 'tf': return ans.value === true ? 'صح' : ans.value === false ? 'خطأ' : '—';
    case 'fill': return (ans.blanks || []).map((b, i) => `(${i + 1}) ${b || '—'}`).join('  ');
    case 'match': return (d.left || []).map((l, i) => `${l} ← ${ans.pairs?.[i] != null ? d.right[ans.pairs[i]] : '—'}`).join('، ');
    case 'order': return (ans.order || []).map(i => d.items[i]).join(' ← ');
    case 'extract': return (ans.words || []).map(i => d.words[+i]).join('، ') || '—';
    case 'define': case 'essay': return ans.text || '—';
    case 'file': return ans.name || '';
    default: return '';
  }
}
