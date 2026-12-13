// الاتصال بـ Supabase + حالة الجلسة + المزامنة اللحظية
const cfg = window.TAJWEED_CONFIG || {};
export const configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !/YOUR_/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY));
export const sb = configured ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'tajweed-auth' }
}) : null;
export const CONFIG = cfg;

export const state = { session: null, profile: null, unread: 0 };
const listeners = new Set();
export function onState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit(type, payload) { listeners.forEach(fn => { try { fn(type, payload); } catch (e) { console.error(e); } }); }

// استدعاء موحد يرمي الخطأ
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}
export const rpc = (fn, args) => q(sb.rpc(fn, args || {}));

export async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  state.session = session;
  if (!session) { state.profile = null; return null; }
  const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error) throw error;
  state.profile = data;
  if (data) rpc('touch').catch(() => {});
  return data;
}

export async function signOut() {
  stopRealtime();
  await sb.auth.signOut().catch(() => {});
  state.session = null; state.profile = null;
}

// ---- الإشعارات والمزامنة ----
let channel, pollTimer;
export async function refreshUnread() {
  if (!state.profile) return 0;
  const { count } = await sb.from('notifications').select('id', { count: 'exact', head: true })
    .eq('user_id', state.profile.id).is('read_at', null);
  state.unread = count || 0;
  emit('unread', state.unread);
  return state.unread;
}
export function startRealtime() {
  stopRealtime();
  if (!state.profile) return;
  const uid = state.profile.id;
  channel = sb.channel('rt-' + uid);
  channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, p => {
    refreshUnread(); emit('notification', p.new);
  });
  if (state.profile.role === 'teacher') {
    for (const t of ['attempts', 'recordings']) channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, p => emit('change:' + t, p));
  }
  channel.subscribe();
  refreshUnread();
  // احتياط: تحديث دوري في حال انقطاع الاتصال اللحظي
  pollTimer = setInterval(async () => {
    if (!document.hidden) rpc('touch').catch(() => {}); // علامة «متصل الآن»
    const before = state.unread; await refreshUnread().catch(() => {});
    if (state.unread > before) emit('notification', null);
  }, 45000);
}
export function stopRealtime() {
  if (channel) { sb.removeChannel(channel); channel = null; }
  clearInterval(pollTimer);
}

// ---- التخزين ----
export async function upload(bucket, path, blob, contentType, { upsert = state.profile?.role === 'teacher' } = {}) {
  const { error } = await sb.storage.from(bucket).upload(path, blob, { contentType: contentType || blob.type || 'application/octet-stream', upsert });
  if (error) throw error;
  return path;
}
const urlCache = new Map();
export async function signedUrl(bucket, path, secs = 3600) {
  const k = bucket + '/' + path; const c = urlCache.get(k);
  if (c && c.exp > Date.now() + 60000) return c.url;
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, secs);
  if (error) throw error;
  urlCache.set(k, { url: data.signedUrl, exp: Date.now() + secs * 1000 });
  return data.signedUrl;
}
export async function download(bucket, path) {
  const { data, error } = await sb.storage.from(bucket).download(path);
  if (error) throw error;
  return data;
}
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now() + Math.random().toString(16).slice(2));
