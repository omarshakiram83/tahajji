import { h, toast, errToast, fdt, empty, confirmDialog, modal } from '../core/ui.js';
import { sb, q, signedUrl, download, upload, uid } from '../core/sb.js';
import { Board, boardToolbar } from '../present/board.js';
import { saveBlob } from '../present/presenter.js';

export async function boards(main) {
  const grid = h('div.cards-grid');
  main.replaceChildren(h('div.page-head', h('h1', 'السبورات المحفوظة'), h('button.btn.primary', { type: 'button', onclick: () => openEditor(null) }, '＋ سبورة جديدة')),
    h('p.muted', 'السبورات التي حفظتها أثناء الحصص. فعّل «مشاركة» لتظهر للطلاب في صفحتهم.'), grid);
  async function load() {
    const rows = await q(sb.from('boards').select('*, lessons(title)').order('updated_at', { ascending: false }));
    grid.replaceChildren(...(rows.length ? rows.map(b => {
      const img = h('img.thumb', { alt: b.title, loading: 'lazy' }); if (b.thumb_path) signedUrl('boards', b.thumb_path).then(u => img.src = u).catch(() => {});
      return h('div.card.board-card', img, h('b', b.title), h('small', (b.lessons?.title ? b.lessons.title + ' • ' : '') + fdt(b.updated_at) + ' • ' + b.pages + ' صفحة'),
        h('label.check', h('input', { type: 'checkbox', checked: b.shared, onchange: async e => { await q(sb.from('boards').update({ shared: e.target.checked }).eq('id', b.id)); toast(e.target.checked ? 'أصبحت ظاهرة للطلاب' : 'أُخفيت عن الطلاب'); } }), ' مشاركة مع الطلاب'),
        h('div.row-actions', h('button.btn.sm', { type: 'button', onclick: () => openEditor(b) }, '✎ فتح'),
          h('button.btn.sm', { type: 'button', onclick: async () => { const bd = await loadInto(b); saveBlob(await bd.exportPDF(), b.title + '.pdf'); bd.destroy(); } }, '⬇ PDF'),
          h('button.btn.sm.danger-ghost', { type: 'button', onclick: async () => { if (!await confirmDialog('حذف السبورة؟', { danger: true })) return; await sb.storage.from('boards').remove([b.data_path, b.thumb_path].filter(Boolean)); await q(sb.from('boards').delete().eq('id', b.id)); load(); } }, '🗑')));
    }) : [empty('لا توجد سبورات محفوظة. احفظ السبورة من وضع الحصة بزر 💾')]));
  }
  async function loadInto(b) {
    const host = h('div', { style: { position: 'fixed', left: '-9999px', width: '1600px', height: '1000px' } }); document.body.append(host);
    const bd = new Board(host, {}); bd.load(JSON.parse(await (await download('boards', b.data_path)).text()));
    const d = bd.destroy.bind(bd); bd.destroy = () => { d(); host.remove(); };
    return bd;
  }
  async function openEditor(b) {
    const wrap = h('div.board-full'); const host = h('div.board-host'); wrap.append(host); document.body.append(wrap);
    const bd = new Board(host, {}); let id = b ? b.id : null, title = b ? b.title : 'سبورة ' + new Date().toLocaleDateString('ar');
    if (b) try { bd.load(JSON.parse(await (await download('boards', b.data_path)).text())); } catch (e) { errToast(e); }
    const bar = boardToolbar(bd, {
      onClose: () => { bd.destroy(); wrap.remove(); load(); },
      onSave: async () => { try { id = id || uid(); await upload('boards', `${id}/data.json`, new Blob([JSON.stringify(bd.toJSON())], { type: 'application/json' })); await upload('boards', `${id}/thumb.png`, await bd.exportPNG(0), 'image/png');
        await q(sb.from('boards').upsert({ id, title, pages: bd.pages.length, data_path: `${id}/data.json`, thumb_path: `${id}/thumb.png`, updated_at: new Date().toISOString() })); toast('تم الحفظ ✓'); } catch (e) { errToast(e); } },
      onDownload: async () => saveBlob(await bd.exportPDF(), title + '.pdf') });
    wrap.append(bar);
  }
  await load();
}
