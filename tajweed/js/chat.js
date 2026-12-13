// الدردشة المباشرة بين المعلم والطالب (محفوظة في قاعدة البيانات)
import { h, toast, errToast, ago, fdt, empty } from './core/ui.js';
import { sb, q, rpc, state, refreshUnread } from './core/sb.js';
import { waButton, phonesOf } from './core/wa.js';

const ONLINE_MS = 2.5 * 60 * 1000;
export const isOnline = (p) => !!(p?.last_seen_at && Date.now() - new Date(p.last_seen_at).getTime() < ONLINE_MS);
const timeOf = (d) => new Date(d).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
const dayOf = (d) => new Date(d).toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long' });

// قائمة المحادثات (للمعلم)
export async function chats(main) {
  const [students, msgs] = await Promise.all([
    q(sb.from('profiles').select('id,full_name,last_seen_at,active').eq('role', 'student').order('full_name')),
    q(sb.from('messages').select('student_id,sender_id,body,created_at,read_at').order('created_at', { ascending: false }).limit(1000))]);
  const last = {}, unread = {};
  for (const m of msgs) {
    if (!last[m.student_id]) last[m.student_id] = m;
    if (m.sender_id === m.student_id && !m.read_at) unread[m.student_id] = (unread[m.student_id] || 0) + 1;
  }
  const rows = students.slice().sort((a, b) => (last[b.id]?.created_at || '').localeCompare(last[a.id]?.created_at || ''));
  main.replaceChildren(h('div.page-head', h('h1', '💬 المحادثات')),
    h('p.muted', 'دردشة مباشرة مع كل طالب على حدة، والمحادثة محفوظة. إن لم يكن الطالب متصلًا يظهر لك زر لتنبيهه عبر واتساب.'),
    rows.length ? h('div.list', rows.map(s => h('a.row-card.chat-row', { href: '#/t/chat/' + s.id },
      h('span.avatar', s.full_name.slice(0, 1), isOnline(s) ? h('i.online-dot') : null),
      h('div.grow', h('b', s.full_name), h('small.muted', last[s.id] ? (last[s.id].sender_id === s.id ? '' : 'أنت: ') + last[s.id].body.slice(0, 70) : 'لا رسائل بعد')),
      h('div.chat-meta', last[s.id] ? h('small', ago(last[s.id].created_at)) : null, unread[s.id] ? h('span.badge', String(unread[s.id])) : null)))) : empty('لا يوجد طلاب بعد'));
}

