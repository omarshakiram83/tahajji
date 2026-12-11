import { h, ago, fdt, empty, KIND_LABEL } from '../core/ui.js';
import { sb, q, state, onState } from '../core/sb.js';
import { startClass } from '../app.js';

export async function dashboard(main) {
  const [students, pending, recs, assigns] = await Promise.all([
    q(sb.from('profiles').select('id,full_name,last_seen_at,active').eq('role', 'student').order('full_name')),
    q(sb.from('attempts').select('id,status,submitted_at,number,student_id,assignment:assignments(title,kind)').eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(20)),
    q(sb.from('recordings').select('id,title,created_at,student_id,status').eq('status', 'new').order('created_at', { ascending: false }).limit(20)),
    q(sb.from('assignments').select('id,title,due_at,published,kind').order('created_at', { ascending: false }).limit(5))
  ]);
  const name = id => (students.find(s => s.id === id) || {}).full_name || '—';
  const hour = new Date().getHours();
  main.replaceChildren(
    h('div.hero', h('div', h('h1', (hour < 12 ? 'صباح الخير' : 'مساء الخير') + '، ' + state.profile.full_name), h('p', 'لوحة متابعة حلقة تجويد 1')),
      h('div.hero-actions', h('button.btn.primary.lg', { type: 'button', onclick: startClass }, '▶ بدء الحصة'), h('a.btn.lg', { href: '#/t/assignment/new' }, '＋ واجب جديد'), h('a.btn.lg', { href: '#/t/students' }, '＋ إضافة طالب'))),
    h('div.stat-row',
      stat('👥', students.filter(s => s.active).length, 'طالب نشط', '#/t/students'),
      stat('📥', pending.length, 'بانتظار التصحيح', '#/t/assignments'),
      stat('🎙', recs.length, 'تسجيل جديد', '#/t/recordings'),
      stat('🔔', state.unread, 'إشعار غير مقروء', '#/t/notifications')),
    h('div.cols',
      h('section.panel', h('h2', '📥 تسليمات بانتظار التصحيح'), pending.length ? h('div.list', pending.map(a => h('a.row-link', { href: '#/t/attempt/' + a.id },
        h('span.avatar.sm', name(a.student_id).slice(0, 1)), h('div', h('b', name(a.student_id)), h('small', (KIND_LABEL[a.assignment?.kind] || '') + ': ' + (a.assignment?.title || '') + (a.number > 1 ? ' (محاولة ' + a.number + ')' : ''))), h('small.ago', ago(a.submitted_at))))) : empty('لا توجد تسليمات جديدة')),
      h('section.panel', h('h2', '🎙 تسجيلات جديدة'), recs.length ? h('div.list', recs.map(r => h('a.row-link', { href: '#/t/recording/' + r.id },
        h('span.avatar.sm', name(r.student_id).slice(0, 1)), h('div', h('b', name(r.student_id)), h('small', r.title || 'تسجيل')), h('small.ago', ago(r.created_at))))) : empty('لا توجد تسجيلات جديدة'))),
    h('div.cols',
      h('section.panel', h('h2', '👥 الطلاب وآخر نشاط'), students.length ? h('div.list', students.map(s => h('a.row-link', { href: '#/t/student/' + s.id },
        h('span.avatar.sm', s.full_name.slice(0, 1)), h('div', h('b', s.full_name), h('small', s.active ? 'نشط' : 'موقوف')), h('small.ago', s.last_seen_at ? 'آخر دخول ' + ago(s.last_seen_at) : 'لم يدخل بعد')))) : empty('أضف أول طالب من صفحة الطلاب')),
      h('section.panel', h('h2', '📝 آخر الواجبات'), assigns.length ? h('div.list', assigns.map(a => h('a.row-link', { href: '#/t/results/' + a.id },
        h('span.pill' + (a.published ? '.ok' : ''), a.published ? 'منشور' : 'مسودة'), h('div', h('b', a.title), h('small', (KIND_LABEL[a.kind] || '') + (a.due_at ? ' • التسليم ' + fdt(a.due_at) : ''))), h('small.ago', '›')))) : empty('لا توجد واجبات بعد'))));
  const off = onState(t => { if (t === 'change:attempts' || t === 'change:recordings') { off(); if (location.hash === '#/t') dashboard(main); } });
  window.addEventListener('hashchange', off, { once: true });
}
const stat = (ic, n, label, href) => h('a.stat-card', { href }, h('span.stat-ic', ic), h('b', String(n)), h('small', label));
