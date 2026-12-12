// سجل المقررات + دمج ترتيب الدروس وتخصيصاتها من قاعدة البيانات
import tajweed1 from '../../curriculum/tajweed1/index.js';
import { sb } from '../core/sb.js';
import { setQuranMap, markupToLesson } from './render.js';

export const CURRICULA = { tajweed1 };
const QM = Object.assign({}, ...Object.values(CURRICULA).map(c => c.quranMap));
setQuranMap(QM);

export function builtinLesson(key) {
  for (const c of Object.values(CURRICULA)) { const l = c.lessons.find(x => x.key === key); if (l) return l; }
  return null;
}
// يعيد قائمة الدروس مرتبة: [{key,title,sort,hidden,lesson}]
export async function loadLessons(courseId = 'tajweed1', { includeHidden = false } = {}) {
  let rows = [];
  if (sb) { const { data } = await sb.from('lessons').select('*').eq('course_id', courseId).order('sort'); rows = data || []; }
  const cur = CURRICULA[courseId];
  if (!rows.length && cur && !sb) rows = cur.lessons.map((l, i) => ({ key: l.key, title: l.title, sort: i + 1, hidden: false, builtin: true }));
  return rows.filter(r => includeHidden || !r.hidden).map(r => ({ ...r, lesson: resolveLesson(r) }));
}
export function resolveLesson(row) {
  if (row.custom_markup && row.custom_markup.trim()) {
    const l = markupToLesson(row.key, row.title, row.custom_markup);
    const b = builtinLesson(row.key); if (b) l.icon = b.icon;
    return l;
  }
  const b = builtinLesson(row.key);
  return b ? { ...b, title: row.title || b.title } : markupToLesson(row.key, row.title, '# ' + row.title + '\nلا يوجد محتوى بعد.');
}
export function flatten(lesson) {
  const out = [];
  (lesson.sections || []).forEach((sec, si) => sec.slides.forEach((sl, k) => out.push({ slide: sl, si, k, section: sec.title, tone: sec.tone })));
  return out;
}
// تحويل درس مدمج إلى صيغة نصية قابلة للتعديل
export function lessonToMarkup(lesson) {
  const lines = [];
  const strip = s => String(s || '').replace(/\[|\]|\{|\}|<|>/g, '');
  for (const sec of lesson.sections) for (const sl of sec.slides) {
    lines.push('# ' + sl.t);
    for (const st of sl.steps) for (const b of (Array.isArray(st) ? st : [st])) {
      if (b.h) lines.push('## ' + b.h);
      else if (b.def) lines.push('> ' + b.def + ': ' + b.text);
      else if (b.p) lines.push(b.p);
      else if (b.ul || b.ol) (b.ul || b.ol).forEach(x => lines.push('- ' + x));
      else if (b.q) lines.push('﴿' + strip(b.q) + '﴾');
      else if (b.qs) b.qs.forEach(x => lines.push('﴿' + strip(x.q) + '﴾'));
      else if (b.ask) lines.push('؟ ' + b.ask + ' | ' + b.a);
      else if (b.note) lines.push('! ' + b.note);
      else if (b.extra) lines.push('! ' + b.extra);
      else if (b.cmp) b.cmp.rows.forEach(r => lines.push('- ' + b.cmp.a + ': ' + r[0] + ' ⇄ ' + b.cmp.b + ': ' + r[1]));
      else if (b.table) b.table.rows.forEach(r => lines.push('- ' + r.join(' | ')));
      else if (b.chips) lines.push('- ' + b.chips.join(' ') + (b.label ? ' — ' + b.label : ''));
      else if (b.poem) b.poem.forEach(([a, c]) => lines.push(a + ' ۞ ' + c));
      else if (b.drill) b.drill.forEach(d => lines.push('- ' + strip(d.q) + ': ' + d.a));
      else if (b.summary) b.summary.forEach(s => lines.push('- ' + s.t + ': ' + s.d));
      else if (b.grid) b.grid.forEach(s => lines.push('- ' + s.t + (s.d ? ': ' + s.d : '')));
      else if (b.ladder) b.ladder.forEach(s => lines.push('- ' + s.t + ': ' + s.d));
      else if (b.mind) lines.push('- ' + b.mind.c + ': ' + b.mind.b.map(x => x.t).join('، '));
      else if (b.tree) lines.push('- ' + b.tree.root + ': ' + b.tree.kids.join('، '));
    }
    lines.push('---');
  }
  return lines.join('\n');
}
