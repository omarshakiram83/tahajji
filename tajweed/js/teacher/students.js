import { h, toast, errToast, modal, confirmDialog, ago, empty } from '../core/ui.js';
import { sb, q, rpc } from '../core/sb.js';

export async function students(main) {
  const list = h('div.list');
  main.replaceChildren(h('div.page-head', h('h1', 'الطلاب'), h('button.btn.primary', { type: 'button', onclick: () => edit() }, '＋ إضافة طالب')),
    h('p.muted', 'كل طالب يدخل باختيار اسمه ثم كتابة رمزه الشخصي (4 أرقام أو أكثر). لا يرى الطالب إلا بياناته.'), list);
  async function load() {
    const rows = await q(sb.from('profiles').select('*').eq('role', 'student').order('full_name'));
    list.replaceChildren(...(rows.length ? rows.map(s => h('div.row-card',
      h('span.avatar', s.full_name.slice(0, 1)),
      h('div.grow', h('b', s.full_name), h('small', (s.active ? '🟢 نشط' : '⏸ موقوف') + ' • ' + (s.last_seen_at ? 'آخر دخول ' + ago(s.last_seen_at) : 'لم يدخل بعد')), s.notes ? h('small.muted', s.notes) : null),
      h('div.row-actions',
        h('a.btn.sm', { href: '#/t/student/' + s.id }, '📊 المتابعة'),
        h('button.btn.sm', { type: 'button', onclick: () => edit(s) }, '✎ تعديل'),
        h('button.btn.sm', { type: 'button', onclick: () => resetPin(s) }, '🔑 تغيير الرمز'),
        h('button.btn.sm.danger-ghost', { type: 'button', onclick: () => del(s) }, '🗑 حذف')))) : [empty('لا يوجد طلاب بعد. أضف الطالب عامر للبدء.')]));
  }
  function edit(s) {
    const name = h('input.input', { value: s ? s.full_name : '', placeholder: 'اسم الطالب' });
    const pin = h('input.input', { type: 'text', inputmode: 'numeric', dir: 'ltr', placeholder: 'مثال: 4821', value: s ? '' : String(Math.floor(1000 + Math.random() * 9000)) });
    const notes = h('textarea.input', { rows: 2, placeholder: 'ملاحظات خاصة بالمعلم (اختياري)' }, s ? s.notes || '' : '');
    const active = h('input', { type: 'checkbox', checked: s ? s.active : true });
    modal(s ? 'تعديل بيانات الطالب' : 'إضافة طالب', h('div.form', h('label.field', h('span', 'الاسم'), name),
      s ? null : h('label.field', h('span', 'الرمز الشخصي للدخول'), pin, h('small.muted', 'احتفظ به وأرسله للطالب؛ لا يمكن عرضه لاحقًا (يمكن تغييره).')),
      h('label.field', h('span', 'ملاحظات'), notes), s ? h('label.check', active, ' الحساب نشط (إلغاء التحديد يوقف دخول الطالب)') : null), {
      actions: [{ label: 'حفظ', cls: 'primary', onClick: async () => {
        try {
          if (s) await q(sb.from('profiles').update({ full_name: name.value.trim(), notes: notes.value.trim() || null, active: active.checked }).eq('id', s.id));
          else { await rpc('admin_create_student', { p_name: name.value.trim(), p_pin: pin.value.trim(), p_notes: notes.value.trim() || null }); modal('تمت الإضافة ✓', h('div', h('p', 'بيانات دخول الطالب:'), h('p.big', 'الاسم: ' + name.value.trim()), h('p.big', { dir: 'ltr' }, 'الرمز: ' + pin.value.trim()), h('p.muted', 'يدخل الطالب من «بوابة الطالب» ويختار اسمه ثم يكتب الرمز.'))); }
          toast('تم الحفظ ✓'); load();
        } catch (e) { errToast(e); return false; }
      } }, { label: 'إلغاء' }]
    });
  }
  function resetPin(s) {
    const pin = h('input.input', { type: 'text', inputmode: 'numeric', dir: 'ltr', value: String(Math.floor(1000 + Math.random() * 9000)) });
    modal('تغيير رمز ' + s.full_name, h('label.field', h('span', 'الرمز الجديد'), pin), { actions: [{ label: 'حفظ', cls: 'primary', onClick: async () => {
      try { await rpc('admin_set_student_pin', { p_student: s.id, p_pin: pin.value.trim() }); toast('تم تغيير الرمز إلى ' + pin.value.trim(), 'ok', 8000); } catch (e) { errToast(e); return false; }
    } }, { label: 'إلغاء' }] });
  }
  async function del(s) {
    if (!await confirmDialog(`حذف الطالب «${s.full_name}» نهائيًا مع كل واجباته وتسجيلاته ودرجاته؟ لا يمكن التراجع.`, { okLabel: 'حذف نهائي', danger: true })) return;
    try { await purgeFiles(s.id); await rpc('admin_delete_student', { p_student: s.id }); toast('تم الحذف'); load(); } catch (e) { errToast(e); }
  }
  await load();
}

// حذف ملفات الطالب (التسجيلات والمرفقات والردود الصوتية) من التخزين قبل حذف الحساب
async function purgeFiles(sid) {
  for (const bucket of ['recordings', 'attachments']) {
    for (const dir of [sid, sid + '/replies']) {
      const { data } = await sb.storage.from(bucket).list(dir, { limit: 1000 });
      const files = (data || []).filter(f => f.id).map(f => dir + '/' + f.name);
      if (files.length) await sb.storage.from(bucket).remove(files);
    }
  }
}
