// إرسال تنبيه عبر واتساب (رابط wa.me بنقرة من المعلم — لا يُرسل شيء تلقائيًا)
import { h } from './ui.js';
import { sb } from './sb.js';

export function normPhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2);
  d = d.replace(/\D/g, '');
  return d.length >= 8 ? d : '';
}
export const siteUrl = () => location.origin + location.pathname;
export function waLink(phone, text) {
  const n = normPhone(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : '';
}
export function waMsg(name, body) {
  return `السلام عليكم يا ${name || ''} 🌿\n${body}\n\nادخل إلى المنصة: ${siteUrl()}`;
}
export const WA_TEXT = {
  newAssignment: (a) => `لديك واجب جديد: «${a.title}»` + (a.due_at ? `\nموعد التسليم: ${new Date(a.due_at).toLocaleString('ar', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : ''),
  graded: (title, score, total) => `تم تصحيح واجبك «${title}»` + (score != null ? ` ودرجتك ${score} من ${total}` : '') + '، وتجد ملاحظات المعلم في المنصة.',
  returned: (title) => `لديك ملاحظة على واجبك «${title}»، وقد أُعيد إليك لتصحيحه وإرساله مرة أخرى.`,
  recReviewed: (title) => `تمت مراجعة تلاوتك «${title}»، ولديك ملاحظة من المعلم في المنصة.`,
  recRedo: (title) => `لديك ملاحظة على تلاوتك «${title}»، والمطلوب إعادة التسجيل.`,
  note: () => 'لديك ملاحظة جديدة من المعلم في المنصة.',
};
export async function phonesOf(ids) {
  if (!ids.length) return {};
  const { data } = await sb.from('profiles').select('id,phone').in('id', ids);
  return Object.fromEntries((data || []).map(r => [r.id, r.phone]));
}
// زر واتساب (رابط حقيقي يعمل على الآيفون) أو تنبيه بإضافة الرقم
export function waButton(phone, name, body, label = '💬 أرسل عبر واتساب') {
  const href = waLink(phone, waMsg(name, body));
  if (!href) return h('a.btn.sm.wa-missing', { href: '#/t/students', title: 'أضف رقم واتساب الطالب من صفحة الطلاب' }, '📱 أضف رقم واتساب لـ' + (name || 'الطالب'));
  return h('a.btn.sm.wa-btn', { href, target: '_blank', rel: 'noopener' }, label);
}