// صفحة المحادثة: للمعلم مع طالب محدد، وللطالب مع معلمه
export async function chat(main, studentId) {
  const me = state.profile;
  const teacher = me.role === 'teacher';
  const sid = teacher ? studentId : me.id;
  let student = teacher ? await q(sb.from('profiles').select('id,full_name,last_seen_at,phone').eq('id', sid).maybeSingle()) : me;
  if (!student) { main.replaceChildren(empty('الطالب غير موجود')); return; }
  if (teacher && student.phone === undefined) student.phone = (await phonesOf([sid]))[sid];

  const box = h('div.chat-box');
  const status = h('small.chat-status');
  const waSlot = h('div.chat-wa');
  const input = h('textarea.input.chat-input', { rows: 1, placeholder: 'اكتب رسالتك…', dir: 'auto',
    oninput: () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; },
    onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(hover:none)').matches) { e.preventDefault(); send(); } } });
  const sendBtn = h('button.btn.primary.chat-send', { type: 'button', onclick: () => send(), 'aria-label': 'إرسال' }, 'إرسال ➤');
  const seen = new Map();

  main.replaceChildren(h('div.chat-page',
    h('div.chat-head', teacher ? h('a.btn.sm', { href: '#/t/chats' }, '→') : null,
      h('span.avatar', (teacher ? student.full_name : 'م').slice(0, 1)),
      h('div.grow', h('b', teacher ? student.full_name : 'المعلم: عمر محمد سعدي'), status),
      teacher ? waButton(student.phone, student.full_name, 'لديك رسالة جديدة من المعلم في المنصة.', '💬 واتساب') : null),
    box, waSlot,
    h('div.chat-compose', input, sendBtn)));

  function bubble(m) {
    const mine = m.sender_id === me.id;
    const el = h('div.msg' + (mine ? '.mine' : '.theirs'), { 'data-id': m.id },
      h('p', { dir: 'auto' }, m.body),
      h('small', timeOf(m.created_at), mine ? h('span.tick', m.read_at ? ' ✓✓' : ' ✓') : null));
    el.title = fdt(m.created_at);
    return el;
  }
  let lastDay = '';
  function add(m, scroll = true) {
    if (seen.has(m.id)) { // تحديث (القراءة)
      const old = seen.get(m.id); const nu = bubble(m); old.replaceWith(nu); seen.set(m.id, nu); return;
    }
    const d = dayOf(m.created_at);
    if (d !== lastDay) { box.append(h('div.chat-day', d)); lastDay = d; }
    const el = bubble(m); seen.set(m.id, el); box.append(el);
    box.querySelector('.empty')?.remove();
    if (scroll) box.scrollTop = box.scrollHeight;
  }
  async function loadAll() {
    const rows = await q(sb.from('messages').select('*').eq('student_id', sid).order('created_at', { ascending: false }).limit(300));
    rows.reverse().forEach(m => add(m, false));
    if (!rows.length && !box.children.length) box.append(empty(teacher ? 'ابدأ المحادثة مع ' + student.full_name : 'اكتب سؤالك أو رسالتك للمعلم هنا'));
    box.scrollTop = box.scrollHeight;
  }
  async function markRead() { if (!document.hidden) { await rpc('mark_chat_read', { p_student: sid }).catch(() => {}); refreshUnread().catch(() => {}); } }
  async function refreshStatus() {
    if (teacher) {
      const p = await q(sb.from('profiles').select('last_seen_at').eq('id', sid).maybeSingle()).catch(() => null);
      if (p) student.last_seen_at = p.last_seen_at;
      status.textContent = isOnline(student) ? '🟢 متصل الآن' : (student.last_seen_at ? 'آخر ظهور ' + ago(student.last_seen_at) : 'لم يدخل بعد');
      status.classList.toggle('on', isOnline(student));
    } else status.textContent = 'رسائلك محفوظة ويراها المعلم فقط';
  }
  function offerWa(text) {
    if (!teacher || isOnline(student)) { waSlot.replaceChildren(); return; }
    const excerpt = text.length > 120 ? text.slice(0, 120) + '…' : text;
    waSlot.replaceChildren(h('div.chat-wa-bar', h('span', `${student.full_name} غير متصل الآن. نبّهه برسالة واتساب:`),
      waButton(student.phone, student.full_name, `لديك رسالة جديدة من المعلم في المنصة:\n«${excerpt}»`, '💬 أرسل تنبيه واتساب')));
  }
  async function send() {
    const body = input.value.trim(); if (!body) return;
    sendBtn.disabled = true;
    try {
      const m = await q(sb.from('messages').insert({ student_id: sid, sender_id: me.id, body }).select().single());
      input.value = ''; input.style.height = ''; add(m);
      await refreshStatus(); offerWa(body);
    } catch (e) { errToast(e); } finally { sendBtn.disabled = false; input.focus(); }
  }

  await loadAll(); refreshStatus(); markRead();

  // تحديث فوري + احتياط دوري
  const ch = sb.channel('chat-' + sid + '-' + Math.random().toString(36).slice(2, 7))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `student_id=eq.${sid}` }, p => {
      if (!main.isConnected) return cleanup();
      if (p.new?.id) { add(p.new); if (p.new.sender_id !== me.id) { markRead(); waSlot.replaceChildren(); } }
    }).subscribe();
  const poll = setInterval(async () => {
    if (!main.isConnected) return cleanup();
    const rows = await q(sb.from('messages').select('*').eq('student_id', sid).order('created_at', { ascending: false }).limit(30)).catch(() => []);
    let fresh = false;
    rows.reverse().forEach(m => { if (!seen.has(m.id)) fresh = fresh || m.sender_id !== me.id; add(m, true); });
    if (fresh) markRead();
    refreshStatus();
  }, 15000);
  const onVis = () => { if (!document.hidden) markRead(); };
  document.addEventListener('visibilitychange', onVis);
  function cleanup() { clearInterval(poll); sb.removeChannel(ch); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('hashchange', onHash); }
  const onHash = () => setTimeout(() => { if (!main.isConnected || !location.hash.includes('chat')) cleanup(); }, 50);
  window.addEventListener('hashchange', onHash);
  if (!matchMedia('(hover:none)').matches) input.focus();
}
