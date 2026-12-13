// أدوات الواجهة العامة
export function h(tag, attrs, ...children) {
  const m = tag.match(/^([a-z0-9-]+)?((?:[.#][^.#]+)*)$/i);
  const el = document.createElement(m[1] || 'div');
  (m[2].match(/[.#][^.#]+/g) || []).forEach(p => p[0] === '.' ? el.classList.add(p.slice(1)) : (el.id = p.slice(1)));
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function icon(name) {
  const s = h('span.ic', { 'aria-hidden': 'true' }); s.textContent = ICONS[name] || '•'; return s;
}
const ICONS = { chat: '💬', home: '⌂', users: '👥', book: '📖', tasks: '📝', mic: '🎙', bell: '🔔', chart: '📊', bank: '🗂', board: '🖊', cal: '📅', gear: '⚙', out: '⎋', play: '▶', pause: '⏸', stop: '⏹', plus: '＋', edit: '✎', del: '🗑', check: '✓', x: '✕', up: '▲', down: '▼', full: '⛶', star: '★', card: '🃏', clip: '📎', print: '🖨', send: '➤', eye: '👁', back: '→', next: '←', timer: '⏱', note: '💬' };

let toastBox;
export function toast(msg, type = 'ok', ms = 3200) {
  if (!toastBox) { toastBox = h('div.toasts', { role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = h('div.toast.' + type, msg);
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
}
export function errToast(e) { console.error(e); toast(arabicError(e), 'err', 5000); }
export function arabicError(e) {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'بيانات الدخول غير صحيحة';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'تعذر الاتصال بالخادم. تحقق من الإنترنت.';
  if (/Password should be at least/i.test(m)) return 'كلمة المرور يجب أن تكون 6 أحرف على الأقل';
  if (/same.*password|different from the old/i.test(m)) return 'اختر كلمة مرور مختلفة عن السابقة';
  if (/rate limit/i.test(m)) return 'محاولات كثيرة، انتظر قليلًا ثم أعد المحاولة';
  if (/JWT|not authenticated/i.test(m)) return 'انتهت الجلسة، سجّل الدخول من جديد';
  return m;
}

export function modal(title, body, { actions = [], wide = false, onClose } = {}) {
  const close = () => { if (!wrap.isConnected) return; wrap.remove(); document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close); onClose && onClose(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  const foot = h('div.modal-foot', actions.map(a => h('button.btn' + (a.cls ? '.' + a.cls : ''), {
    type: 'button', onclick: async () => { if (a.onClick) { const r = await a.onClick(close); if (r === false) return; } close(); }
  }, a.label)));
  const box = h('div.modal' + (wide ? '.wide' : ''), { role: 'dialog', 'aria-modal': 'true' },
    h('div.modal-head', h('h3', title), h('button.icon-btn', { type: 'button', 'aria-label': 'إغلاق', onclick: close }, '✕')),
    h('div.modal-body', body), actions.length ? foot : null);
  const wrap = h('div.modal-wrap', { onclick: e => { if (e.target === wrap) close(); } }, box);
  document.body.append(wrap); document.addEventListener('keydown', onKey); window.addEventListener('hashchange', close);
  setTimeout(() => { const f = box.querySelector('input,textarea,select'); f && f.focus(); }, 30);
  return { close, box };
}
export function confirmDialog(msg, { okLabel = 'تأكيد', danger = false } = {}) {
  return new Promise(res => {
    modal('تأكيد', h('p', msg), {
      actions: [{ label: okLabel, cls: danger ? 'danger' : 'primary', onClick: () => res(true) }, { label: 'إلغاء', onClick: () => res(false) }],
      onClose: () => res(false)
    });
  });
}
export function promptDialog(title, { label = '', value = '', type = 'text', placeholder = '' } = {}) {
  return new Promise(res => {
    const inp = h('input.input', { type, value, placeholder });
    let done = false;
    const m = modal(title, h('label.field', h('span', label), inp), {
      actions: [{ label: 'حفظ', cls: 'primary', onClick: () => { done = true; res(inp.value); } }, { label: 'إلغاء', onClick: () => { done = true; res(null); } }],
      onClose: () => { if (!done) res(null); }
    });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { done = true; res(inp.value); m.close(); } });
  });
}

const fmtDT = new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' });
const fmtD = new Intl.DateTimeFormat('ar', { dateStyle: 'medium' });
export const fdt = d => d ? fmtDT.format(new Date(d)) : '—';
export const fd = d => d ? fmtD.format(new Date(d)) : '—';
export function ago(d) {
  if (!d) return '—';
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return 'الآن';
  if (s < 3600) return `قبل ${Math.round(s / 60)} دقيقة`;
  if (s < 86400) return `قبل ${Math.round(s / 3600)} ساعة`;
  return `قبل ${Math.round(s / 86400)} يوم`;
}
export function toLocalInput(d) { if (!d) return ''; const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); }
export const fmtTime = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function loading(el, text = 'جارٍ التحميل…') { el.replaceChildren(h('div.loading', h('span.spinner'), text)); }
export function empty(text) { return h('div.empty', text); }
export function debounce(fn, ms = 600) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function shuffle(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export const KIND_LABEL = { homework: 'واجب', quiz: 'اختبار', review: 'مراجعة', recitation: 'تلاوة' };
export const TYPE_LABEL = { mcq: 'اختيار من متعدد', tf: 'صح أو خطأ', fill: 'إكمال الفراغ', define: 'كتابة تعريف', match: 'توصيل', order: 'ترتيب', extract: 'استخراج الحكم', essay: 'إجابة مفتوحة', audio: 'تسجيل صوتي', file: 'إرفاق ملف' };
export const STATUS_LABEL = { draft: 'لم يُسلَّم', submitted: 'بانتظار التصحيح', returned: 'أُعيد للتصحيح', graded: 'مُصحَّح' };
export const AUTO_TYPES = ['mcq', 'tf', 'fill', 'match', 'order', 'extract'];

export function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
export function ring(percent, label) {
  const p = Math.max(0, Math.min(100, percent || 0));
  return h('div.ring', { style: { '--p': p } }, h('div.ring-in', h('b', p + '%'), label ? h('small', label) : null));
}
