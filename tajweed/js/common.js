// صفحات مشتركة: الإشعارات، السبورات المشتركة، صفحة الإعداد الأولي
import { h, toast, errToast, fdt, ago, empty, loading } from './core/ui.js';
import { sb, q, state, refreshUnread, signedUrl, download, onState } from './core/sb.js';

const KIND_IC = { submitted: '📥', resubmitted: '🔁', quiz_done: '✅', recording: '🎙', new_assignment: '📝', due_soon: '⏰', graded: '🏅', returned: '↩', feedback: '💬', reviewed: '👂', redo: '🔁', lesson_open: '🔓', chat: '💬' };
export async function notifications(main) {
  const list = h('div.list');
  const markAll = h('button.btn', { type: 'button', onclick: async () => { await sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).eq('user_id', state.profile.id); await refreshUnread(); load(); } }, '✓ تعليم الكل كمقروء');
  main.replaceChildren(h('div.page-head', h('h1', 'الإشعارات'), markAll), list);
  async function load() {
    loading(list);
    const rows = await q(sb.from('notifications').select('*').eq('user_id', state.profile.id).order('created_at', { ascending: false }).limit(100));
    if (!rows.length) return list.replaceChildren(empty('لا توجد إشعارات بعد'));
    list.replaceChildren(...rows.map(n => h('a.notif' + (n.read_at ? '' : '.unread'), { href: n.link || '#', onclick: async () => { if (!n.read_at) { await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id); refreshUnread(); } } },
      h('span.notif-ic', KIND_IC[n.kind] || '🔔'), h('div', h('b', n.title), n.body ? h('p', n.body) : null, h('small', ago(n.created_at) + ' • ' + fdt(n.created_at))))));
  }
  const off = onState(t => { if (t === 'notification') load(); });
  window.addEventListener('hashchange', off, { once: true });
  await load();
}

export async function sharedBoards(main) {
  const grid = h('div.cards-grid');
  main.replaceChildren(h('div.page-head', h('h1', 'السبورات المشتركة'), h('p.muted', 'السبورات التي شاركها المعلم بعد الحصص')), grid);
  loading(grid);
  const rows = await q(sb.from('boards').select('*').eq('shared', true).order('updated_at', { ascending: false }));
  if (!rows.length) return grid.replaceChildren(empty('لم يشارك المعلم أي سبورة بعد'));
  grid.replaceChildren(...rows.map(b => {
    const img = h('img.thumb', { alt: b.title, loading: 'lazy' });
    if (b.thumb_path) signedUrl('boards', b.thumb_path).then(u => img.src = u).catch(() => {});
    return h('div.card.board-card', img, h('b', b.title), h('small', fdt(b.updated_at) + ' • ' + b.pages + ' صفحة'),
      h('button.btn.sm', { type: 'button', onclick: () => viewBoard(b) }, '👁 عرض'));
  }));
}
export async function viewBoard(b) {
  try {
    const data = JSON.parse(await (await download('boards', b.data_path)).text());
    const { Board } = await import('./present/board.js');
    const host = h('div.board-host.readonly');
    const pageLbl = h('span');
    const wrap = h('div.board-full.view', host, h('div.board-toolbar', h('div.tb-group',
      h('button.tb-btn', { type: 'button', onclick: () => { bd.goPage(bd.pageIndex - 1); upd(); } }, '‹'), pageLbl, h('button.tb-btn', { type: 'button', onclick: () => { bd.goPage(bd.pageIndex + 1); upd(); } }, '›'),
      h('button.tb-btn', { type: 'button', onclick: async () => { const { saveBlob } = await import('./present/presenter.js'); saveBlob(await bd.exportPDF(), b.title + '.pdf'); } }, '⬇ PDF'),
      h('button.tb-btn.close', { type: 'button', onclick: () => wrap.remove() }, '✕ إغلاق'))));
    document.body.append(wrap);
    const bd = new Board(host, {}); bd.load(data); bd.tool = 'none';
    host.style.pointerEvents = 'none';
    const upd = () => pageLbl.textContent = `${bd.pageIndex + 1} / ${bd.pages.length}`; upd();
  } catch (e) { errToast(e); }
}

export function setupNeeded(root) {
  root.replaceChildren(h('div.auth-page', h('div.auth-card.wide',
    h('div.logo', 'تـ'), h('h1', 'منصة تجويد 1 — الإعداد الأولي'),
    h('p', 'لم يتم ربط المنصة بقاعدة البيانات بعد. افتح الملف ', h('code', 'config.js'), ' وضع فيه رابط مشروع Supabase والمفتاح العام (anon / publishable key)، ثم أعد تحميل الصفحة.'),
    h('p.muted', 'الخطوات التفصيلية موجودة في ملف دليل الإعداد المرفق مع المنصة.'))));
}
