// نقطة البداية: الموجّه، الهيكل العام، حماية الصفحات حسب الدور
import { h, $, toast, icon, confirmDialog } from './core/ui.js';
import { sb, rpc, configured, state, loadProfile, signOut, startRealtime, onState, refreshUnread } from './core/sb.js';
import * as A from './auth.js';

const root = document.getElementById('app');
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };

const TEACHER_NAV = [
  ['#/t', 'home', 'الرئيسية'], ['#/t/students', 'users', 'الطلاب'], ['#/t/chats', 'chat', 'المحادثات'], ['#/t/lessons', 'book', 'الدروس'], ['#/t/assignments', 'tasks', 'الواجبات والاختبارات'],
  ['#/t/recordings', 'mic', 'التسجيلات الصوتية'], ['#/t/bank', 'bank', 'بنك الأسئلة'], ['#/t/attendance', 'cal', 'الحضور'], ['#/t/boards', 'board', 'السبورات المحفوظة'],
  ['#/t/notifications', 'bell', 'الإشعارات'], ['#/t/settings', 'gear', 'الإعدادات']];
const STUDENT_NAV = [
  ['#/s', 'home', 'الرئيسية'], ['#/s/lessons', 'book', 'الدروس'], ['#/s/assignments', 'tasks', 'واجباتي'], ['#/s/recordings', 'mic', 'تسجيلاتي'],
  ['#/s/grades', 'chart', 'درجاتي'], ['#/s/chat', 'chat', 'المحادثة مع المعلم'], ['#/s/feedback', 'note', 'ملاحظات المعلم'], ['#/s/cards', 'card', 'بطاقات الحفظ'], ['#/s/boards', 'board', 'السبورات'], ['#/s/notifications', 'bell', 'الإشعارات']];

function shell(role, active, content) {
  const nav = role === 'teacher' ? TEACHER_NAV : STUDENT_NAV;
  const badge = h('span.badge', { hidden: !state.unread }, String(state.unread || ''));
  const items = nav.map(([href, ic, label]) => h('a.nav-item' + (active === href ? '.on' : ''), { href }, icon(ic), h('span', label), ic === 'bell' ? badge : null));
  const side = h('aside.side', h('div.side-brand', h('div.logo.sm', 'تـ'), h('div', h('b', 'منصة تجويد 1'), h('small', 'المعلم: عمر محمد سعدي'))), h('nav.side-nav', items),
    role === 'teacher' ? h('button.btn.primary.block.start-class', { type: 'button', onclick: startClass }, '▶ بدء الحصة') : null,
    h('div.side-user', h('span.avatar', (state.profile.full_name || '؟').slice(0, 1)), h('span', state.profile.full_name)),
    h('button.btn.block.signout-btn', { type: 'button', onclick: doSignOut }, '⎋ تسجيل الخروج'),
    h('small.app-ver', 'الإصدار ' + (window.TAJWEED_VERSION || '')));
  const top = h('header.topbar', h('button.icon-btn.menu-btn', { type: 'button', 'aria-label': 'القائمة', onclick: () => document.body.classList.toggle('nav-open') }, '☰'),
    h('b.top-title', 'منصة تجويد 1'), h('a.icon-btn.bell', { href: role === 'teacher' ? '#/t/notifications' : '#/s/notifications', 'aria-label': 'الإشعارات' }, '🔔', badge.cloneNode(true)),
    h('button.btn.sm.signout-top', { type: 'button', onclick: doSignOut, 'aria-label': 'تسجيل الخروج' }, '⎋ خروج'));
  const main = h('main.main', content);
  // تجاهل العناصر الفارغة (null) حتى لا تظهر كلمة «null» في الصفحات
  main.replaceChildren = (...k) => Element.prototype.replaceChildren.apply(main, k.flat().filter(x => x != null && x !== false));
  const off = onState((t, v) => { if (t === 'unread') document.querySelectorAll('.badge').forEach(b => { b.hidden = !v; b.textContent = v; }); });
  shell.cleanup && shell.cleanup(); shell.cleanup = off;
  root.replaceChildren(h('div.layout.role-' + role, side, h('div.content', top, main), h('div.scrim', { onclick: () => document.body.classList.remove('nav-open') })));
  document.body.classList.remove('nav-open');
  return main;
}
// تسجيل الخروج من الحساب (مع تأكيد) — متاح في القائمة الجانبية والشريط العلوي وصفحة الإعدادات
export async function doSignOut() {
  if (!await confirmDialog('هل تريد تسجيل الخروج من حسابك؟', { okLabel: 'تسجيل الخروج' })) return;
  try { await signOut(); } catch (e) { console.error(e); }
  try { localStorage.removeItem('tajweed-auth'); } catch {}
  go('#/');
}
export function startClass() {
  const w = window.open(location.pathname + '#/present', 'tajweed-present', 'popup=yes,width=1280,height=800');
  if (!w) { toast('اسمح بالنوافذ المنبثقة لفتح وضع الحصة في نافذة مستقلة. سيُفتح في هذه النافذة.', 'warn', 6000); go('#/present'); }
}

