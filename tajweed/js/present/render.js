// تحويل كتل الدرس إلى عناصر عرض، مع تمييز أجزاء الظهور التدريجي (.frag)
import { h, esc } from '../core/ui.js';

let QMAP = {};
export function setQuranMap(m) { QMAP = m || {}; }

// تنسيق داخلي: **غامق** ==مصطلح== ﴿نص قرآني﴾
export function md(text) {
  let s = esc(text);
  s = s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/==(.+?)==/g, '<mark class="key">$1</mark>')
       .replace(/﴿([^﴾]+)﴾/g, '<span class="qinline">﴿$1﴾</span>');
  return s;
}
const T = (tag, text) => h(tag, { html: md(text) });

export function quran(key, surah) {
  const r = QMAP[key];
  let html;
  if (r) html = r.html;
  else html = esc(key).replace(/\[([^\]]+)\]/g, '<span class="hl-a">$1</span>').replace(/\{([^}]+)\}/g, '<span class="hl-b">$1</span>').replace(/&lt;([^&]+)&gt;/g, '<span class="hl-c">$1</span>');
  return { html, ref: r ? r.ref : '' };
}
function qBlock(b) {
  const { html, ref } = quran(b.q, b.s);
  return h('div.ayah', h('div.ayah-text', { html: '﴿' + html + '﴾' }), ref ? h('div.ayah-ref', ref) : null, b.note ? h('div.ayah-note', { html: md(b.note) }) : null);
}
const toneCls = t => t ? '.tone-' + t : '';

