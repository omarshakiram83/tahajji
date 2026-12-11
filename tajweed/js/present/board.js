// محرك السبورة: قلم/تظليل/ممحاة/أشكال/نص/صور + صفحات + تراجع/إعادة + تصدير
// الإحداثيات محفوظة كنِسَب (0..1) من العرض والارتفاع حتى تظهر بنفس الشكل على أي شاشة
import { h } from '../core/ui.js';

export const COLORS = ['#1f2a2e', '#c0392b', '#1f6fb2', '#1e7b4f', '#b8862b', '#7d3c98', '#e67e22', '#ffffff'];
export const SIZES = [2, 4, 7, 12];

export class Board {
  constructor(host, { transparent = false, background = 'plain', aspect = null, onChange } = {}) {
    this.host = host; this.transparent = transparent; this.onChange = onChange || (() => {});
    this.aspect = aspect;
    this.pages = [{ bg: background, items: [] }];
    this.pageIndex = 0;
    this.tool = 'pen'; this.color = COLORS[1]; this.size = 4;
    this.undoStack = [[]]; this.redoStack = [[]];
    this.canvas = h('canvas.board-canvas');
    this.wrap = h('div.board' + (transparent ? '.transparent' : ''), this.canvas);
    host.append(this.wrap);
    this.ctx = this.canvas.getContext('2d');
    this.imgCache = new Map();
    this._bind();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.wrap);
    this.resize();
  }
  get page() { return this.pages[this.pageIndex]; }
  get items() { return this.page.items; }
  destroy() { this.ro.disconnect(); this.wrap.remove(); }

  resize() {
    const r = this.wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.W = Math.max(10, r.width); this.H = Math.max(10, r.height);
    this.canvas.width = this.W * dpr; this.canvas.height = this.H * dpr;
    this.canvas.style.width = this.W + 'px'; this.canvas.style.height = this.H + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redraw();
  }
  // ---- الأحداث ----
  _bind() {
    const c = this.canvas; let penActive = false;
    c.addEventListener('pointerdown', e => {
      if (e.pointerType === 'pen') penActive = true;
      if (e.pointerType === 'touch' && penActive) return; // تجاهل راحة اليد أثناء استخدام القلم
      if (e.button > 0) return;
      e.preventDefault(); c.setPointerCapture(e.pointerId);
      this._down(this._pt(e), e);
    });
    c.addEventListener('pointermove', e => { if (this.cur) { e.preventDefault(); const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; for (const ev of evs) this._move(this._pt(ev)); } });
    const up = e => { if (this.cur) { this._up(this._pt(e)); } };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  _pt(e) {
    const r = this.canvas.getBoundingClientRect();
    const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return [(e.clientX - r.left) / this.W, (e.clientY - r.top) / this.H, +p.toFixed(2)];
  }
  _down(p, e) {
    const t = this.tool;
    if (t === 'text') { this._textAt(p); return; }
    if (t === 'move') { const it = this._hit(p); if (it) this.cur = { move: it, start: p, orig: JSON.parse(JSON.stringify(it)) }; return; }
    if (t === 'eraser') { this.cur = { erase: true, removed: false }; this._eraseAt(p); return; }
    if (t === 'pen' || t === 'hl') {
      this.cur = { type: 'stroke', tool: t, color: this.color, size: t === 'hl' ? this.size * 4 : this.size, pts: [p] };
    } else {
      this.cur = { type: t, color: this.color, size: this.size, a: p, b: p };
    }
  }
  _move(p) {
    const c = this.cur; if (!c) return;
    if (c.erase) { this._eraseAt(p); return; }
    if (c.move) { const dx = p[0] - c.start[0], dy = p[1] - c.start[1]; this._translate(c.move, c.orig, dx, dy); this.redraw(); return; }
    if (c.type === 'stroke') { c.pts.push(p); this.redraw(c); }
    else { c.b = p; this.redraw(c); }
  }
  _up() {
    const c = this.cur; this.cur = null;
    if (!c) return;
    if (c.erase) { if (c.removed) this._commit(); return; }
    if (c.move) { this._commit(); return; }
    if (c.type === 'stroke' && c.pts.length === 1) c.pts.push([c.pts[0][0] + 0.0005, c.pts[0][1], c.pts[0][2]]);
    if (c.type !== 'stroke' && Math.hypot(c.a[0] - c.b[0], c.a[1] - c.b[1]) < 0.003) { this.redraw(); return; }
    this.items.push(c); this._commit();
  }
  _commit() {
    const i = this.pageIndex;
    this.undoStack[i] = this.undoStack[i] || []; this.undoStack[i].push(JSON.stringify(this.items));
    if (this.undoStack[i].length > 80) this.undoStack[i].shift();
    this.redoStack[i] = [];
    this.redraw(); this.onChange();
  }
  undo() {
    const i = this.pageIndex, st = this.undoStack[i] || [];
    if (st.length <= ((this.base || [])[i] || 0)) return;
    this.redoStack[i] = this.redoStack[i] || []; this.redoStack[i].push(st.pop());
    this.page.items = st.length ? JSON.parse(st[st.length - 1]) : [];
    this.redraw(); this.onChange();
  }
  redo() {
    const i = this.pageIndex, rs = this.redoStack[i] || [];
    if (!rs.length) return;
    const s = rs.pop(); (this.undoStack[i] = this.undoStack[i] || []).push(s);
    this.page.items = JSON.parse(s); this.redraw(); this.onChange();
  }
  clear() { if (!this.items.length) return; this.page.items = []; this._commit(); }
  // ---- الصفحات ----
  addPage() { this.pages.push({ bg: this.page.bg, items: [] }); this.pageIndex = this.pages.length - 1; this.redraw(); this.onChange(); }
  goPage(i) { if (i < 0 || i >= this.pages.length) return; this.pageIndex = i; this.redraw(); this.onChange(); }
  deletePage() { if (this.pages.length < 2) { this.clear(); return; } this.pages.splice(this.pageIndex, 1); (this.base || []).splice(this.pageIndex, 1); this.undoStack.splice(this.pageIndex, 1); this.redoStack.splice(this.pageIndex, 1); this.pageIndex = Math.max(0, this.pageIndex - 1); this.redraw(); this.onChange(); }
  setBackground(bg) { this.page.bg = bg; this.redraw(); this.onChange(); }
  // ---- الممحاة والتحديد ----
  _dist(p, it) {
    const P = [p[0] * this.W, p[1] * this.H];
    const seg = (a, b) => { const A = [a[0] * this.W, a[1] * this.H], B = [b[0] * this.W, b[1] * this.H]; const dx = B[0] - A[0], dy = B[1] - A[1]; const L = dx * dx + dy * dy || 1; let t = ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(P[0] - A[0] - t * dx, P[1] - A[1] - t * dy); };
    if (it.type === 'stroke') { let m = 1e9; for (let i = 1; i < it.pts.length; i++) m = Math.min(m, seg(it.pts[i - 1], it.pts[i])); return m - it.size / 2; }
    if (it.type === 'line' || it.type === 'arrow') return seg(it.a, it.b);
    const box = this._box(it); const x = P[0], y = P[1];
    if (it.type === 'text' || it.type === 'image') return (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) ? 0 : 1e9;
    // مستطيل/دائرة: القرب من الحواف
    const inside = x >= box[0] - 6 && x <= box[2] + 6 && y >= box[1] - 6 && y <= box[3] + 6;
    return inside ? Math.min(Math.abs(x - box[0]), Math.abs(x - box[2]), Math.abs(y - box[1]), Math.abs(y - box[3])) : 1e9;
  }
  _box(it) {
    if (it.type === 'text') { const fs = it.size * this.W; this.ctx.font = `${fs}px Amiri, Tajawal, serif`; const w = Math.max(...it.text.split('\n').map(l => this.ctx.measureText(l).width)); const lines = it.text.split('\n').length; return [it.x * this.W - w, it.y * this.H, it.x * this.W, it.y * this.H + fs * 1.4 * lines]; }
    if (it.type === 'image') return [it.x * this.W, it.y * this.H, (it.x + it.w) * this.W, it.y * this.H + it.w * this.W * it.ratio];
    const xs = [it.a[0], it.b[0]].map(v => v * this.W), ys = [it.a[1], it.b[1]].map(v => v * this.H);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  _eraseAt(p) {
    const before = this.items.length;
    this.page.items = this.items.filter(it => this._dist(p, it) > 10);
    if (this.items.length !== before) { this.cur.removed = true; this.redraw(); }
  }
  _hit(p) { for (let i = this.items.length - 1; i >= 0; i--) if (this._dist(p, this.items[i]) < 12) return this.items[i]; return null; }
  _translate(it, o, dx, dy) {
    if (it.type === 'stroke') it.pts = o.pts.map(q => [q[0] + dx, q[1] + dy, q[2]]);
    else if (it.a) { it.a = [o.a[0] + dx, o.a[1] + dy]; it.b = [o.b[0] + dx, o.b[1] + dy]; }
    else { it.x = o.x + dx; it.y = o.y + dy; }
  }
  // ---- النص والصور ----
  _textAt(p) {
    const ta = h('textarea.board-text-input', { rows: 2, placeholder: 'اكتب ثم اضغط خارج المربع', style: { left: (p[0] * this.W - 260) + 'px', top: (p[1] * this.H) + 'px', color: this.color, fontSize: Math.max(16, this.size * 5) + 'px' } });
    this.wrap.append(ta); setTimeout(() => ta.focus(), 10);
    const done = () => { const v = ta.value.trim(); ta.remove(); if (v) { this.items.push({ type: 'text', x: p[0], y: p[1], text: v, color: this.color, size: Math.max(16, this.size * 5) / this.W }); this._commit(); } };
    ta.addEventListener('blur', done); ta.addEventListener('keydown', e => { if (e.key === 'Escape') { ta.value = ''; ta.blur(); } e.stopPropagation(); });
  }
  addText(text, opts = {}) { this.items.push({ type: 'text', x: opts.x ?? 0.92, y: opts.y ?? 0.1, text, color: opts.color || this.color, size: (opts.px || 34) / this.W, font: opts.font }); this._commit(); }
  async addImageFile(file) {
    const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
    const img = await loadImg(url);
    const max = 1400, s = Math.min(1, max / Math.max(img.width, img.height));
    const cv = h('canvas', { width: Math.round(img.width * s), height: Math.round(img.height * s) });
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const src = cv.toDataURL('image/jpeg', 0.85);
    const ratio = cv.height / cv.width; const w = Math.min(0.5, 0.6 / ratio * (this.H / this.W));
    this.items.push({ type: 'image', src, x: 0.5 - w / 2, y: 0.15, w, ratio });
    this.tool = 'move'; this._commit();
  }
  // ---- الرسم ----
  redraw(live) {
    const ctx = this.ctx, W = this.W, H = this.H;
    ctx.clearRect(0, 0, W, H);
    if (!this.transparent) drawBg(ctx, W, H, this.page.bg);
    for (const it of this.items) this._draw(it);
    if (live) this._draw(live);
  }
  _draw(it) {
    const ctx = this.ctx, W = this.W, H = this.H;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = it.color;
    if (it.type === 'stroke') {
      if (it.tool === 'hl') { ctx.globalAlpha = 0.32; ctx.globalCompositeOperation = this.transparent ? 'source-over' : 'multiply'; }
      const pts = it.pts; ctx.lineWidth = it.size;
      if (it.tool === 'pen' && pts.some(p => p[2] !== 0.5)) {
        for (let i = 1; i < pts.length; i++) { ctx.beginPath(); ctx.lineWidth = it.size * (0.4 + pts[i][2] * 1.2); ctx.moveTo(pts[i - 1][0] * W, pts[i - 1][1] * H); ctx.lineTo(pts[i][0] * W, pts[i][1] * H); ctx.stroke(); }
      } else {
        ctx.beginPath(); ctx.moveTo(pts[0][0] * W, pts[0][1] * H);
        for (let i = 1; i < pts.length - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2 * W, my = (pts[i][1] + pts[i + 1][1]) / 2 * H; ctx.quadraticCurveTo(pts[i][0] * W, pts[i][1] * H, mx, my); }
        const l = pts[pts.length - 1]; ctx.lineTo(l[0] * W, l[1] * H); ctx.stroke();
      }
    } else if (it.type === 'line' || it.type === 'arrow') {
      ctx.lineWidth = it.size; const ax = it.a[0] * W, ay = it.a[1] * H, bx = it.b[0] * W, by = it.b[1] * H;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      if (it.type === 'arrow') { const ang = Math.atan2(by - ay, bx - ax), L = 12 + it.size * 3; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - L * Math.cos(ang - 0.45), by - L * Math.sin(ang - 0.45)); ctx.lineTo(bx - L * Math.cos(ang + 0.45), by - L * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill(); }
    } else if (it.type === 'rect') {
      ctx.lineWidth = it.size; const [x0, y0, x1, y1] = this._box(it); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    } else if (it.type === 'ellipse') {
      ctx.lineWidth = it.size; const [x0, y0, x1, y1] = this._box(it); ctx.beginPath(); ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (it.type === 'text') {
      const fs = it.size * W; ctx.font = `${fs}px ${it.font || 'Amiri, Tajawal, serif'}`; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.direction = 'rtl';
      it.text.split('\n').forEach((l, i) => ctx.fillText(l, it.x * W, it.y * H + i * fs * 1.4));
    } else if (it.type === 'image') {
      let img = this.imgCache.get(it.src);
      if (!img) { img = new Image(); img.onload = () => this.redraw(); img.src = it.src; this.imgCache.set(it.src, img); }
      if (img.complete && img.naturalWidth) ctx.drawImage(img, it.x * W, it.y * H, it.w * W, it.w * W * it.ratio);
    }
    ctx.restore();
  }
  // ---- الحفظ والتصدير ----
  toJSON() { return { v: 1, pages: this.pages }; }
  load(data) { if (!data || !data.pages) return; this.pages = data.pages; this.pageIndex = 0; this.undoStack = this.pages.map(p => [JSON.stringify(p.items)]); this.base = this.pages.map(() => 1); this.redoStack = this.pages.map(() => []); this.redraw(); }
  async pageImage(i, w = 1600) {
    const prevI = this.pageIndex, prev = { W: this.W, H: this.H, ctx: this.ctx };
    const ratio = this.H / this.W; const cv = h('canvas', { width: w, height: Math.round(w * ratio) });
    this.pageIndex = i; this.W = cv.width; this.H = cv.height; this.ctx = cv.getContext('2d');
    const imgs = this.pages[i].items.filter(x => x.type === 'image').map(x => loadImg(x.src).then(im => this.imgCache.set(x.src, im)));
    await Promise.all(imgs);
    const tr = this.transparent; this.transparent = false; this.redraw(); this.transparent = tr;
    Object.assign(this, prev); this.pageIndex = prevI; this.redraw();
    return cv;
  }
  async exportPNG(i = this.pageIndex) { const cv = await this.pageImage(i); return new Promise(r => cv.toBlob(r, 'image/png')); }
  async exportPDF() {
    const { jsPDF } = window.jspdf; const first = await this.pageImage(0, 1600);
    const pdf = new jsPDF({ orientation: first.width > first.height ? 'landscape' : 'portrait', unit: 'px', format: [first.width, first.height] });
    for (let i = 0; i < this.pages.length; i++) {
      const cv = i === 0 ? first : await this.pageImage(i, 1600);
      if (i) pdf.addPage([cv.width, cv.height], cv.width > cv.height ? 'landscape' : 'portrait');
      pdf.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, cv.width, cv.height);
    }
    return pdf.output('blob');
  }
}
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
function drawBg(ctx, W, H, bg) {
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  if (bg === 'lines' || bg === 'grid') {
    const step = Math.max(24, W / 40); ctx.strokeStyle = bg === 'grid' ? '#dfe7ec' : '#cfdfe8'; ctx.lineWidth = 1;
    for (let y = step; y < H; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    if (bg === 'grid') for (let x = step; x < W; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    if (bg === 'lines') { ctx.strokeStyle = '#f0b9b1'; ctx.beginPath(); ctx.moveTo(W - step * 2, 0); ctx.lineTo(W - step * 2, H); ctx.stroke(); }
  }
}

// شريط الأدوات
export function boardToolbar(board, { onClose, onSave, onDownload, pages = true, compact = false, extra = [] } = {}) {
  const btn = (label, title, fn, cls = '') => h('button.tb-btn' + cls, { type: 'button', title, 'aria-label': title, onclick: e => { e.stopPropagation(); fn(e); sync(); } }, label);
  const toolBtn = (t, label, title) => { const b = btn(label, title, () => { board.tool = t; }); b.dataset.tool = t; return b; };
  const tools = [toolBtn('pen', '✎', 'قلم'), toolBtn('hl', '▮', 'قلم التظليل'), toolBtn('eraser', '⌫', 'ممحاة'), toolBtn('line', '╱', 'خط'), toolBtn('arrow', '➜', 'سهم'), toolBtn('rect', '▭', 'مستطيل'), toolBtn('ellipse', '◯', 'دائرة'), toolBtn('text', 'T', 'نص'), toolBtn('move', '✥', 'تحريك')];
  const colors = COLORS.map(c => { const b = h('button.tb-color', { type: 'button', title: 'لون', style: { background: c }, onclick: e => { e.stopPropagation(); board.color = c; if (board.tool === 'eraser' || board.tool === 'move') board.tool = 'pen'; sync(); } }); b.dataset.color = c; return b; });
  const sizes = SIZES.map(s => { const b = h('button.tb-size', { type: 'button', title: 'السماكة', onclick: e => { e.stopPropagation(); board.size = s; sync(); } }, h('i', { style: { width: s + 4 + 'px', height: s + 4 + 'px' } })); b.dataset.size = s; return b; });
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { if (file.files[0]) await board.addImageFile(file.files[0]); file.value = ''; sync(); } });
  const pageLabel = h('span.tb-page');
  const bgSel = h('select.tb-select', { title: 'الخلفية', onchange: e => board.setBackground(e.target.value) }, h('option', { value: 'plain' }, 'بيضاء'), h('option', { value: 'lines' }, 'مسطرة'), h('option', { value: 'grid' }, 'مربعات'));
  const bar = h('div.board-toolbar' + (compact ? '.compact' : ''), { onpointerdown: e => e.stopPropagation() },
    h('div.tb-group', tools), h('div.tb-group', colors), h('div.tb-group', sizes),
    h('div.tb-group', btn('↶', 'تراجع', () => board.undo()), btn('↷', 'إعادة', () => board.redo()), btn('🗑', 'مسح الكل', () => board.clear()), btn('🖼', 'إدراج صورة', () => file.click()), file),
    pages ? h('div.tb-group', bgSel, btn('‹', 'الصفحة السابقة', () => board.goPage(board.pageIndex - 1)), pageLabel, btn('›', 'الصفحة التالية', () => board.goPage(board.pageIndex + 1)), btn('＋', 'صفحة جديدة', () => board.addPage()), btn('✕', 'حذف الصفحة', () => board.deletePage())) : null,
    h('div.tb-group', extra, onSave ? btn('💾', 'حفظ', onSave, '.accent') : null, onDownload ? btn('⬇', 'تنزيل', onDownload) : null, onClose ? btn('✕ إغلاق', 'إغلاق', onClose, '.close') : null));
  function sync() {
    bar.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === board.tool));
    bar.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('on', b.dataset.color === board.color));
    bar.querySelectorAll('[data-size]').forEach(b => b.classList.toggle('on', +b.dataset.size === board.size));
    pageLabel.textContent = `${board.pageIndex + 1} / ${board.pages.length}`;
    bgSel.value = board.page.bg || 'plain';
  }
  const prev = board.onChange; board.onChange = () => { prev(); sync(); };
  sync();
  return bar;
}
