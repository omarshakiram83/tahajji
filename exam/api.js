/* طبقة البيانات لمنصة اختبار التهجي.
   - Supabase: الوضع الحقيقي (قاعدة بيانات على الخادم، تسجيل دخول، صلاحيات).
   - Mock: وضع تجريبي محلي للفحص فقط (?mock=1)، لا يُستعمل مع طلاب حقيقيين. */
(function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  try { if (params.get("mock") === "1") sessionStorage.setItem("exam-mock", "1"); } catch (e) {}
  let MOCK = false;
  try { MOCK = sessionStorage.getItem("exam-mock") === "1"; } catch (e) {}

  const cfg = window.EXAM_CONFIG || {};
  const configured = !!(cfg.supabaseUrl && cfg.supabaseKey);

  /* ───────────── Supabase ───────────── */
  function supaApi() {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true }
    });
    const ok = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
    const channels = {};
    function chan(token) {
      if (!channels[token]) {
        const ch = sb.channel("d-" + token, { config: { broadcast: { self: false } } });
        channels[token] = { ch, ready: new Promise(res => ch.subscribe(st => { if (st === "SUBSCRIBED") res(); })) };
      }
      return channels[token];
    }
    return {
      mode: "server",
      async me() {
        const { data } = await sb.auth.getSession();
        const u = data && data.session && data.session.user;
        if (!u) return null;
        const ex = ok(await sb.from("examiners").select("*").eq("user_id", u.id).maybeSingle());
        return { id: u.id, email: u.email, name: ex ? ex.display_name : "", isExaminer: !!ex, isAdmin: !!(ex && ex.is_admin) };
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); return this.me(); },
      async signOut() { await sb.auth.signOut(); },
      async listStudents() { return ok(await sb.from("students").select("*").order("created_at")); },
      async addStudents(names, cohort) { return ok(await sb.from("students").insert(names.map(name => ({ name, cohort: cohort || "" }))).select()); },
      async updateStudent(id, patch) { ok(await sb.from("students").update(patch).eq("id", id)); },
      async setWritten(id, written) { ok(await sb.from("students").update({ written }).eq("id", id)); },
      /* حذف الطالب؛ إن كان له اختبارات محفوظة لا يُحذف بل يُخفى من القوائم */
      async removeStudent(id) {
        const { error } = await sb.from("students").delete().eq("id", id);
        if (!error) return "deleted";
        ok(await sb.from("students").update({ active: false }).eq("id", id)); return "hidden";
      },
      async listRiwayat() { return ok(await sb.from("riwayat").select("*").order("created_at")); },
      async addRiwaya(name) { return ok(await sb.from("riwayat").insert({ name }).select().single()); },
      async getSettings() { return ok(await sb.from("settings").select("*").eq("id", 1).single()); },
      async saveSettings(patch) { ok(await sb.from("settings").update(Object.assign({ updated_at: new Date().toISOString() }, patch)).eq("id", 1)); },
      async listExaminers() { return ok(await sb.from("examiners").select("*").order("created_at")); },
      async addExaminer(email, name, isAdmin) { ok(await sb.rpc("admin_add_examiner", { p_email: email, p_name: name, p_admin: !!isAdmin })); },
      async listSessions(filter) {
        let q = sb.from("sessions").select("id,student_id,riwaya_id,examiner_id,status,current_lesson,lesson_scores,written,oral,written_max,oral_max,graded_at,started_at,updated_at").order("started_at", { ascending: false });
        if (filter && filter.studentId) q = q.eq("student_id", filter.studentId);
        if (filter && filter.riwayaId) q = q.eq("riwaya_id", filter.riwayaId);
        return ok(await q);
      },
      async createSession(studentId, riwayaId, examinerId) {
        return ok(await sb.from("sessions").insert({ student_id: studentId, riwaya_id: riwayaId, examiner_id: examinerId }).select().single());
      },
      async getSession(id) { return ok(await sb.from("sessions").select("*").eq("id", id).single()); },
      async deleteSession(id) {   // تُحذف معه علاماته وسجل درجاته؛ لا يُحذف إن صدرت له شهادة
        const c = ok(await sb.from("certificates").select("number").eq("session_id", id));
        if (c.length) throw new Error("صدرت لهذا الاختبار شهادة رقم " + c.map(x => x.number).join("، ") + "، فلا يُحذف.");
        const r = await sb.from("sessions").delete().eq("id", id).select("id");
        if (r.error) throw new Error(r.error.message);
        if (!r.data || !r.data.length) throw new Error("الحذف يحتاج تحديث قاعدة البيانات: شغّل ملف «اصلاح_حذف_الاختبار.sql» في Supabase ← SQL Editor. (أو ليست لك صلاحية حذف هذا الاختبار)");
      },
      async updateSession(id, patch) { ok(await sb.from("sessions").update(patch).eq("id", id)); },
      async listMarks(sessionId) { return ok(await sb.from("marks").select("lesson,g").eq("session_id", sessionId)); },
      async setMark(sessionId, lesson, g, on) {
        if (on) ok(await sb.from("marks").upsert({ session_id: sessionId, lesson, g }, { onConflict: "session_id,lesson,g", ignoreDuplicates: true }));
        else ok(await sb.from("marks").delete().match({ session_id: sessionId, lesson, g }));
      },
      async saveGrades(id, written, oral, wmax, omax, by) {
        ok(await sb.from("sessions").update({ written, oral, written_max: wmax, oral_max: omax, status: "graded", graded_at: new Date().toISOString(), graded_by: by }).eq("id", id));
        ok(await sb.from("grade_log").insert({ session_id: id, written, oral, written_max: wmax, oral_max: omax }));
      },
      async listCertificates(sessionId) { return ok(await sb.from("certificates").select("*").eq("session_id", sessionId).order("issued_at", { ascending: false })); },
      async issueCertificate(sessionId, data) {
        const r = await sb.from("certificates").insert({ session_id: sessionId || null, data }).select().single();
        if (r.error && !sessionId && /null value|not-null|23502/i.test((r.error.code || "") + " " + r.error.message))
          throw new Error("الشهادة اليدوية تحتاج تحديث قاعدة البيانات: شغّل ملف «اصلاح_الشهادات.sql» في Supabase ← SQL Editor");
        return ok(r);
      },
      async listAllCertificates() { return ok(await sb.from("certificates").select("*").order("number", { ascending: false })); },
      async listAllMarks() {   // صفحات من 1000 صف، لأن الخادم يرد 1000 صف على الأكثر في المرة
        const out = []; for (let i = 0; ; i += 1000) { const r = ok(await sb.from("marks").select("session_id,lesson").range(i, i + 999)); out.push(...r); if (r.length < 1000) return out; }
      },
      async setDisplay(token, sessionId, display) {
        await this.updateSession(sessionId, { display });
        // تنبيه فقط بلا بيانات: الشاشة تسأل الخادم، والخادم يتحقق من فتح الرابط وعدد الأجهزة
        try { const c = chan(token); await c.ready; c.ch.send({ type: "broadcast", event: "d", payload: {} }); } catch (e) {}
      },
      /* شاشة الطالب: لا تحتاج تسجيل دخول، وترى بالرمز ما يُعرض فقط */
      async displayFor(token, viewer) {
        let r = await sb.rpc("display_for", { p_token: token, p_viewer: viewer });
        // قاعدة البيانات لم تُحدَّث بعد بملف SQL الجديد: نستعمل الدالة القديمة حتى يُشغَّل
        if (r.error && /PGRST202|Could not find the function|does not exist/i.test((r.error.code || "") + " " + r.error.message)) {
          r = await sb.rpc("display_for", { p_token: token });
          if (!r.error) { window.__examOldDb = true; return r.data; }
        }
        return ok(r);
      },
      watchDisplay(token, cb) { const c = chan(token); c.ch.on("broadcast", { event: "d" }, () => cb()); },
      async viewers(sessionId) { const since = new Date(Date.now() - 10000).toISOString(); return ok(await sb.from("display_viewers").select("viewer,last_seen").eq("session_id", sessionId).gte("last_seen", since)).length; },
      async kickViewers(sessionId) { ok(await sb.from("display_viewers").delete().eq("session_id", sessionId)); },
    };
  }

  /* ───────────── وضع تجريبي محلي (للفحص فقط) ───────────── */
  function mockApi() {
    const KEY = "exam-mock-db";
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
    const tok = () => Array.from(crypto.getRandomValues(new Uint8Array(24))).map(b => b.toString(16).padStart(2, "0")).join("");
    function load() {
      let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
      if (!d) {
        d = { users: [{ id: "u-admin", email: "admin@test", pw: "test", name: "المدير", admin: true },
                      { id: "u-ex2", email: "ex2@test", pw: "test", name: "ممتحن ثانٍ", admin: false }],
              students: [{ id: "st-demo", name: "طالب تجريبي", cohort: "تجريبي", active: true, created_at: new Date().toISOString() }],
              riwayat: [{ id: "rw-1", name: "حفص عن عاصم" }, { id: "rw-2", name: "ورش عن نافع" }, { id: "rw-3", name: "قالون عن نافع" }],
              settings: { id: 1, written_max: 40, oral_max: 60, cert_template: {}, lesson_max: { 1: 5, 2: 5, 3: 5, 4: 5, 5: 5, 6: 5, 7: 5, 8: 5, 9: 5, 10: 5, 11: 5, 12: 5, 13: 5, 14: 5, 15: 5, 16: 5, 17: 10 } },
              sessions: [], marks: [], log: [], certs: [], certNo: 0 };
        localStorage.setItem(KEY, JSON.stringify(d));
      }
      // نسخة تجريبية قديمة في المتصفح: نكمل ما ينقصها حتى يبدأ الاختبار
      let changed = false;
      if (!d.students || !d.students.some(x => x.name === "طالب تجريبي")) { d.students = d.students || []; d.students.unshift({ id: "st-demo", name: "طالب تجريبي", cohort: "تجريبي", active: true, created_at: new Date(0).toISOString() }); changed = true; }
      if (!d.riwayat || !d.riwayat.length) { d.riwayat = [{ id: "rw-1", name: "حفص عن عاصم" }, { id: "rw-2", name: "ورش عن نافع" }, { id: "rw-3", name: "قالون عن نافع" }]; changed = true; }
      d.settings = d.settings || { id: 1, cert_template: {} };
      if (d.settings.written_max == null) { d.settings.written_max = 40; changed = true; }
      if (d.settings.oral_max == null) { d.settings.oral_max = 60; changed = true; }
      if (!d.settings.lesson_max || !Object.keys(d.settings.lesson_max).length) { d.settings.lesson_max = {}; for (let n = 1; n <= 17; n++) d.settings.lesson_max[n] = n === 17 ? 10 : 5; changed = true; }
      if (changed) localStorage.setItem(KEY, JSON.stringify(d));
      return d;
    }
    const save = d => localStorage.setItem(KEY, JSON.stringify(d));
    const bc = ("BroadcastChannel" in window) ? new BroadcastChannel("exam-mock") : null;
    const wait = () => new Promise(r => setTimeout(r, 40));
    const cur = () => { try { return sessionStorage.getItem("exam-mock-user"); } catch (e) { return null; } };
    function need() { const d = load(); const u = d.users.find(x => x.id === cur()); if (!u) throw new Error("غير مسجّل"); return { d, u }; }
    return {
      mode: "mock",
      async me() { await wait(); const d = load(); const u = d.users.find(x => x.id === cur()); return u ? { id: u.id, email: u.email, name: u.name, isExaminer: true, isAdmin: u.admin } : null; },
      async signIn(email, pw) { await wait(); const d = load(); const u = d.users.find(x => x.email === email && x.pw === pw); if (!u) throw new Error("Invalid login credentials"); sessionStorage.setItem("exam-mock-user", u.id); return this.me(); },
      async signOut() { sessionStorage.removeItem("exam-mock-user"); },
      async listStudents() { await wait(); return need().d.students.slice(); },
      async addStudents(names, cohort) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); const out = names.map(name => ({ id: uid(), name, cohort: cohort || "", notes: "", active: true, created_at: new Date().toISOString() })); d.students.push(...out); save(d); return out; },
      async updateStudent(id, p) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); Object.assign(d.students.find(s => s.id === id), p); save(d); },
      async setWritten(id, written) { if (window.__mockOffline) throw new Error("Failed to fetch"); const { d } = need(); d.students.find(s => s.id === id).written = written; save(d); },
      async removeStudent(id) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); if (d.sessions.some(x => x.student_id === id)) { d.students.find(s => s.id === id).active = false; save(d); return "hidden"; } d.students = d.students.filter(s => s.id !== id); save(d); return "deleted"; },
      async listRiwayat() { await wait(); return need().d.riwayat; },
      async addRiwaya(name) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); if (d.riwayat.some(r => r.name === name)) throw new Error("الرواية موجودة"); const r = { id: uid(), name }; d.riwayat.push(r); save(d); return r; },
      async getSettings() { await wait(); return need().d.settings; },
      async saveSettings(p) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); Object.assign(d.settings, p); save(d); },
      async listExaminers() { return need().d.users.map(u => ({ user_id: u.id, display_name: u.name, is_admin: u.admin })); },
      async addExaminer(email, name, isAdmin) { const { d } = need(); d.users.push({ id: uid(), email, pw: "test", name, admin: !!isAdmin }); save(d); },
      async listSessions(f) { await wait(); let s = need().d.sessions.slice(); if (f && f.studentId) s = s.filter(x => x.student_id === f.studentId); if (f && f.riwayaId) s = s.filter(x => x.riwaya_id === f.riwayaId); return s.sort((a, b) => b.started_at.localeCompare(a.started_at)); },
      async createSession(studentId, riwayaId, examinerId) { const { d } = need(); const s = { id: uid(), student_id: studentId, riwaya_id: riwayaId, examiner_id: examinerId, status: "open", current_lesson: null, lesson_scores: {}, display_open: true, display_limit: 1, display_token: tok(), display: { shown: false }, written: null, oral: null, started_at: new Date().toISOString(), updated_at: new Date().toISOString() }; d.sessions.push(s); save(d); return s; },
      async getSession(id) { await wait(); return need().d.sessions.find(s => s.id === id); },
      async deleteSession(id) { await wait(); const { d } = need(); const c = d.certs.filter(x => x.session_id === id);
        if (c.length) throw new Error("صدرت لهذا الاختبار شهادة رقم " + c.map(x => x.number).join("، ") + "، فلا يُحذف.");
        d.sessions = d.sessions.filter(s => s.id !== id); d.marks = d.marks.filter(m => m.session_id !== id); save(d); },
      async updateSession(id, p) { if (window.__mockOffline) throw new Error("Failed to fetch"); const { d } = need(); Object.assign(d.sessions.find(s => s.id === id), p, { updated_at: new Date().toISOString() }); save(d); },
      async listMarks(sid) { await wait(); return need().d.marks.filter(m => m.session_id === sid); },
      async setMark(sid, lesson, g, on) { await wait(); if (window.__mockOffline) throw new Error("Failed to fetch"); const { d } = need(); d.marks = d.marks.filter(m => !(m.session_id === sid && m.lesson === lesson && m.g === g)); if (on) d.marks.push({ session_id: sid, lesson, g }); save(d); },
      async saveGrades(id, w, o, wm, om, by) {
        const { d, u } = need(); const s = d.sessions.find(x => x.id === id);
        if (s.status === "graded" && !(u.admin || s.examiner_id === u.id)) throw new Error("ليس لديك صلاحية تعديل هذه النتيجة");
        if (w > wm || o > om) throw new Error("violates check constraint");
        Object.assign(s, { written: w, oral: o, written_max: wm, oral_max: om, status: "graded", graded_at: new Date().toISOString(), graded_by: by }); d.log.push({ session_id: id, w, o }); save(d);
      },
      async listCertificates(sid) { return need().d.certs.filter(c => c.session_id === sid); },
      async listAllCertificates() { return need().d.certs.slice().sort((a, b) => b.number - a.number); },
      async listAllMarks() { return need().d.marks.map(m => ({ session_id: m.session_id, lesson: m.lesson })); },
      async issueCertificate(sid, data) { const { d } = need(); d.certNo++; const c = { id: uid(), number: d.certNo, session_id: sid, data, issued_at: new Date().toISOString() }; d.certs.unshift(c); save(d); return c; },
      async setDisplay(token, sid, display) { await this.updateSession(sid, { display }); if (bc) bc.postMessage({ token, display }); },
      async displayFor(token, viewer) {
        await wait(); const d = load(); const s = d.sessions.find(x => x.display_token === token && token.length >= 40); if (!s || !viewer) return null;
        d.viewers = (d.viewers || []).filter(v => Date.now() - v.at < 10000);
        if (s.display_open === false) { d.viewers = d.viewers.filter(v => v.sid !== s.id); save(d); return { closed: true }; }
        const mine = d.viewers.find(v => v.sid === s.id && v.viewer === viewer);
        if (mine) mine.at = Date.now();
        else { if (d.viewers.filter(v => v.sid === s.id).length >= (s.display_limit || 1)) { save(d); return { full: true }; } d.viewers.push({ sid: s.id, viewer, at: Date.now() }); }
        save(d); return s.display;
      },
      watchDisplay(token, cb) { if (bc) bc.onmessage = e => { if (e.data && e.data.token === token) cb(); }; },
      async viewers(sid) { return (load().viewers || []).filter(v => v.sid === sid && Date.now() - v.at < 10000).length; },
      async kickViewers(sid) { const d = load(); d.viewers = (d.viewers || []).filter(v => v.sid !== sid); save(d); },
    };
  }

  window.ExamApi = {
    configured: configured || MOCK,
    mock: MOCK,
    create() {
      if (MOCK) return mockApi();
      if (!configured) return null;
      if (!window.supabase) throw new Error("تعذّر تحميل مكتبة الاتصال بالخادم. تأكد من الإنترنت ثم أعد تحميل الصفحة.");
      return supaApi();
    }
  };
})();