const ROUTES = [
  [/^#\/t$/, 'teacher', () => import('./teacher/dashboard.js').then(m => m.dashboard)],
  [/^#\/t\/students$/, 'teacher', () => import('./teacher/students.js').then(m => m.students)],
  [/^#\/t\/student\/([\w-]+)$/, 'teacher', () => import('./teacher/report.js').then(m => m.studentReport), '#/t/students'],
  [/^#\/t\/lessons$/, 'teacher', () => import('./teacher/lessons.js').then(m => m.lessons)],
  [/^#\/t\/lesson-edit\/([\w-]+)$/, 'teacher', () => import('./teacher/lessons.js').then(m => m.lessonEditor), '#/t/lessons'],
  [/^#\/t\/assignments$/, 'teacher', () => import('./teacher/assignments.js').then(m => m.assignments)],
  [/^#\/t\/assignment\/([\w-]+)$/, 'teacher', () => import('./teacher/assignments.js').then(m => m.builder), '#/t/assignments'],
  [/^#\/t\/results\/([\w-]+)$/, 'teacher', () => import('./teacher/assignments.js').then(m => m.results), '#/t/assignments'],
  [/^#\/t\/attempt\/([\w-]+)$/, 'teacher', () => import('./teacher/grading.js').then(m => m.grading), '#/t/assignments'],
  [/^#\/t\/recordings$/, 'teacher', () => import('./teacher/recordings.js').then(m => m.recordings)],
  [/^#\/t\/recording\/([\w-]+)$/, 'teacher', () => import('./teacher/recordings.js').then(m => m.reviewRecording), '#/t/recordings'],
  [/^#\/t\/bank$/, 'teacher', () => import('./teacher/bank.js').then(m => m.bank)],
  [/^#\/t\/attendance$/, 'teacher', () => import('./teacher/attendance.js').then(m => m.attendance)],
  [/^#\/t\/boards$/, 'teacher', () => import('./teacher/boards.js').then(m => m.boards)],
  [/^#\/t\/chats$/, 'teacher', () => import('./chat.js').then(m => m.chats)],
  [/^#\/t\/chat\/([\w-]+)$/, 'teacher', () => import('./chat.js').then(m => m.chat), '#/t/chats'],
  [/^#\/t\/notifications$/, 'teacher', () => import('./common.js').then(m => m.notifications)],
  [/^#\/t\/settings$/, 'teacher', () => import('./teacher/settings.js').then(m => m.settings)],
  [/^#\/s$/, 'student', () => import('./student/home.js').then(m => m.home)],
  [/^#\/s\/lessons$/, 'student', () => import('./student/home.js').then(m => m.lessonsList)],
  [/^#\/s\/assignments$/, 'student', () => import('./student/assignments.js').then(m => m.myAssignments)],
  [/^#\/s\/assignment\/([\w-]+)$/, 'student', () => import('./student/assignments.js').then(m => m.takeAssignment), '#/s/assignments'],
  [/^#\/s\/recordings$/, 'student', () => import('./student/recordings.js').then(m => m.myRecordings)],
  [/^#\/s\/grades$/, 'student', () => import('./student/home.js').then(m => m.grades)],
  [/^#\/s\/feedback$/, 'student', () => import('./student/recordings.js').then(m => m.feedback)],
  [/^#\/s\/cards$/, 'student', () => import('./student/home.js').then(m => m.cards)],
  [/^#\/s\/boards$/, 'student', () => import('./common.js').then(m => m.sharedBoards)],
  [/^#\/s\/chat$/, 'student', () => import('./chat.js').then(m => m.chat)],
  [/^#\/s\/notifications$/, 'student', () => import('./common.js').then(m => m.notifications)]
];

let routing = 0;
async function route() {
  const my = ++routing;
  const hash = location.hash || '#/';
  if (!configured) { const m = await import('./common.js'); m.setupNeeded(root); return; }
  if (state.session === null && !route.loaded) { await loadProfile().catch(() => {}); route.loaded = true; if (state.profile) startRealtime(); }
  const p = state.profile;
  if (hash === '#/reset') return A.changePassword(root, go, { recovery: true });
  if (p && p.must_change_password && p.role === 'teacher' && hash !== '#/change-password') return go('#/change-password');
  if (hash === '#/' || hash === '#') { if (p) return go(p.role === 'teacher' ? '#/t' : '#/s'); return A.landing(root); }
  if (hash === '#/login/teacher') return p && p.role === 'teacher' ? go('#/t') : A.teacherLogin(root, h => { startRealtime(); go(h); });
  if (hash === '#/login/student') return p && p.role === 'student' ? go('#/s') : A.studentLogin(root, h => { startRealtime(); go(h); });
  if (hash === '#/forgot') return A.forgot(root);
  if (hash === '#/change-password') return p ? A.changePassword(root, go) : go('#/login/teacher');
  const pm = hash.match(/^#\/present(?:\/([\w-]+))?$/);
  if (pm) { if (!p || p.role !== 'teacher') return go('#/login/teacher'); const m = await import('./present/presenter.js'); return m.mountPresenter(root, { mode: 'teacher', lessonKey: pm[1] }); }
  const sl = hash.match(/^#\/s\/lesson\/([\w-]+)$/);
  if (sl) { if (!p) return go('#/login/student'); const m = await import('./present/presenter.js'); return m.mountPresenter(root, { mode: 'student', lessonKey: sl[1] }); }
  for (const [re, role, loader, navKey] of ROUTES) {
    const m = hash.match(re); if (!m) continue;
    if (!p || p.role !== role) return go(p ? (p.role === 'teacher' ? '#/t' : '#/s') : role === 'teacher' ? '#/login/teacher' : '#/login/student');
    const main = shell(role, navKey || hash, h('div.loading', h('span.spinner'), 'جارٍ التحميل…'));
    try { const fn = await loader(); if (my !== routing) return; await fn(main, ...m.slice(1)); }
    catch (e) { console.error(e); main.replaceChildren(h('div.err-box', 'حدث خطأ: ' + (e.message || e))); }
    window.scrollTo(0, 0);
    return;
  }
  go('#/');
}
window.addEventListener('hashchange', route);
if (sb) sb.auth.onAuthStateChange((ev) => {
  if (ev === 'PASSWORD_RECOVERY') { location.hash = '#/reset'; }
  if (ev === 'SIGNED_OUT') { state.profile = null; state.session = null; }
});
// المزامنة: عند وصول إشعار جديد نُعلم المستخدم
onState((t, n) => { if (t === 'notification' && n && !(n.kind === 'chat' && location.hash === n.link)) toast('🔔 ' + n.title, 'info', 5000); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.profile) { refreshUnread().catch(() => {}); rpc('touch').catch(() => {}); } });
route();