const R = {
  h: b => h('h3.blk-h', { html: md(b.h) }),
  p: b => h('p.blk-p', { html: md(b.p) }),
  def: b => h('div.def', h('span.def-l', b.def), h('span.def-t', { html: md(b.text) })),
  ul: b => h('ul.blk-list', b.ul.map(x => T('li', x))),
  ol: b => h('ol.blk-list', b.ol.map(x => T('li', x))),
  chips: b => h('div.chips-wrap', h('div.chips' + toneCls(b.tone) + (b.wide ? '.wide' : ''), b.chips.map(c => h('span.chip', c))), b.label ? h('div.chips-label', { html: md(b.label) }) : null),
  q: b => qBlock(b),
  qs: b => h('div.qs', b.qs.map(x => qBlock(x))),
  table: b => h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', b.table.head.map(x => T('th', x)))), h('tbody', b.table.rows.map(r => h('tr', r.map(c => T('td', c)))))), b.extraNote ? h('div.extra-tag', '◆ ' + b.extraNote) : null),
  cmp: b => h('div.cmp', h('div.cmp-head', h('div.cmp-a', b.cmp.a), h('div.vs', '⇄'), h('div.cmp-b', b.cmp.b)),
    b.cmp.rows.map(r => h('div.cmp-row', h('div.cmp-a', { html: md(r[0]) }), h('div.vs'), h('div.cmp-b', { html: md(r[1]) })))),
  poem: b => h('div.poem', b.poem.map(([a, c]) => h('div.bayt', h('span', a), h('span.sep', '۞'), h('span', c))), b.src ? h('div.poem-src', '— ' + b.src) : null),
  hadith: b => h('div.hadith', h('div', { html: md(b.hadith) }), b.src ? h('small', b.src) : null),
  ask: b => {
    const ans = h('div.ask-a', { html: md(b.a) });
    const btn = h('button.ask-btn', { type: 'button', onclick: e => { e.stopPropagation(); wrap.classList.toggle('open'); } }, 'إظهار الجواب');
    const wrap = h('div.ask', h('div.ask-q', h('span.ask-ic', '؟'), h('span', { html: md(b.ask) })), btn, ans);
    return wrap;
  },
  note: b => h('div.note', h('span.note-k', b.k || 'فائدة'), h('span', { html: md(b.note) })),
  extra: b => h('div.extra', h('span.extra-k', 'إيضاح مكمّل'), h('span', { html: md(b.extra) })),
  mind: b => h('div.mind', h('div.mind-c', b.mind.c), h('div.mind-b', b.mind.b.map(x => h('div.mind-n' + toneCls(x.tone), h('b', x.t), (x.s || []).map(s => h('small', s)))))),
  tree: b => h('div.tree', h('div.tree-root', b.tree.root), h('div.tree-kids', b.tree.kids.map(k => h('div.tree-kid', { html: md(k) })))),
  chain: b => h('div.chain-wrap', b.label ? h('div.chain-label', b.label) : null, h('div.chain', b.chain.map((x, i) => [i ? h('span.chain-ar', '←') : null, h('span.chain-n', x)]))),
  card: b => h('div.card-b', h('div.card-t', b.card.title), b.card.lines.map(l => T('p', l))),
  stat: b => h('div.stats', b.stat.map(s => h('div.stat', h('b', s.n), h('small', s.l)))),
  summary: b => h('div.summary', b.summary.map(s => h('div.sum-card' + toneCls(s.tone), h('b', s.t), h('span', { html: md(s.d) })))),
  pillars: b => h('div.pillars', h('div.pill-roof', 'القراءة الصحيحة'), h('div.pill-cols', b.pillars.map((p, i) => h('div.pill', h('span.pill-n', String(i + 1)), h('span', p)))), h('div.pill-base')),
  speed: b => h('div.speed', b.speed.map(s => h('div.speed-row', h('div.speed-t', h('b', s.t), h('span.speed-bar', h('i', { style: { width: (s.v * 33) + '%' } }))), h('div.speed-d', { html: md(s.d) })))),
  grid: b => h('div.grid-b' + (b.bad ? '.bad' : ''), b.grid.map(g => h('div.grid-c' + toneCls(g.tone), h('b', { html: md(g.t) }), g.d ? h('span', { html: md(g.d) }) : null))),
  legend: b => h('div.legend', b.legend.map(l => h('span.lg.lg-' + l.k, l.t))),
  equation: b => h('div.equation', b.equation.map(x => h(/^[×=]$/.test(x) ? 'span.eq-op' : 'span.eq-n', { html: md(x) }))),
  steps3: b => h('ol.steps3', b.steps3.map((s, i) => h('li', h('span.st-n', String(i + 1)), h('span', { html: md(s) })))),
  scale: b => h('div.scale', b.scale.map(s => h('div.scale-n' + (s.on ? '.on' : ''), h('b', s.t), h('small', s.d)))),
  spell: b => h('div.spell', b.spell.map(s => h('div.spell-n', h('b', s.t), s.d ? h('small', s.d) : null))),
  bars: b => h('div.bars', b.bars.map(x => h('div.bar-row', h('span.bar-t', x.t), h('span.bar', Array.from({ length: x.n }, () => h('i'))), h('span.bar-n', x.n + ' حركات')))),
  podium: b => h('div.podium', b.podium.map((x, i) => h('div.pod', { style: { '--h': (100 - i * 16) + '%' } }, h('b', String(i + 1)), h('span', x)))),
  svg: b => h('div.svg-wrap', { html: SVGS[b.svg] || '' }, h('div.extra-tag', '◆ رسم توضيحي مكمّل')),
  // كتل متعددة الأجزاء: كل جزء يظهر بنقرة
  flow: b => h('div.flow-wrap' + (b.bad ? '.bad' : ''), b.label ? h('div.flow-label.frag', b.label) : null,
    h('div.flow', b.flow.map(p => p.stop ? h('span.frag.fl-stop', { title: 'وقف' }, h('i', '⏸'), h('small', 'وقف')) :
      p.join ? h('span.frag.fl-join', { title: 'وصل' }, h('i', '⟵'), h('small', 'وصل')) :
      h('span.frag.fl-item.fl-' + p.k, p.q ? { html: quran(p.q, p.s).html } : null, p.q ? null : p.t)))),
  ladder: b => h('div.ladder', b.ladder.map((l, i) => h('div.rung' + (b.parts ? '.frag' : ''), { style: { '--i': i } },
    h('div.rung-t', l.t), h('div.rung-d', { html: md(l.d) }), l.chips ? h('div.chips.mini', l.chips.map(c => h('span.chip', c))) : null))),
  drill: b => h('div.drill', b.drill.map(d => { const { html, ref } = quran(d.q, d.s);
    return h('div.drill-row', h('div.drill-q', { html: '﴿' + html + '﴾', title: ref }), h('div.drill-a.frag', { html: md(d.a) })); }))
};
const PARTS = new Set(['flow', 'drill']);

export function renderBlock(b) {
  const type = Object.keys(R).find(k => k in b);
  if (!type) return h('div', '');
  return R[type](b);
}
// يعيد عنصر الشريحة مع أجزاء مرتبة
export function renderSlide(slide, { lessonTitle, sectionTitle, tone } = {}) {
  const body = h('div.slide-body' + (slide.layout === 'center' ? '.center' : ''));
  for (const step of slide.steps) {
    const blocks = Array.isArray(step) ? step : [step];
    const isParts = blocks.length === 1 && (PARTS.has(Object.keys(blocks[0]).find(k => R[k])) || (blocks[0].ladder && blocks[0].parts));
    const wrap = h('div.step' + (isParts ? '' : '.frag'), blocks.map(renderBlock));
    body.append(wrap);
  }
  return h('section.slide' + toneCls(tone), h('header.slide-head', h('div.slide-crumb', [lessonTitle, sectionTitle].filter(Boolean).join(' › ')), h('h2.slide-title', slide.t)), body);
}

