// صفحات الدخول: الاختيار، دخول المعلم، دخول الطالب، الاستعادة، تغيير كلمة المرور
import { h, toast, errToast, arabicError } from './core/ui.js';
import { sb, rpc, loadProfile, CONFIG } from './core/sb.js';

const TEACHER = 'عمر محمد سعدي';
function brand() {
  return h('div.auth-brand', h('div.logo', 'تـ'), h('h1', 'منصة تجويد 1'), h('p', 'بإشراف المعلم: ' + TEACHER), h('p.muted', 'رواية حفص عن عاصم من طريق الشاطبية'));
}
export function landing(root) {
  root.replaceChildren(h('div.auth-page', h('div.auth-card.wide', brand(),
    h('div.portal-choice',
      h('a.portal', { href: '#/login/teacher' }, h('span.portal-ic', '👳'), h('b', 'بوابة المعلم'), h('small', 'إدارة الدروس والطلاب والواجبات')),
      h('a.portal', { href: '#/login/student' }, h('span.portal-ic', '📖'), h('b', 'بوابة الطالب'), h('small', 'دروسي وواجباتي وتسجيلاتي'))),
    h('p.ayah-foot', { html: '﴿<span class="qf">وَرَتِّلِ ٱلۡقُرۡءَانَ تَرۡتِيلًا</span>﴾' }), h('small.app-ver.land', 'الإصدار ' + (window.TAJWEED_VERSION || '')))));
}

export function teacherLogin(root, go) {
  // الدخول باسم المعلم (أو بالبريد)؛ الاسم يُحوَّل إلى البريد المسجّل في الخادم
  const user = h('input.input', { autocomplete: 'username', placeholder: 'الاسم أو البريد الإلكتروني', value: localStorage.getItem('tajweed-tuser') || TEACHER });
  const pass = h('input.input', { type: 'password', autocomplete: 'current-password', placeholder: 'كلمة المرور', dir: 'ltr' });
  const btn = h('button.btn.primary.block', { type: 'submit' }, 'دخول');
  const form = h('form.form', { onsubmit: async e => {
    e.preventDefault(); btn.disabled = true;
    try {
      let email = user.value.trim();
      if (!email.includes('@')) { email = await rpc('teacher_login_email', { p_name: email }); if (!email) throw new Error('الاسم غير مسجّل كمعلم'); }
      const { error } = await sb.auth.signInWithPassword({ email, password: pass.value });
      if (error) throw error;
      const p = await loadProfile();
      if (!p || p.role !== 'teacher') { await sb.auth.signOut(); throw new Error('هذا الحساب ليس حساب معلم'); }
      localStorage.setItem('tajweed-tuser', user.value.trim());
      go(p.must_change_password ? '#/change-password' : '#/t');
    } catch (err) { errToast(err); } finally { btn.disabled = false; }
  } }, h('label.field', h('span', 'اسم المستخدم'), user), h('label.field', h('span', 'كلمة المرور'), pass), btn,
    h('a.link', { href: '#/forgot' }, 'نسيت كلمة المرور؟'));
  root.replaceChildren(h('div.auth-page', h('div.auth-card', brand(), h('h2', 'بوابة المعلم'), form, h('a.link.back', { href: '#/' }, '→ رجوع'))));
}

