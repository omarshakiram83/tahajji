import { h, toast, errToast } from '../core/ui.js';
import { sb, q, rpc, state, loadProfile } from '../core/sb.js';
import { doSignOut } from '../app.js';

export async function settings(main) {
  const name = h('input.input', { value: state.profile.full_name });
  const p1 = h('input.input', { type: 'password', dir: 'ltr', autocomplete: 'new-password' }), p2 = h('input.input', { type: 'password', dir: 'ltr', autocomplete: 'new-password' });
  const email = state.session?.user?.email || '';
  main.replaceChildren(h('h1', 'الإعدادات'),
    h('section.panel', h('h2', 'بيانات المعلم'), h('label.field', h('span', 'الاسم الظاهر'), name), h('p.muted', 'البريد المستخدم للدخول والاستعادة: ', h('b', { dir: 'ltr' }, email)),
      h('button.btn.primary', { type: 'button', onclick: async () => { try { await q(sb.from('profiles').update({ full_name: name.value.trim() }).eq('id', state.profile.id)); await loadProfile(); toast('تم الحفظ ✓'); } catch (e) { errToast(e); } } }, 'حفظ')),
    h('section.panel', h('h2', 'تغيير كلمة المرور'), h('label.field', h('span', 'كلمة المرور الجديدة (8 أحرف على الأقل)'), p1), h('label.field', h('span', 'تأكيدها'), p2),
      h('button.btn.primary', { type: 'button', onclick: async () => {
        if (p1.value.length < 8) return toast('8 أحرف على الأقل', 'warn'); if (p1.value !== p2.value) return toast('غير متطابقتين', 'warn');
        try { const { error } = await sb.auth.updateUser({ password: p1.value }); if (error) throw error; await rpc('password_changed'); p1.value = p2.value = ''; toast('تم تغيير كلمة المرور ✓'); } catch (e) { errToast(e); }
      } }, 'تغيير')),
    h('section.panel', h('h2', 'استعادة كلمة المرور'), h('ul.muted',
      h('li', 'من شاشة الدخول: «نسيت كلمة المرور؟» يصلك رابط على بريدك.'),
      h('li', 'من إدارة المشروع (Supabase): Authentication ← Users ← اختر حسابك ← Send password recovery.'),
      h('li', 'أو من SQL Editor: ', h('code', { dir: 'ltr' }, "select admin_reset_teacher_password('بريدك', 'كلمة-مؤقتة');"), ' ثم تُطلب منك كلمة جديدة عند الدخول.'))),
    h('section.panel', h('h2', 'تسجيل الخروج'), h('p.muted', 'سجّل الخروج إذا كنت تستخدم جهازًا مشتركًا أو تريد الدخول بحساب آخر.'), h('button.btn.danger-ghost', { type: 'button', onclick: doSignOut }, '⎋ تسجيل الخروج')),
    h('section.panel', h('h2', 'حول المنصة'), h('p.muted', 'نصوص الآيات بالرسم العثماني من موسوعة القرآن الكريم (QuranEnc) عبر مشروع quran-json (رخصة CC BY-SA 4.0). محتوى الدروس من منهج دبلوم تجويد – المستوى الأول (معهد الداني للقراءات والتجويد). الإيضاحات المكملة مميزة بعلامة «إيضاح مكمّل».')));
}