// تحويل نص المعلم المبسط إلى شرائح (للدروس المخصصة)
// --- يفصل الشرائح، # عنوان، > تعريف: نص، - عنصر، ؟ سؤال | جواب، ! فائدة، ﴿آية﴾ سطر قرآني، [[ ]] لا شيء
export function markupToLesson(key, title, text) {
  const slides = [];
  for (const chunk of String(text || '').split(/^\s*---\s*$/m)) {
    const lines = chunk.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let t = title; const steps = [];
    for (const l of lines) {
      if (l.startsWith('# ')) { t = l.slice(2); continue; }
      if (l.startsWith('## ')) steps.push({ h: l.slice(3) });
      else if (l.startsWith('> ')) { const [a, ...r] = l.slice(2).split(':'); steps.push(r.length ? { def: a.trim(), text: r.join(':').trim() } : { p: a }); }
      else if (l.startsWith('- ')) { const last = steps[steps.length - 1]; if (last && last.ul && last._open) last.ul.push(l.slice(2)); else steps.push({ ul: [l.slice(2)], _open: true }); continue; }
      else if (l.startsWith('؟') || l.startsWith('? ')) { const [qq, aa] = l.slice(1).split('|'); steps.push({ ask: qq.trim(), a: (aa || '').trim() }); }
      else if (l.startsWith('! ')) steps.push({ note: l.slice(2), k: 'فائدة' });
      else if (l.startsWith('﴿') && l.endsWith('﴾')) steps.push({ q: l.slice(1, -1) });
      else steps.push({ p: l });
      const last = steps[steps.length - 2]; if (last) delete last._open;
    }
    steps.forEach(s => delete s._open);
    slides.push({ t, steps });
  }
  return { key, title, custom: true, sections: [{ title, slides }] };
}

const SVGS = {
  'makhraj-noon': `<svg viewBox="0 0 320 220" class="diag" role="img" aria-label="مخرج النون والخيشوم">
    <path d="M60 200 C40 150 40 80 90 50 C130 25 200 20 240 45 C262 58 270 80 262 100 L285 120 L262 128 C266 140 262 150 252 156 C258 166 254 178 240 180 L200 182 L190 205 Z" fill="#f3e6d2" stroke="#8a6a45" stroke-width="2"/>
    <path d="M150 120 C185 112 220 118 246 132 C228 150 196 156 160 150 Z" fill="#e8a39a" stroke="#b5655a" stroke-width="2"/>
    <path d="M150 80 C190 70 230 80 262 100" fill="none" stroke="#0f6e64" stroke-width="5" stroke-dasharray="7 5"/>
    <circle cx="244" cy="131" r="9" fill="#c0392b"/>
    <text x="210" y="175" font-size="13" fill="#7a2a20" text-anchor="middle">طرف اللسان مع اللثة العليا</text>
    <text x="180" y="66" font-size="13" fill="#0f6e64" text-anchor="middle">الخيشوم: مخرج الغنة</text></svg>`,
  'halq': `<svg viewBox="0 0 320 230" class="diag" role="img" aria-label="مراتب الحلق">
    <path d="M70 215 C50 160 55 90 100 55 C140 25 205 22 245 48 C265 62 272 84 264 104 L286 124 L264 132 C266 150 255 165 238 172 L180 178 L172 215 Z" fill="#f3e6d2" stroke="#8a6a45" stroke-width="2"/>
    <path d="M150 215 L150 120 C150 100 160 90 175 88" fill="none" stroke="#b5655a" stroke-width="10" stroke-linecap="round"/>
    <circle cx="150" cy="200" r="11" fill="#1e7b4f"/><text x="125" y="204" font-size="13" text-anchor="end" fill="#1e7b4f">أقصى الحلق: ء هـ (عليا)</text>
    <circle cx="150" cy="160" r="11" fill="#3b8f6a"/><text x="125" y="164" font-size="13" text-anchor="end" fill="#3b8f6a">وسط الحلق: ع ح (وسطى)</text>
    <circle cx="153" cy="118" r="11" fill="#6aa985"/><text x="125" y="114" font-size="13" text-anchor="end" fill="#3d7357">أدنى الحلق: غ خ (دنيا)</text>
    <circle cx="246" cy="128" r="8" fill="#c0392b"/><text x="255" y="160" font-size="12" fill="#7a2a20">مخرج النون</text></svg>`
};
