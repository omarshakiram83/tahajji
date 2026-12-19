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

  /* معدّل الدرس = (المختبِر + لجنة ١ + لجنة ٢) ÷ 3، والشفاهي = مجموع المعدّلات بلا تقريب قبل الجمع.
     الخانة الفارغة ليست صفرًا: الدرس الناقص يُذكر ولا تُعتمد النتيجة. (القاعدة نفسها على الخادم) */
  const maxOf = (lm, n) => { const v = lm ? lm[n] : null; return v == null || v === "" || isNaN(+v) ? null : +v; };
  function includedLessons(sess, lm) {
    if (sess && Array.isArray(sess.lessons)) return Array.from(new Set(sess.lessons.map(Number))).sort((a, b) => a - b);
    return Object.keys(lm || {}).filter(k => /^\d+$/.test(k) && maxOf(lm, k) > 0).map(Number).sort((a, b) => a - b);
  }
  function computeOral(sess, grades, lm) {
    const inc = includedLessons(sess, lm); let total = 0, omax = 0; const scores = {}, missing = [], by = {};
    (grades || []).forEach(g => { (by[g.lesson] = by[g.lesson] || {})[g.slot] = +g.score; });
    inc.forEach(L => {
      const mx = maxOf(lm, L), have = by[L] || {};
      if (mx == null) { missing.push({ lesson: L, slots: [], nomax: true }); return; }
      const miss = [1, 2, 3].filter(k => have[k] == null);
      if (miss.length) { missing.push({ lesson: L, slots: miss }); return; }
      const sm = have[1] + have[2] + have[3]; total += sm; omax += mx; scores[L] = sm / 3;
    });
    return { lessons: inc, complete: !missing.length && inc.length > 0, oral: total / 3, oral_max: omax, scores, missing };
  }
  const configured = !!(cfg.supabaseUrl && cfg.supabaseKey);

  function userOf(id, email, ex) {
    const active = !!ex && ex.active !== false, admin = active && !!ex.is_admin;
    const slots = admin ? [1, 2, 3] : !active ? [] : (Array.isArray(ex.grade_slots) ? ex.grade_slots : ex.can_grade ? [1, 2, 3] : []).map(Number);
    return { id, email, name: ex ? ex.display_name : "", login: ex ? ex.login || "" : "", isExaminer: active, isAdmin: admin, slots,
      examOnly: active && !admin && !!ex.exam_only, isOwner: admin && !!ex.is_owner,
      ui: active && ex.ui_style ? String(ex.ui_style) : "", title: ex && ex.title ? String(ex.title) : "",
      viewGrades: admin || (active && !!ex.can_view_grades),   // «عرض الدرجات والنتائج»: المصحّح
      can: { sessions: admin || (active && !!ex.can_sessions), grade: slots.length > 0, certs: admin || (active && !!ex.can_certs), grades: admin || (active && !!ex.can_view_grades) } };
  }

  /* ───────────── Supabase ───────────── */
  function supaApi() {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true }
    });
    const ok = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
    /* أعمدة النتيجة لا تُقرأ مباشرة: تصل إلى المصحّح وحده من دالتين في الخادم (session_grades و students_written) */
    const SESS_COLS = "id,student_id,riwaya_id,examiner_id,tester_id,c1_id,c2_id,lessons,status,current_lesson,display,display_token,display_open,display_limit,graded_at,graded_by,started_at,updated_at";
    const STU_COLS = "id,name,notes,active,created_at,created_by,cohort,country,phone";
    const noFn = e => e && /PGRST202|Could not find the function|does not exist/i.test((e.code || "") + " " + e.message);
    async function withGrades(list) {
      const arr = Array.isArray(list) ? list : [list]; if (!arr.length || !arr[0]) return list;
      let r = await sb.rpc("session_grades", { p_ids: arr.map(x => x.id) });
      if (noFn(r.error)) r = await sb.from("sessions").select("id,written,oral,written_max,oral_max,lesson_scores").in("id", arr.map(x => x.id));   // قاعدة بيانات لم تُحدَّث بعد
      const g = {}; (ok(r) || []).forEach(x => g[x.id] = x);
      arr.forEach(x => { if (g[x.id]) Object.assign(x, g[x.id]); });
      return list;
    }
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
        // الحساب المعطّل لا يرى صفّه (الخادم يمنعه)، فيظهر هنا بلا صلاحية
        const ex = ok(await sb.from("examiners").select("*").eq("user_id", u.id).maybeSingle());
        return userOf(u.id, u.email, ex);
      },
      async signIn(email, password) {
        const r = await sb.auth.signInWithPassword({ email, password });
        if (r.error && /banned/i.test(r.error.message)) throw new Error("هذا الحساب معطّل. راجع الحساب الرئيسي.");
        ok(r); return this.me();
      },
      /* الخروج يمسح الدخول من هذا الجهاز دائمًا، ولو لم يردّ الخادم */
      async signOut() {
        try { await Promise.race([sb.auth.signOut({ scope: "local" }), new Promise(r => setTimeout(r, 3000))]); } catch (e) {}
        try { Object.keys(localStorage).filter(k => /^sb-.*-auth-token/.test(k) || k.startsWith("supabase.auth")).forEach(k => localStorage.removeItem(k)); } catch (e) {}
      },
      async listStudents() {
        let r = await sb.from("students").select(STU_COLS).order("created_at"); if (r.error && /phone|country/i.test(r.error.message)) r = await sb.from("students").select("id,name,notes,active,created_at,created_by,cohort").order("created_at");
        const list = ok(r);
        let w = await sb.rpc("students_written"); if (noFn(w.error)) w = await sb.from("students").select("id,written");
        const m = {}; (ok(w) || []).forEach(x => m[x.id] = x.written); list.forEach(x => { if (x.id in m) x.written = m[x.id]; });
        return list;
      },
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
      async updateRiwaya(id, name) { const r = await sb.from("riwayat").update({ name }).eq("id", id); if (r.error && r.error.code === "23505") throw new Error("الرواية موجودة"); ok(r); },
      async removeRiwaya(id) { const r = await sb.from("riwayat").delete().eq("id", id); if (r.error && (r.error.code === "23503" || /foreign key/i.test(r.error.message))) throw new Error("هذه الرواية مستعملة في اختبارات محفوظة، فلا تُحذف حتى لا تضيع نتائجها. يمكنك تعديل اسمها."); ok(r); },
      async getSettings() { return ok(await sb.from("settings").select("*").eq("id", 1).single()); },
      async saveSettings(patch) { ok(await sb.from("settings").update(Object.assign({ updated_at: new Date().toISOString() }, patch)).eq("id", 1)); },
      async listExaminers() { return ok(await sb.from("examiners").select("*").order("created_at")); },
      async addExaminer(email, name, isAdmin) { ok(await sb.rpc("admin_add_examiner", { p_email: email, p_name: name, p_admin: !!isAdmin })); },
      /* حسابات اللجنة (للحساب الرئيسي؛ والخادم يتحقق) */
      async createAccount(email, login, name, password, perm) {
        return ok(await sb.rpc("admin_create_account", { p_email: email, p_login: login, p_name: name || "", p_password: password,
          p_sessions: !!perm.sessions, p_slots: perm.slots || [], p_certs: !!perm.certs }));
      },
      async updateAccount(userId, name, active, perm) {
        ok(await sb.rpc("admin_update_account", { p_user: userId, p_name: name || null, p_active: !!active,
          p_sessions: !!perm.sessions, p_slots: perm.slots || [], p_certs: !!perm.certs }));
      },
      async setAdmin(userId, on) { ok(await sb.rpc("admin_set_admin", { p_user: userId, p_on: !!on })); },
      async presenceName(id, name) { if (id) ok(await sb.rpc("presence_name", { p_id: id, p_name: name })); },
      async setViewGrades(userId, on) { ok(await sb.from("examiners").update({ can_view_grades: !!on }).eq("user_id", userId)); },
      async setExamOnly(userId, on) { ok(await sb.from("examiners").update({ exam_only: !!on }).eq("user_id", userId)); },
      async setPassword(userId, password) { ok(await sb.rpc("admin_set_password", { p_user: userId, p_password: password })); },
      async listSessions(filter) {
        let q = sb.from("sessions").select("id,student_id,riwaya_id,examiner_id,tester_id,c1_id,c2_id,lessons,status,current_lesson,graded_at,started_at,updated_at").order("started_at", { ascending: false });
        if (filter && filter.studentId) q = q.eq("student_id", filter.studentId);
        if (filter && filter.riwayaId) q = q.eq("riwaya_id", filter.riwayaId);
        if (filter && filter.status) q = q.eq("status", filter.status);
        if (filter && filter.since) q = q.gte("started_at", filter.since);
        return withGrades(ok(await q));
      },
      async createSession(studentId, riwayaId, examinerId) {
        return ok(await sb.from("sessions").insert({ student_id: studentId, riwaya_id: riwayaId, examiner_id: examinerId, tester_id: examinerId }).select(SESS_COLS).single());
      },
      async getSession(id) { return withGrades(ok(await sb.from("sessions").select(SESS_COLS).eq("id", id).single())); },
      async listLiveSessions() { return ok(await sb.from("sessions").select("id,student_id,riwaya_id,examiner_id,tester_id,c1_id,c2_id,status,started_at,display").eq("status", "open").eq("display->>live", "true")); },
      async deleteCertificate(id) {
        const r = await sb.from("certificates").delete().eq("id", id).select("id");
        if (r.error) throw new Error(r.error.message);
        if (!r.data || !r.data.length) throw new Error("ليست لك صلاحية حذف الشهادات، أو لم تُحدَّث قاعدة البيانات بعد (شغّل ملف التحديث في Supabase)");
      },
      async deleteSession(id, opt) {   // تُحذف معه علاماته وسجل درجاته؛ إن صدرت له شهادة فلا يُحذف إلا بعد حذفها
        const c = ok(await sb.from("certificates").select("id,number").eq("session_id", id));
        if (c.length && !(opt && opt.withCerts)) { const e = new Error("صدرت لهذا الاختبار شهادة رقم " + c.map(x => x.number).join("، ") + "، فلا يُحذف إلا بعد حذف الشهادة."); e.certs = c.map(x => x.number); throw e; }
        for (const x of c) await this.deleteCertificate(x.id);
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
      /* درجات الدروس: صف لكل خانة؛ كلٌّ يحفظ صفّه فلا يمحو حفظُ أحدٍ حفظَ غيره */
      /* حالة الخانات بلا أرقام: أيّ خانة حُفظت ومن كتبها (لكل من يعمل في الاختبار) */
      async gradeStatus(sessionId) {
        const r = await sb.rpc("grade_status", { p_session: sessionId });
        if (noFn(r.error)) return ok(await sb.from("lesson_grades").select("lesson,slot,by_user,by_name,updated_at").eq("session_id", sessionId));
        return ok(r);
      },
      async listLessonGrades(sessionId) { return ok(await sb.from("lesson_grades").select("lesson,slot,score,by_user,updated_at").eq("session_id", sessionId)); },
      async listAllLessonGrades() {   // كل درجات الخانات (صفحات من 1000 صف)
        const out = []; for (let i = 0; ; i += 1000) { const r = ok(await sb.from("lesson_grades").select("session_id,lesson,slot,score,by_user").range(i, i + 999)); out.push(...r); if (r.length < 1000) return out; }
      },
      async saveLessonGrade(sessionId, lesson, slot, score, byName) {
        const rr = await sb.rpc("save_lesson_grade", { p_session: sessionId, p_lesson: lesson, p_slot: slot, p_score: score == null ? null : score, p_by_name: byName || null });
        if (!noFn(rr.error)) { if (rr.error && /row-level security|42501/i.test((rr.error.code || "") + " " + rr.error.message)) throw new Error("ليست لك صلاحية الحفظ في هذه الخانة، أو حفظ فيها عضو آخر"); return ok(rr); }
        // قاعدة بيانات لم تُحدَّث بعد: الطريقة السابقة
        if (score == null) {
          const r = ok(await sb.from("lesson_grades").delete().match({ session_id: sessionId, lesson, slot }).select("slot"));
          return r.length ? "cleared" : "none";
        }
        let r = await sb.from("lesson_grades").upsert(Object.assign({ session_id: sessionId, lesson, slot, score }, byName ? { by_name: byName } : {}), { onConflict: "session_id,lesson,slot" }).select("slot");
        if (r.error && byName && /by_name/i.test(r.error.message)) r = await sb.from("lesson_grades").upsert({ session_id: sessionId, lesson, slot, score }, { onConflict: "session_id,lesson,slot" }).select("slot");   // قاعدة بيانات لم تُحدَّث بعد
        if (r.error && /row-level security|42501/i.test((r.error.code || "") + " " + r.error.message)) throw new Error("ليست لك صلاحية الحفظ في هذه الخانة، أو حفظ فيها عضو آخر");
        if (r.error && /lesson_grades|PGRST205|schema cache/i.test(r.error.message) && /exist|find/i.test(r.error.message)) throw new Error("قاعدة البيانات لم تُحدَّث بعد: شغّل ملف «تحديث_حسابات_اللجنة.sql» في Supabase ← SQL Editor");
        ok(r); return "saved";
      },
      async finalizeSession(sessionId, written) { return ok(await sb.rpc("finalize_session", { p_session: sessionId, p_written: written })); },
      /* الاختبار الكتابي */
      async listWrittenExams() { return ok(await sb.from("written_exams").select("*").order("created_at", { ascending: false })); },
      async saveWrittenExam(e) {
        const row = { title: e.title, cohort: e.cohort || "", questions: e.questions || [], updated_at: new Date().toISOString() };
        if ("is_open" in e) row.is_open = !!e.is_open;
        if (e.id) return ok(await sb.from("written_exams").update(row).eq("id", e.id).select().single());
        return ok(await sb.from("written_exams").insert(row).select().single());
      },
      async deleteWrittenExam(id) { ok(await sb.from("written_exams").delete().eq("id", id)); },
      async listWrittenSubs(examId) { return ok(await sb.from("written_submissions").select("*").eq("exam_id", examId).order("submitted_at")); },
      async saveWrittenGrading(subId, grading, status) { ok(await sb.from("written_submissions").update({ grading, status }).eq("id", subId)); },
      async approveWritten(subId, grading) { return ok(await sb.rpc("written_approve", { p_sub: subId, p_grading: grading })); },
      async deleteWrittenSub(id) { ok(await sb.from("written_submissions").delete().eq("id", id)); },
      async writtenExamFor(token) { return ok(await sb.rpc("written_exam_for", { p_token: token })); },
      async writtenSubmit(token, studentId, country, phone, answers) {
        return ok(await sb.rpc("written_submit", { p_token: token, p_student: studentId, p_country: country, p_phone: phone, p_answers: answers }));
      },
      /* من في المنصة الآن، وسجل النشاط (يكتبه الخادم؛ يقرؤه الحساب الرئيسي) */
      async presenceStart(device) { return ok(await sb.rpc("presence_start", { p_device: device })); },
      async presenceTouch(id) { return ok(await sb.rpc("presence_touch", { p_id: id })); },
      async presenceEnd(id) { ok(await sb.rpc("presence_end", { p_id: id })); },
      async logEvent(action, sessionId) { try { await sb.rpc("log_event", { p_action: action, p_session: sessionId || null }); } catch (e) {} },
      async listPresence() { return ok(await sb.from("account_sessions").select("*").order("started_at", { ascending: false }).limit(400)); },
      async listRecentActivity(n) { return ok(await sb.from("activity_log").select("*").order("at", { ascending: false }).limit(n || 12)); },
      async listActivity(userId, from, to) {
        return ok(await sb.from("activity_log").select("*").eq("user_id", userId).gte("at", from).lte("at", to).order("at", { ascending: true }).limit(3000));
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
        d = { users: [{ id: "u-admin", email: "admin@test", pw: "test", name: "المدير", login: "admin@test", admin: true, owner: true, active: true },
                      { id: "u-ex2", email: "ex2@test", pw: "test", name: "ممتحن ثانٍ", login: "ex2@test", admin: false, active: true }],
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
      d.grades = d.grades || []; d.presence = d.presence || []; d.activity = d.activity || [];
      if (changed) localStorage.setItem(KEY, JSON.stringify(d));
      return d;
    }
    const save = d => localStorage.setItem(KEY, JSON.stringify(d));
    const bc = ("BroadcastChannel" in window) ? new BroadcastChannel("exam-mock") : null;
    const wait = () => new Promise(r => setTimeout(r, 40));
    const cur = () => { try { return sessionStorage.getItem("exam-mock-user"); } catch (e) { return null; } };
    function need() { const d = load(); const u = d.users.find(x => x.id === cur() && x.active !== false); if (!u) throw new Error("غير مسجّل أو الحساب معطّل"); return { d, u }; }
    const slotsOf = u => u.admin ? [1, 2, 3] : Array.isArray(u.grade_slots) ? u.grade_slots : u.can_grade ? [1, 2, 3] : [];
    const exOf = u => ({ display_name: u.name, login: u.login, is_admin: !!u.admin, active: u.active !== false, can_sessions: !!u.can_sessions, can_grade: slotsOf(u).length > 0, grade_slots: slotsOf(u), can_certs: !!u.can_certs, can_view_grades: !!u.can_view_grades, exam_only: !!u.exam_only, is_owner: !!(u.owner || u.id === "u-admin"), ui_style: u.ui_style || "", title: u.title || "" });
    const cleanSlots = a => Array.from(new Set((a || []).map(Number).filter(k => k >= 1 && k <= 3))).sort();
    const can = (u, p) => u.active !== false && (u.admin || !!u["can_" + p]);
    const must = (u, p, msg) => { if (!can(u, p)) throw new Error(msg || "ليست لك هذه الصلاحية"); };
    /* «عرض الدرجات والنتائج»: كما في الخادم، من لا يملكها لا تصله أي درجة ولا نتيجة */
    const vg = u => u.active !== false && (u.admin || !!u.can_view_grades);
    const GCOLS = ["written", "oral", "written_max", "oral_max", "lesson_scores"];
    const stripS = (u, x) => { if (!x) return x; const c = JSON.parse(JSON.stringify(x)); if (!vg(u)) GCOLS.forEach(k => delete c[k]); return c; };
    const mustVg = (u, msg) => { if (!vg(u)) throw new Error(msg || "تحتاج صلاحية «عرض الدرجات والنتائج»"); };
    const slotUser = (s, k) => k === 1 ? s.tester_id : k === 2 ? s.c1_id : s.c2_id;   // فارغ = مفتوحة لمن له هذه الخانة
    const lmOf = d => d.settings.lesson_max || {};
    const act = (d, u, action, sid, details, stu) => { const s = sid ? d.sessions.find(x => x.id === sid) : null;
      d.activity.push({ id: d.activity.length + 1, user_id: u.id, at: new Date().toISOString(), action, session_id: sid || null, student_id: stu || (s ? s.student_id : null), details: details || {} }); };
    function recalc(d, s, u) { if (s.status !== "graded") return; const c = computeOral(s, d.grades.filter(g => g.session_id === s.id), lmOf(d)); if (c.complete) { if (u && c.oral !== s.oral) act(d, u, "result_recalc", s.id, { oral: c.oral, old: s.oral }); Object.assign(s, { oral: c.oral, oral_max: c.oral_max, lesson_scores: c.scores }); } }
    return {
      mode: "mock",
      async me() { await wait(); const d = load(); const u = d.users.find(x => x.id === cur()); return u ? userOf(u.id, u.email, u.active !== false ? exOf(u) : null) : null; },
      async signIn(email, pw) { await wait(); const d = load(); const u = d.users.find(x => x.email === email && x.pw === pw); if (!u) throw new Error("Invalid login credentials");
        if (u.active === false) throw new Error("هذا الحساب معطّل. راجع الحساب الرئيسي."); sessionStorage.setItem("exam-mock-user", u.id); return this.me(); },
      async signOut() { sessionStorage.removeItem("exam-mock-user"); },
      async listStudents() { await wait(); const { d, u } = need(); return d.students.map(x => { const c = Object.assign({}, x); if (!vg(u)) delete c.written; return c; }); },
      async addStudents(names, cohort) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); const out = names.map(name => ({ id: uid(), name, cohort: cohort || "", notes: "", active: true, created_at: new Date().toISOString() })); d.students.push(...out); save(d); return out; },
      async updateStudent(id, p) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); const st = d.students.find(s => s.id === id); Object.assign(st, p); act(d, u, "student_edit", null, { name: st.name }, id); save(d); },
      async setWritten(id, written) { if (window.__mockOffline) throw new Error("Failed to fetch"); const { d, u } = need(); must(u, "sessions"); mustVg(u, "درجة الكتابي يدخلها من له صلاحية «عرض الدرجات والنتائج»"); const wm = d.settings.written_max; if (written != null && (written < 0 || written > wm)) throw new Error("درجة الكتابي يجب أن تكون بين 0 و" + wm); const st = d.students.find(s => s.id === id); if (st.written !== written) act(d, u, "written_set", null, { score: written, old: st.written }, id); st.written = written; save(d); },
      async removeStudent(id) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); if (d.sessions.some(x => x.student_id === id)) { d.students.find(s => s.id === id).active = false; save(d); return "hidden"; } d.students = d.students.filter(s => s.id !== id); save(d); return "deleted"; },
      async listRiwayat() { await wait(); return need().d.riwayat; },
      async addRiwaya(name) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); if (d.riwayat.some(r => r.name === name)) throw new Error("الرواية موجودة"); const r = { id: uid(), name }; d.riwayat.push(r); save(d); return r; },
      async updateRiwaya(id, name) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); if (d.riwayat.some(r => r.name === name && r.id !== id)) throw new Error("الرواية موجودة"); d.riwayat.find(r => r.id === id).name = name; save(d); },
      async removeRiwaya(id) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); if (d.sessions.some(x => x.riwaya_id === id)) throw new Error("هذه الرواية مستعملة في اختبارات محفوظة، فلا تُحذف حتى لا تضيع نتائجها. يمكنك تعديل اسمها."); d.riwayat = d.riwayat.filter(r => r.id !== id); save(d); },
      async getSettings() { await wait(); return need().d.settings; },
      async saveSettings(p) { const { d, u } = need(); if (!u.admin) throw new Error("للمدير فقط"); Object.assign(d.settings, p); save(d); },
      async listExaminers() { return need().d.users.map(u => Object.assign({ user_id: u.id, created_at: u.created_at || "" }, exOf(u))); },
      async createAccount(email, login, name, pw, perm) { const { d, u } = need(); if (!u.admin) throw new Error("للحساب الرئيسي فقط");
        if (!String(login || "").trim()) throw new Error("اكتب اسم الدخول"); if (String(pw || "").length < 6) throw new Error("كلمة المرور 6 أحرف أو أرقام على الأقل");
        if (d.users.some(x => x.email === email)) throw new Error("اسم الدخول مستخدم لحساب آخر");
        const sl = cleanSlots(perm.slots);
        const nu = { id: uid(), email, pw, login: login.trim(), name: (name || "").trim() || login.trim(), admin: false, active: true, can_sessions: !!perm.sessions, can_grade: sl.length > 0, grade_slots: sl, can_certs: !!perm.certs, created_at: new Date().toISOString() };
        d.users.push(nu); act(d, u, "account_create", null, { target: nu.id, name: nu.name }); save(d); return nu.id; },
      async setAdmin(id, on) { const { d, u } = need(); if (!(u.admin && (u.owner || u.id === "u-admin"))) throw new Error("يمنح الحساب الرئيسي المالكُ فقط"); if (id === u.id) throw new Error("لا يمكن تغيير حسابك أنت"); const t = d.users.find(x => x.id === id); if (!t || t.owner || t.id === "u-admin") throw new Error("الحساب غير موجود"); t.admin = !!on; if (on) t.active = true; act(d, u, on ? "admin_grant" : "admin_revoke", null, { target: id, name: t.name }); save(d); },
      async presenceName(id, name) { const { d, u } = need(); const n = String(name || "").replace(/\s+/g, " ").trim().slice(0, 80); if (!n) throw new Error("اكتب اسمك الكامل"); const p = d.presence.find(x => x.id === id && x.user_id === u.id); if (p) p.full_name = n; act(d, u, "full_name", null, { name: n }); save(d); },
      async setExamOnly(id, on) { const { d, u } = need(); if (!u.admin) throw new Error("للحساب الرئيسي فقط"); const t = d.users.find(x => x.id === id); if (!t) throw new Error("الحساب غير موجود"); t.exam_only = !!on; save(d); },
      async updateAccount(id, name, active, perm) { const { d, u } = need(); if (!u.admin) throw new Error("للحساب الرئيسي فقط"); const t = d.users.find(x => x.id === id); if (!t) throw new Error("الحساب غير موجود");
        if (t.admin) { if (!active) throw new Error("لا يمكن تعطيل الحساب الرئيسي"); if (name) t.name = name; save(d); return; }
        const sl = cleanSlots(perm.slots), was = t.active !== false;
        Object.assign(t, { name: name || t.name, active: !!active, can_sessions: !!perm.sessions, can_grade: sl.length > 0, grade_slots: sl, can_certs: !!perm.certs });
        act(d, u, was === !!active ? "account_update" : active ? "account_enable" : "account_disable", null, { target: t.id, name: t.name });
        if (!active) d.presence.filter(p => p.user_id === t.id && !p.ended_at).forEach(p => p.ended_at = new Date().toISOString()); save(d); },
      async setPassword(id, pw) { const { d, u } = need(); if (!u.admin) throw new Error("للحساب الرئيسي فقط"); if (String(pw || "").length < 6) throw new Error("كلمة المرور 6 أحرف أو أرقام على الأقل"); const t = d.users.find(x => x.id === id); if (t.admin && t.id !== u.id && !(u.owner || u.id === "u-admin")) throw new Error("كلمة مرور الحساب الرئيسي يغيّرها المالك فقط"); t.pw = pw; act(d, u, "password_reset", null, { target: id, name: t.name }); save(d); },
      async addExaminer(email, name, isAdmin) { const { d } = need(); d.users.push({ id: uid(), email, pw: "test", name, admin: !!isAdmin }); save(d); },
      async listSessions(f) { await wait(); const { d: D0, u: U0 } = need(); let s = D0.sessions.slice(); if (f && f.studentId) s = s.filter(x => x.student_id === f.studentId); if (f && f.riwayaId) s = s.filter(x => x.riwaya_id === f.riwayaId); if (f && f.status) s = s.filter(x => x.status === f.status); if (f && f.since) s = s.filter(x => x.started_at >= f.since); return s.sort((a, b) => b.started_at.localeCompare(a.started_at)).map(x => stripS(U0, x)); },
      async createSession(studentId, riwayaId, examinerId) { const { d, u } = need(); must(u, "sessions"); const s = { id: uid(), student_id: studentId, riwaya_id: riwayaId, examiner_id: u.id, tester_id: u.id, c1_id: null, c2_id: null, lessons: null, status: "open", current_lesson: null, lesson_scores: {}, display_open: true, display_limit: 1, display_token: tok(), display: { shown: false }, written: null, oral: null, started_at: new Date().toISOString(), updated_at: new Date().toISOString() }; d.sessions.push(s); act(d, u, "exam_start", s.id, { riwaya: (d.riwayat.find(r => r.id === riwayaId) || {}).name }); save(d); return s; },
      async getSession(id) { await wait(); const { d, u } = need(); return stripS(u, d.sessions.find(s => s.id === id)); },
      async listLiveSessions() { await wait(); const { d, u } = need(); return d.sessions.filter(x => x.status === "open" && x.display && x.display.live === true).map(x => stripS(u, x)); },
      async deleteCertificate(id) { await wait(); const { d, u } = need(); if (!can(u, "certs")) throw new Error("ليست لك صلاحية حذف الشهادات"); const c = d.certs.find(x => x.id === id); if (!c) throw new Error("الشهادة غير موجودة");
        d.certs = d.certs.filter(x => x.id !== id); act(d, u, "cert_delete", c.session_id, { number: c.number, name: (c.data || {}).name }); save(d); },
      async deleteSession(id, opt) { await wait(); const { d, u } = need(); const s0 = d.sessions.find(x => x.id === id); if (!(u.admin || (s0 && s0.examiner_id === u.id && can(u, "sessions")))) throw new Error("ليست لك صلاحية حذف هذا الاختبار"); const c = d.certs.filter(x => x.session_id === id);
        if (c.length && !(opt && opt.withCerts)) { const e = new Error("صدرت لهذا الاختبار شهادة رقم " + c.map(x => x.number).join("، ") + "، فلا يُحذف إلا بعد حذف الشهادة."); e.certs = c.map(x => x.number); throw e; }
        if (c.length) { if (!can(u, "certs")) throw new Error("ليست لك صلاحية حذف الشهادات"); c.forEach(x => act(d, u, "cert_delete", id, { number: x.number, name: (x.data || {}).name })); d.certs = d.certs.filter(x => x.session_id !== id); }
        act(d, u, "exam_delete", id, { riwaya: s0 ? (d.riwayat.find(r => r.id === s0.riwaya_id) || {}).name : "" });
        d.sessions = d.sessions.filter(s => s.id !== id); d.marks = d.marks.filter(m => m.session_id !== id); d.grades = d.grades.filter(g => g.session_id !== id); save(d); },
      async updateSession(id, p) { if (window.__mockOffline) throw new Error("Failed to fetch"); const { d, u } = need(); must(u, "sessions");
        const keys = Object.keys(p);
        if (!u.admin && keys.some(k => ["written", "oral", "written_max", "oral_max", "status", "lesson_scores", "graded_at", "graded_by"].includes(k))) throw new Error("النتيجة تُحسب من درجات الدروس عند «إنهاء الاختبار»، ولا تُعدَّل مباشرة");
        if (!u.admin && keys.some(k => ["tester_id", "c1_id", "c2_id", "lessons", "examiner_id", "student_id", "riwaya_id"].includes(k))) throw new Error("تعيين المختبِر واللجنة ودروس الاختبار للحساب الرئيسي فقط");
        const s = d.sessions.find(x => x.id === id), nx = Object.assign({}, s, p), t = nx.tester_id || nx.examiner_id;
        if ((t && (t === nx.c1_id || t === nx.c2_id)) || (nx.c1_id && nx.c1_id === nx.c2_id)) throw new Error("لا يشغل شخص واحد دورين في الاختبار نفسه");
        if (["tester_id", "c1_id", "c2_id", "lessons"].some(k => k in p && JSON.stringify(p[k]) !== JSON.stringify(s[k]))) act(d, u, "roles_change", id, { tester: nx.tester_id, c1: nx.c1_id, c2: nx.c2_id, lessons: nx.lessons });
        if ("display_open" in p && p.display_open !== s.display_open) act(d, u, p.display_open ? "screen_open" : "screen_close", id, {});
        Object.assign(s, p, { updated_at: new Date().toISOString() }); save(d); },
      async listMarks(sid) { await wait(); return need().d.marks.filter(m => m.session_id === sid); },
      async setMark(sid, lesson, g, on) { await wait(); if (window.__mockOffline) throw new Error("Failed to fetch"); const { d, u } = need(); must(u, "sessions"); const had = d.marks.some(m => m.session_id === sid && m.lesson === lesson && m.g === g); d.marks = d.marks.filter(m => !(m.session_id === sid && m.lesson === lesson && m.g === g)); if (on) d.marks.push({ session_id: sid, lesson, g }); if (had !== !!on) act(d, u, on ? "mark_add" : "mark_remove", sid, { page: lesson, g }); save(d); },
      async saveGrades(id, w, o, wm, om, by) {   // تصحيح نتيجة قديمة (قبل الخانات الثلاث): للحساب الرئيسي فقط
        const { d, u } = need(); const s = d.sessions.find(x => x.id === id);
        if (!u.admin) throw new Error("النتيجة تُحسب من درجات الدروس عند «إنهاء الاختبار»، ولا تُعدَّل مباشرة");
        if (w > wm || o > om) throw new Error("violates check constraint");
        Object.assign(s, { written: w, oral: o, written_max: wm, oral_max: om, status: "graded", graded_at: new Date().toISOString(), graded_by: by }); d.log.push({ session_id: id, w, o }); save(d);
      },
      async listLessonGrades(sid) { await wait(); const { d, u } = need(); if (!vg(u)) return []; return d.grades.filter(g => g.session_id === sid).map(g => Object.assign({}, g)); },
      async listAllLessonGrades() { await wait(); const { d, u } = need(); if (!vg(u)) return []; return d.grades.map(g => Object.assign({}, g)); },
      async gradeStatus(sid) { await wait(); const { d, u } = need(); return d.grades.filter(g => g.session_id === sid).map(g => ({ lesson: g.lesson, slot: g.slot, by_user: g.by_user, by_name: g.by_name, updated_at: g.updated_at, mine: g.by_user === u.id })); },
      async setViewGrades(id, on) { const { d, u } = need(); if (!u.admin) throw new Error("صلاحية «عرض الدرجات والنتائج» يمنحها الحساب الرئيسي فقط"); const t = d.users.find(x => x.id === id); if (!t) throw new Error("الحساب غير موجود"); t.can_view_grades = !!on; save(d); },
      async saveLessonGrade(sid, lesson, slot, score, byName) { await wait(); if (window.__mockOffline) throw new Error("Failed to fetch"); const { d, u } = need(); const s = d.sessions.find(x => x.id === sid);
        const owner = s ? slotUser(s, slot) : null;
        if (!(u.active !== false && s && slotsOf(u).includes(slot) && (!owner || owner === u.id))) throw new Error("ليست لك صلاحية الحفظ في هذه الخانة");
        const i = d.grades.findIndex(g => g.session_id === sid && g.lesson === lesson && g.slot === slot);
        if (i >= 0 && d.grades[i].by_user !== u.id && owner !== u.id) throw new Error("ليست لك صلاحية الحفظ في هذه الخانة، أو حفظ فيها عضو آخر");
        if (score == null) { if (s.status !== "open") throw new Error("لا تُمسح درجة بعد اعتماد النتيجة"); if (i >= 0) { act(d, u, "grade_clear", sid, { lesson, slot, old: d.grades[i].score }); d.grades.splice(i, 1); save(d); return "cleared"; } return "none"; }
        const mx = maxOf(lmOf(d), lesson); if (mx == null) throw new Error("لم تُحدَّد الدرجة الكاملة للدرس " + lesson + " بعد");
        if (score < 0 || score > mx) throw new Error("الدرجة يجب أن تكون بين 0 و" + mx + " (الدرجة الكاملة للدرس)");
        if (Array.isArray(s.lessons) && !s.lessons.includes(lesson)) throw new Error("الدرس " + lesson + " ليس من دروس هذا الاختبار");
        const lastName = (d.presence.filter(p => p.user_id === u.id && p.full_name).sort((a, b) => b.last_seen.localeCompare(a.last_seen))[0] || {}).full_name || null;
        const row = { session_id: sid, lesson, slot, score, by_user: u.id, by_name: (byName || "").trim().slice(0, 80) || lastName, updated_at: new Date().toISOString() };
        if (i >= 0) { if (d.grades[i].score !== score) act(d, u, "grade_edit", sid, { lesson, slot, score, old: d.grades[i].score }); d.grades[i] = row; } else { act(d, u, "grade_save", sid, { lesson, slot, score }); d.grades.push(row); }
        recalc(d, s, u); save(d); return "saved"; },
      async finalizeSession(sid, w) { await wait(); const { d, u } = need(); must(u, "sessions", "ليس لديك صلاحية إنهاء الاختبار واعتماد النتيجة"); mustVg(u, "اعتماد النتيجة يحتاج صلاحيتي «إدارة جلسات الاختبار» و«عرض الدرجات والنتائج»"); const s = d.sessions.find(x => x.id === sid);
        if (s.status === "graded" && !(u.admin || s.examiner_id === u.id || (s.tester_id || s.examiner_id) === u.id)) throw new Error("ليس لديك صلاحية تعديل هذه النتيجة");
        const wm = d.settings.written_max; if (wm == null) throw new Error("لم تُضبط الدرجة الكاملة للكتابي بعد"); if (w == null || w < 0 || w > wm) throw new Error("درجة الكتابي يجب أن تكون بين 0 و" + wm);
        const c = computeOral(s, d.grades.filter(g => g.session_id === sid), lmOf(d));
        if (!c.complete) throw new Error("لا تُعتمد النتيجة قبل اكتمال درجات الدروس");
        Object.assign(s, { written: w, oral: c.oral, written_max: wm, oral_max: c.oral_max, lesson_scores: c.scores, status: "graded", graded_at: new Date().toISOString(), graded_by: u.id }); d.log.push({ session_id: sid, w, o: c.oral }); act(d, u, "result_approve", sid, { written: w, oral: c.oral, written_max: wm, oral_max: c.oral_max }); save(d);
        return Object.assign({}, c, { written: w, written_max: wm }); },
      async listCertificates(sid) { const { d, u } = need(); if (!vg(u)) return []; return d.certs.filter(c => c.session_id === sid); },
      async listAllCertificates() { const { d, u } = need(); if (!vg(u)) return []; return d.certs.slice().sort((a, b) => b.number - a.number); },
      async listAllMarks() { return need().d.marks.map(m => ({ session_id: m.session_id, lesson: m.lesson })); },
      async issueCertificate(sid, data) { const { d, u } = need(); must(u, "certs", "ليست لك صلاحية إصدار الشهادات"); mustVg(u); if (sid && (d.sessions.find(x => x.id === sid) || {}).status !== "graded") throw new Error("لا تصدر الشهادة قبل اعتماد النتيجة"); d.certNo++; const c = { id: uid(), number: d.certNo, session_id: sid, data, issued_at: new Date().toISOString() }; d.certs.unshift(c); act(d, u, "cert_issue", sid, { number: c.number, name: data && data.name }); save(d); return c; },
      async listWrittenExams() { const { d } = need(); return (d.wx || []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at)); },
      async saveWrittenExam(e) { const { d, u } = need(); must(u, "sessions"); d.wx = d.wx || [];
        let x = e.id ? d.wx.find(y => y.id === e.id) : null;
        if (!x) { x = { id: uid(), token: tok(), is_open: false, created_by: u.id, created_at: new Date().toISOString() }; d.wx.push(x); }
        Object.assign(x, { title: e.title, cohort: e.cohort || "", questions: e.questions || [], updated_at: new Date().toISOString() }); if ("is_open" in e) x.is_open = !!e.is_open; save(d); return Object.assign({}, x); },
      async deleteWrittenExam(id) { const { d, u } = need(); must(u, "sessions"); d.wx = (d.wx || []).filter(x => x.id !== id); d.ws = (d.ws || []).filter(x => x.exam_id !== id); save(d); },
      async listWrittenSubs(eid) { const { d, u } = need(); if (!vg(u)) return []; return (d.ws || []).filter(x => x.exam_id === eid).map(x => JSON.parse(JSON.stringify(x))); },
      async saveWrittenGrading(id, grading, status) { const { d, u } = need(); must(u, "sessions"); mustVg(u); Object.assign(d.ws.find(x => x.id === id), { grading, status }); save(d); },
      async approveWritten(id, grading) { const { d, u } = need(); must(u, "sessions", "ليست لك صلاحية اعتماد التصحيح"); mustVg(u, "اعتماد التصحيح يحتاج صلاحية «عرض الدرجات والنتائج»"); const w = d.ws.find(x => x.id === id), e = d.wx.find(x => x.id === w.exam_id);
        let sc = 0, tot = 0; for (const q of e.questions) { const mx = +q.points || 0, g = grading[q.id]; tot += mx; if (!g || typeof g.points !== "number") throw new Error("لم تُصحَّح كل الأسئلة بعد"); if (g.points < 0 || g.points > mx) throw new Error("درجة السؤال يجب أن تكون بين 0 و" + mx); sc += g.points; }
        const wm = d.settings.written_max; const wr = tot > 0 ? Math.round(sc / tot * wm * 100) / 100 : 0;
        Object.assign(w, { grading, score: sc, total: tot, status: "approved", approved_by: u.id, approved_at: new Date().toISOString() });
        d.students.find(s => s.id === w.student_id).written = wr; act(d, u, "written_approve", null, { exam: e.title, score: sc, total: tot, written: wr, student: w.student_id }); save(d);
        return { score: sc, total: tot, written: wr, written_max: wm }; },
      async deleteWrittenSub(id) { const { d, u } = need(); must(u, "sessions"); mustVg(u); const w = d.ws.find(x => x.id === id); if (w) act(d, u, "written_reset", null, {}, w.student_id); d.ws = d.ws.filter(x => x.id !== id); save(d); },
      async writtenExamFor(token) { await wait(); const d = load(); const e = (d.wx || []).find(x => x.token === token); if (!e) return null; if (!e.is_open) return { closed: true, title: e.title };
        return { title: e.title, questions: e.questions.map(q => ({ id: q.id, type: q.type || "text", text: q.text, options: q.options || [], points: q.points })),
          students: d.students.filter(s => s.active !== false && (!e.cohort || (s.cohort || "") === e.cohort)).map(s => ({ id: s.id, name: s.name, done: (d.ws || []).some(w => w.exam_id === e.id && w.student_id === s.id) })) }; },
      async writtenSubmit(token, sid, country, phone, answers) { await wait(); const d = load(); d.ws = d.ws || []; const e = (d.wx || []).find(x => x.token === token);
        if (!e) throw new Error("رابط الاختبار غير صالح"); if (!e.is_open) throw new Error("الاختبار مغلق الآن");
        const st = d.students.find(s => s.id === sid && s.active !== false && (!e.cohort || (s.cohort || "") === e.cohort)); if (!st) throw new Error("اختر اسمك من القائمة");
        if (d.ws.some(w => w.exam_id === e.id && w.student_id === sid)) throw new Error("أُرسل اختبار بهذا الاسم من قبل. إن لم تكن أنت من أرسله فأخبر الممتحن.");
        if (!String(country || "").trim()) throw new Error("اكتب اسم بلدك"); const ph = String(phone || "").replace(/[^0-9+]/g, "");
        if (!/^\+[0-9]{8,15}$/.test(ph)) throw new Error("اكتب رقم الواتساب مع رمز الدولة، مثل +9665xxxxxxxx");
        const g = {}; let tot = 0; e.questions.forEach(q => { tot += +q.points || 0; if (q.type === "mcq") { const a = answers[q.id], okk = a != null && String(a) === String(q.correct);
          g[q.id] = { correct: okk, points: okk ? +q.points || 0 : 0, correction: okk ? "" : "الصحيح: " + ((q.options || [])[+q.correct] || ""), auto: true }; } });
        d.ws.push({ id: uid(), exam_id: e.id, student_id: sid, country: country.trim(), phone: ph, answers, grading: g, status: "submitted", score: null, total: tot, submitted_at: new Date().toISOString() });
        st.country = country.trim(); st.phone = ph; save(d); return { ok: true }; },
      async presenceStart(device) { const d = load(); const u = d.users.find(x => x.id === cur() && x.active !== false); if (!u) return null; const now = Date.now();
        d.presence.filter(p => p.user_id === u.id && !p.ended_at && now - Date.parse(p.last_seen) > 60000).forEach(p => p.ended_at = p.last_seen);
        const p = { id: uid(), user_id: u.id, started_at: new Date().toISOString(), last_seen: new Date().toISOString(), ended_at: null, device: String(device || "").slice(0, 120) };
        d.presence.push(p); act(d, u, "login", null, { device: p.device }); save(d); return p.id; },
      async presenceTouch(id) { const d = load(); const u = d.users.find(x => x.id === cur() && x.active !== false); if (!u) return false; const p = d.presence.find(x => x.id === id && x.user_id === u.id && !x.ended_at && Date.now() - Date.parse(x.last_seen) < 60000); if (!p) return false; p.last_seen = new Date().toISOString(); save(d); return true; },
      async presenceEnd(id) { const d = load(); const p = d.presence.find(x => x.id === id && !x.ended_at); if (!p) return; const u = d.users.find(x => x.id === p.user_id); p.ended_at = p.last_seen = new Date().toISOString(); if (u) act(d, u, "logout", null, {}); save(d); },
      async logEvent(action, sid) { try { const { d, u } = need(); if (!["open_exam", "leave_exam"].includes(action)) return; act(d, u, action, sid, {}); save(d); } catch (e) {} },
      async listPresence() { const { d, u } = need(); if (!u.admin) return []; return d.presence.slice().sort((a, b) => b.started_at.localeCompare(a.started_at)); },
      async listRecentActivity(n) { const { d, u } = need(); if (!u.admin) return []; return d.activity.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, n || 12); },
      async listActivity(userId, from, to) { const { d, u } = need(); if (!u.admin) return []; return d.activity.filter(a => a.user_id === userId && a.at >= from && a.at <= to); },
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
      async kickViewers(sid) { const { u } = need(); must(u, "sessions"); const d = load(); d.viewers = (d.viewers || []).filter(v => v.sid !== sid); save(d); },
    };
  }

  window.ExamApi = {
    configured: configured || MOCK,
    mock: MOCK,
    computeOral, includedLessons,
    create() {
      if (MOCK) return mockApi();
      if (!configured) return null;
      if (!window.supabase) throw new Error("تعذّر تحميل مكتبة الاتصال بالخادم. تأكد من الإنترنت ثم أعد تحميل الصفحة.");
      return supaApi();
    }
  };
})();