export async function studentLogin(root, go) {
  const list = h('div.name-grid', h('div.loading', h('span.spinner'), 'جارٍ التحميل…'));
  const card = h('div.auth-card', brand(), h('h2', 'بوابة الطالب'), h('p.muted', 'اختر اسمك'), list, h('a.link.back', { href: '#/' }, '→ رجوع'));
  root.replaceChildren(h('div.auth-page', card));
  let roster = [];
  try { roster = (await rpc('public_roster')).filter(r => r.role === 'student'); }
  catch (e) { list.replaceChildren(h('p.err', arabicError(e))); return; }
  if (!roster.length) { list.replaceChildren(h('p.muted', 'لا يوجد طلاب بعد. يضيفهم المعلم من لوحته.')); return; }
  list.replaceChildren(...roster.map(s => h('button.name-btn', { type: 'button', onclick: () => pin(s) }, h('span.avatar', s.full_name.slice(0, 1)), s.full_name)));

  function pin(s) {
    let code = '';
    const dots = h('div.pin-dots');
    const input = h('input.input.pin-input', { type: 'password', inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: 'الرمز الشخصي', dir: 'ltr', oninput: e => { code = e.target.value; draw(); } });
    const draw = () => dots.replaceChildren(...Array.from({ length: Math.max(4, code.length) }, (_, i) => h('i' + (i < code.length ? '.on' : ''))));
    const press = k => { code = k === '⌫' ? code.slice(0, -1) : (code + k).slice(0, 12); input.value = code; draw(); };
    const pad = h('div.pinpad', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map(k => h('button.pin-key' + (k === '✓' ? '.ok' : ''), { type: 'button', onclick: () => k === '✓' ? submit() : press(k) }, k)));
    async function submit() {
      if (code.length < 4) return toast('أدخل رمزك (4 أرقام على الأقل)', 'warn');
      try {
        const em = await rpc('student_email', { p_id: s.id });
        const { error } = await sb.auth.signInWithPassword({ email: em, password: code });
        if (error) throw error;
        await loadProfile(); go('#/s');
      } catch (e) { code = ''; input.value = ''; draw(); toast(/Invalid/.test(e.message) ? 'الرمز غير صحيح' : arabicError(e), 'err'); }
    }
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    draw();
    card.replaceChildren(brand(), h('h2', 'أهلًا ' + s.full_name), h('p.muted', 'أدخل رمزك الشخصي'), dots, input, pad, h('a.link.back', { href: '#/login/student', onclick: e => { e.preventDefault(); studentLogin(root, go); } }, '→ ليس أنا'));
    setTimeout(() => input.focus(), 50);
  }
}

export function forgot(root) {
  const email = h('input.input', { type: 'email', dir: 'ltr', placeholder: 'البريد الإلكتروني', value: localStorage.getItem('tajweed-temail') || '' });
  const form = h('form.form', { onsubmit: async e => {
    e.preventDefault();
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + location.pathname });
      if (error) throw error;
      form.replaceChildren(h('p.ok-box', 'إذا كان البريد مسجلًا فستصلك رسالة فيها رابط لتعيين كلمة مرور جديدة. افتح الرابط من نفس الجهاز.'));
    } catch (err) { errToast(err); }
  } }, h('label.field', h('span', 'بريد المعلم'), email), h('button.btn.primary.block', { type: 'submit' }, 'إرسال رابط الاستعادة'),
    h('p.muted.small', 'الطلاب: إذا نسيت رمزك اطلب من المعلم إعادة تعيينه.'));
  root.replaceChildren(h('div.auth-page', h('div.auth-card', brand(), h('h2', 'استعادة كلمة المرور'), form, h('a.link.back', { href: '#/login/teacher' }, '→ رجوع'))));
}

export function changePassword(root, go, { recovery = false } = {}) {
  const p1 = h('input.input', { type: 'password', autocomplete: 'new-password', dir: 'ltr', placeholder: '8 أحرف على الأقل' });
  const p2 = h('input.input', { type: 'password', autocomplete: 'new-password', dir: 'ltr', placeholder: 'أعد كتابتها' });
  const form = h('form.form', { onsubmit: async e => {
    e.preventDefault();
    if (p1.value.length < 8) return toast('كلمة المرور يجب أن تكون 8 أحرف على الأقل', 'warn');
    if (p1.value !== p2.value) return toast('كلمتا المرور غير متطابقتين', 'warn');
    if (/^1234/.test(p1.value)) return toast('اختر كلمة مرور أقوى', 'warn');
    try {
      const { error } = await sb.auth.updateUser({ password: p1.value });
      if (error) throw error;
      await rpc('password_changed'); await loadProfile();
      toast('تم تغيير كلمة المرور ✓'); go('#/t');
    } catch (err) { errToast(err); }
  } }, h('label.field', h('span', 'كلمة المرور الجديدة'), p1), h('label.field', h('span', 'تأكيد كلمة المرور'), p2), h('button.btn.primary.block', { type: 'submit' }, 'حفظ'));
  root.replaceChildren(h('div.auth-page', h('div.auth-card', brand(), h('h2', recovery ? 'تعيين كلمة مرور جديدة' : 'تغيير كلمة المرور المؤقتة'),
    recovery ? null : h('p.warn-box', 'لحماية حسابك وبيانات طلابك يجب تغيير كلمة المرور المؤقتة قبل المتابعة.'), form)));
}
