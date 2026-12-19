-- منصة اختبار حلقة التهجي — قاعدة البيانات والصلاحيات (Supabase / PostgreSQL)
-- الصق هذا الملف كله في Supabase ← SQL Editor ← New query، ثم اضغط Run.
-- يمكن تشغيله أكثر من مرة دون أن يحذف بيانات موجودة.
-- في آخر الملف سطر واحد فيه بريد المدير: غيّره إلى بريدك قبل التشغيل.

create extension if not exists pgcrypto;

-- ───────────── الممتحنون ─────────────
create table if not exists public.examiners (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now()
);

-- حسابات اللجنة: الحساب معطّل = لا يقرأ ولا يكتب شيئًا فورًا (الصلاحيات تُقرأ من هنا في كل طلب)
alter table public.examiners add column if not exists login        text;
alter table public.examiners add column if not exists active       boolean not null default true;
alter table public.examiners add column if not exists can_sessions boolean not null default false;  -- إدارة جلسات الاختبار
alter table public.examiners add column if not exists can_grade    boolean not null default false;  -- إدخال درجته في خانته
alter table public.examiners add column if not exists can_certs    boolean not null default false;  -- إصدار الشهادات
-- الخانات التي يكتب فيها الحساب: 1 المختبِر، 2 لجنة ١، 3 لجنة ٢ (يختارها الحساب الرئيسي)
alter table public.examiners add column if not exists grade_slots  smallint[] not null default '{}';
alter table public.examiners add column if not exists exam_only    boolean not null default false;  -- يرى تبويب الاختبار فقط
update public.examiners set grade_slots = '{1,2,3}' where can_grade and grade_slots = '{}';

create or replace function public.is_examiner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners where user_id = auth.uid() and active)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners where user_id = auth.uid() and is_admin and active)
$$;

-- تعديل مباشر من محرّر SQL في Supabase (صاحب قاعدة البيانات، لا مستخدم من المنصة)
create or replace function public.db_owner_context() returns boolean language sql stable as $$
  select auth.uid() is null and coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon')
$$;

-- صلاحية بعينها: sessions | grade | certs (الحساب الرئيسي له كل الصلاحيات)
create or replace function public.can(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners e where e.user_id = auth.uid() and e.active and
    (e.is_admin or case p when 'sessions' then e.can_sessions when 'grade' then coalesce(array_length(e.grade_slots, 1), 0) > 0 when 'certs' then e.can_certs else false end))
$$;

-- ───────────── الروايات والطلاب والإعدادات ─────────────
create table if not exists public.riwayat (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.students (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  notes      text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.students add column if not exists cohort text not null default '';
alter table public.students add column if not exists written numeric;   -- درجة الكتابي تُدخل قبل الاختبار

-- الدرجة الكاملة لكل قسم يضبطها المدير؛ لا قيمة افتراضية ولا حدّ نجاح
create table if not exists public.settings (
  id            int primary key default 1 check (id = 1),
  written_max   numeric check (written_max > 0),
  oral_max      numeric check (oral_max > 0),
  cert_template jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;
-- درجة كل درس (رقم الدرس → من كم)؛ والشفاهي النهائي = مجموع درجات الدروس محوَّلًا إلى oral_max
alter table public.settings add column if not exists lesson_max jsonb not null default '{}'::jsonb;

-- ───────────── جلسات الاختبار ─────────────
create table if not exists public.sessions (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.students(id) on delete restrict,
  riwaya_id      uuid not null references public.riwayat(id) on delete restrict,
  examiner_id    uuid not null default auth.uid() references auth.users(id),
  status         text not null default 'open' check (status in ('open', 'graded')),
  current_lesson text,
  -- رمز شاشة الطالب: 48 حرفًا عشوائيًا، لا يُخمَّن
  display_token  text not null unique default encode(gen_random_bytes(24), 'hex'),
  -- ما يراه الطالب فقط: الدرس ورقم المربع وهل الكلمة معروضة
  display        jsonb not null default '{"shown": false}'::jsonb,
  written        numeric,
  oral           numeric,
  written_max    numeric,
  oral_max       numeric,
  graded_at      timestamptz,
  graded_by      uuid references auth.users(id),
  started_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint written_ok check (written is null or (written >= 0 and written <= written_max)),
  constraint oral_ok    check (oral    is null or (oral    >= 0 and oral    <= oral_max))
);
alter table public.sessions add column if not exists lesson_scores jsonb not null default '{}'::jsonb;
-- أدوار الجلسة يعيّنها الحساب الرئيسي: المختبِر (فارغ = من أنشأ الجلسة)، لجنة ١، لجنة ٢
alter table public.sessions add column if not exists tester_id uuid references auth.users(id);
alter table public.sessions add column if not exists c1_id     uuid references auth.users(id);
alter table public.sessions add column if not exists c2_id     uuid references auth.users(id);
-- الدروس الداخلة في الاختبار (فارغ = كل درس له درجة كاملة)
alter table public.sessions add column if not exists lessons   int[];
create index if not exists sessions_student on public.sessions (student_id, riwaya_id, started_at desc);

-- المربعات المعلَّمة: صف لكل مربع (الدرس + رقم المربع)
create table if not exists public.marks (
  session_id uuid not null references public.sessions(id) on delete cascade,
  lesson     text not null,
  g          int  not null,
  created_at timestamptz not null default now(),
  primary key (session_id, lesson, g)
);

-- سجلّ كل حفظ أو تعديل للدرجات
create table if not exists public.grade_log (
  id         bigint generated always as identity primary key,
  session_id uuid not null references public.sessions(id) on delete cascade,
  written    numeric, oral numeric, written_max numeric, oral_max numeric,
  by_user    uuid default auth.uid(),
  at         timestamptz not null default now()
);

-- الشهادات الصادرة
create table if not exists public.certificates (
  id         uuid primary key default gen_random_uuid(),
  number     bigint generated always as identity,
  session_id uuid references public.sessions(id) on delete restrict,   -- فارغ = شهادة يدوية
  data       jsonb not null,
  issued_by  uuid default auth.uid(),
  issued_at  timestamptz not null default now()
);

-- ───────────── قواعد الحفظ ─────────────
create or replace function public.touch_updated() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists sessions_touch on public.sessions;
create trigger sessions_touch before update on public.sessions for each row execute function public.touch_updated();

-- لا يشغل شخص واحد دورين في الجلسة نفسها
create or replace function public.check_roles(t uuid, a uuid, b uuid) returns void language plpgsql as $$
begin
  if (t is not null and (t = a or t = b)) or (a is not null and a = b) then
    raise exception 'لا يشغل شخص واحد دورين في الاختبار نفسه';
  end if;
end $$;

-- النتيجة لا تُكتب مباشرة: تُحسب على الخادم من درجات الدروس عند «إنهاء الاختبار».
-- والأدوار ودروس الاختبار يعيّنها الحساب الرئيسي وحده.
create or replace function public.guard_grades() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.grading', true), '') <> '1' and not public.db_owner_context() then
    if (new.written, new.oral, new.written_max, new.oral_max, new.status, new.lesson_scores, new.graded_at, new.graded_by)
       is distinct from (old.written, old.oral, old.written_max, old.oral_max, old.status, old.lesson_scores, old.graded_at, old.graded_by)
       and not public.is_admin() then
      raise exception 'النتيجة تُحسب من درجات الدروس عند «إنهاء الاختبار»، ولا تُعدَّل مباشرة';
    end if;
    if (new.tester_id, new.c1_id, new.c2_id, new.lessons, new.examiner_id, new.student_id, new.riwaya_id)
       is distinct from (old.tester_id, old.c1_id, old.c2_id, old.lessons, old.examiner_id, old.student_id, old.riwaya_id)
       and not public.is_admin() then
      raise exception 'تعيين المختبِر واللجنة ودروس الاختبار للحساب الرئيسي فقط';
    end if;
  end if;
  perform public.check_roles(coalesce(new.tester_id, new.examiner_id), new.c1_id, new.c2_id);
  return new;
end $$;
drop trigger if exists sessions_guard on public.sessions;
create trigger sessions_guard before update on public.sessions for each row execute function public.guard_grades();

-- جلسة جديدة: تبدأ مفتوحة بلا نتيجة، ومن غير الحساب الرئيسي لا تعيين للجنة
create or replace function public.guard_session_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and not public.db_owner_context() then
    if new.c1_id is not null or new.c2_id is not null or new.lessons is not null
       or (new.tester_id is not null and new.tester_id <> auth.uid()) then
      raise exception 'تعيين المختبِر واللجنة ودروس الاختبار للحساب الرئيسي فقط';
    end if;
    new.status := 'open'; new.written := null; new.oral := null; new.written_max := null; new.oral_max := null;
    new.lesson_scores := '{}'::jsonb; new.graded_at := null; new.graded_by := null;
  end if;
  perform public.check_roles(coalesce(new.tester_id, new.examiner_id), new.c1_id, new.c2_id);
  return new;
end $$;
drop trigger if exists sessions_guard_ins on public.sessions;
create trigger sessions_guard_ins before insert on public.sessions for each row execute function public.guard_session_insert();

-- درجة الكتابي يدخلها من له إدارة الجلسات؛ وبقية بيانات الطالب للحساب الرئيسي
create or replace function public.guard_students() returns trigger
language plpgsql security definer set search_path = public as $$
declare wm numeric;
begin
  if not public.is_admin() and not public.db_owner_context() and (new.name, new.notes, new.active, new.cohort, new.created_by)
     is distinct from (old.name, old.notes, old.active, old.cohort, old.created_by) then
    raise exception 'تعديل بيانات الطلاب للحساب الرئيسي فقط';
  end if;
  select written_max into wm from public.settings where id = 1;
  if new.written is not null and (new.written < 0 or (wm is not null and new.written > wm)) then
    raise exception 'درجة الكتابي يجب أن تكون بين 0 و%', wm;
  end if;
  return new;
end $$;
drop trigger if exists students_guard on public.students;
create trigger students_guard before update on public.students for each row execute function public.guard_students();

-- ───────────── الصلاحيات (RLS) ─────────────
alter table public.examiners    enable row level security;
alter table public.riwayat      enable row level security;
alter table public.students     enable row level security;
alter table public.settings     enable row level security;
alter table public.sessions     enable row level security;
alter table public.marks        enable row level security;
alter table public.grade_log    enable row level security;
alter table public.certificates enable row level security;

do $$ declare t text; begin
  foreach t in array array['examiners','riwayat','students','settings','sessions','marks','grade_log','certificates'] loop
    execute format('drop policy if exists ex_read on public.%I', t);
    execute format('create policy ex_read on public.%I for select to authenticated using (public.is_examiner())', t);
  end loop;
end $$;

-- المدير فقط: الممتحنون، الروايات، الطلاب، الإعدادات
do $$ declare t text; begin
  foreach t in array array['examiners','riwayat','students','settings'] loop
    execute format('drop policy if exists admin_write on public.%I', t);
    execute format('create policy admin_write on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- كل ممتحن: الجلسات والعلامات والدرجات والشهادات
-- كل حساب يقرأ (عرض فقط)؛ والكتابة بحسب صلاحياته، ويتحقق منها الخادم في كل طلب
drop policy if exists ex_ins on public.sessions;
create policy ex_ins on public.sessions for insert to authenticated with check (public.can('sessions') and examiner_id = auth.uid());
drop policy if exists ex_del_sess on public.sessions;   -- حذف اختبار: الحساب الرئيسي، أو من أنشأه وله إدارة الجلسات
create policy ex_del_sess on public.sessions for delete to authenticated using (public.is_admin() or (examiner_id = auth.uid() and public.can('sessions')));
drop policy if exists ex_upd on public.sessions;
create policy ex_upd on public.sessions for update to authenticated using (public.can('sessions')) with check (public.can('sessions'));

-- درجة الكتابي قبل الاختبار (لمن له إدارة الجلسات)
drop policy if exists ex_students_upd on public.students;
create policy ex_students_upd on public.students for update to authenticated using (public.can('sessions')) with check (public.can('sessions'));

drop policy if exists ex_marks on public.marks;
create policy ex_marks on public.marks for all to authenticated using (public.can('sessions')) with check (public.can('sessions'));

drop policy if exists ex_log on public.grade_log;
create policy ex_log on public.grade_log for insert to authenticated with check (public.can('sessions'));

-- الشهادة: لمن له صلاحية الشهادات، وللاختبار المعتمدة نتيجته فقط (أو شهادة يدوية)
alter table public.certificates alter column session_id drop not null;   -- الشهادات اليدوية
drop policy if exists ex_cert on public.certificates;
create policy ex_cert on public.certificates for insert to authenticated with check (public.can('certs') and
  (session_id is null or exists (select 1 from public.sessions s where s.id = session_id and s.status = 'graded')));

-- ───────────── شاشة الطالب ─────────────
-- الممتحن يفتح الرابط أو يغلقه، ويحدد كم جهازًا يفتحه في وقت واحد
alter table public.sessions add column if not exists display_open  boolean not null default true;
alter table public.sessions add column if not exists display_limit int     not null default 1;
do $$ begin
  alter table public.sessions add constraint display_limit_ok check (display_limit between 1 and 20);
exception when duplicate_object then null; end $$;

create table if not exists public.display_viewers (
  session_id uuid not null references public.sessions(id) on delete cascade,
  viewer     text not null,
  last_seen  timestamptz not null default now(),
  primary key (session_id, viewer)
);
alter table public.display_viewers enable row level security;
drop policy if exists ex_read on public.display_viewers;
create policy ex_read on public.display_viewers for select to authenticated using (public.is_examiner());
drop policy if exists ex_del on public.display_viewers;
create policy ex_del on public.display_viewers for delete to authenticated using (public.can('sessions'));

-- الطالب لا يقرأ أي جدول؛ يأخذ بالرمز ما يُعرض عليه فقط (الدرس والمربعات)، بلا اسم ولا درجات،
-- وبشرط أن يكون الرابط مفتوحًا وأن يكون في العدد المسموح به من الأجهزة
drop function if exists public.display_for(text);
create or replace function public.display_for(p_token text, p_viewer text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s record; n int;
begin
  if length(coalesce(p_token, '')) < 40 or length(coalesce(p_viewer, '')) not between 16 and 64 then return null; end if;
  select id, display, display_open, display_limit into s from public.sessions where display_token = p_token;
  if not found then return null; end if;
  if not s.display_open then
    delete from public.display_viewers where session_id = s.id;
    return jsonb_build_object('closed', true);
  end if;
  perform pg_advisory_xact_lock(hashtext(s.id::text));
  delete from public.display_viewers where session_id = s.id and last_seen < now() - interval '10 seconds';
  if exists (select 1 from public.display_viewers where session_id = s.id and viewer = p_viewer) then
    update public.display_viewers set last_seen = now() where session_id = s.id and viewer = p_viewer;
  else
    select count(*) into n from public.display_viewers where session_id = s.id;
    if n >= s.display_limit then return jsonb_build_object('full', true); end if;
    insert into public.display_viewers (session_id, viewer) values (s.id, p_viewer) on conflict do nothing;
  end if;
  return s.display;
end $$;
revoke all on function public.display_for(text, text) from public;
grant execute on function public.display_for(text, text) to anon, authenticated;

-- إضافة ممتحن بالبريد (للمدير): ينشئ المدير الحساب أولًا في Authentication ← Users
create or replace function public.admin_add_examiner(p_email text, p_name text, p_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'للمدير فقط'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'لا يوجد حساب بهذا البريد في Authentication ← Users'; end if;
  insert into public.examiners (user_id, display_name, is_admin) values (uid, coalesce(p_name, ''), coalesce(p_admin, false))
  on conflict (user_id) do update set display_name = excluded.display_name, is_admin = excluded.is_admin;
end $$;
revoke all on function public.admin_add_examiner(text, text, boolean) from public;
grant execute on function public.admin_add_examiner(text, text, boolean) to authenticated;

create or replace function public.my_email() returns text
language sql stable security definer set search_path = public as $$ select email from auth.users where id = auth.uid() $$;
grant execute on function public.my_email() to authenticated;

-- ───────────── درجات الدروس: ثلاث خانات لكل درس ─────────────
-- صف لكل (جلسة، درس، خانة): 1 المختبِر، 2 لجنة ١، 3 لجنة ٢.
-- كل عضو يكتب صفّه وحده، فإذا حفظ اثنان في الوقت نفسه لا يمحو أحدهما الآخر.
create table if not exists public.lesson_grades (
  session_id uuid     not null references public.sessions(id) on delete cascade,
  lesson     int      not null check (lesson between 1 and 99),
  slot       smallint not null check (slot between 1 and 3),
  score      numeric  not null check (score >= 0),
  by_user    uuid     not null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (session_id, lesson, slot)
);
alter table public.lesson_grades enable row level security;

-- يكتب الحساب في خانة إذا كانت من خاناته، ولم تُعيَّن في هذا الاختبار لشخص آخر
create or replace function public.can_grade_slot(p_session uuid, p_slot int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.examiners e, public.sessions s
     where e.user_id = auth.uid() and e.active and s.id = p_session
       and (e.is_admin or p_slot = any(e.grade_slots))
       and coalesce(case p_slot when 1 then s.tester_id when 2 then s.c1_id when 3 then s.c2_id end, auth.uid()) = auth.uid())
$$;
-- تعديل درجة محفوظة: لصاحب الخانة المعيَّن، أو لمن حفظها إن لم تُعيَّن الخانة. لا يعدّل أحد درجة غيره.
create or replace function public.can_edit_grade(p_session uuid, p_slot int, p_by uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_grade_slot(p_session, p_slot) and (p_by = auth.uid() or exists (
    select 1 from public.sessions s where s.id = p_session and
      case p_slot when 1 then s.tester_id when 2 then s.c1_id when 3 then s.c2_id end = auth.uid()))
$$;

drop policy if exists lg_read on public.lesson_grades;
create policy lg_read on public.lesson_grades for select to authenticated using (public.is_examiner());
drop policy if exists lg_ins on public.lesson_grades;
create policy lg_ins on public.lesson_grades for insert to authenticated with check (public.can_grade_slot(session_id, slot));
drop policy if exists lg_upd on public.lesson_grades;
create policy lg_upd on public.lesson_grades for update to authenticated using (public.can_edit_grade(session_id, slot, by_user)) with check (public.can_grade_slot(session_id, slot));
drop policy if exists lg_del on public.lesson_grades;
create policy lg_del on public.lesson_grades for delete to authenticated using (public.can_edit_grade(session_id, slot, by_user)
  and exists (select 1 from public.sessions s where s.id = session_id and s.status = 'open'));

-- الدروس الداخلة في الاختبار: المحددة للجلسة، وإلا كل درس له درجة كاملة
create or replace function public.session_lessons(p_lessons int[], p_max jsonb) returns int[]
language sql immutable as $$
  select coalesce(case when p_lessons is not null then (select array_agg(distinct x order by x) from unnest(p_lessons) x)
    else (select array_agg(k::int order by k::int) from jsonb_each_text(coalesce(p_max, '{}'::jsonb)) e(k, v)
          where k ~ '^[0-9]+$' and v ~ '^[0-9]+(\.[0-9]+)?$' and v::numeric > 0) end, '{}'::int[])
$$;

-- قبل الحفظ: الدرجة بين 0 والدرجة الكاملة للدرس، والدرس من دروس الاختبار، ويُسجَّل من حفظها
create or replace function public.check_lesson_grade() returns trigger
language plpgsql security definer set search_path = public as $$
declare mx numeric; inc int[];
begin
  new.by_user := auth.uid(); new.updated_at := now();
  select nullif(lesson_max->>new.lesson::text, '')::numeric into mx from public.settings where id = 1;
  if mx is null then raise exception 'لم تُحدَّد الدرجة الكاملة للدرس % بعد', new.lesson; end if;
  if new.score < 0 or new.score > mx then raise exception 'الدرجة يجب أن تكون بين 0 و% (الدرجة الكاملة للدرس)', mx; end if;
  select lessons into inc from public.sessions where id = new.session_id;
  if inc is not null and not (new.lesson = any(inc)) then raise exception 'الدرس % ليس من دروس هذا الاختبار', new.lesson; end if;
  return new;
end $$;
drop trigger if exists lesson_grades_check on public.lesson_grades;
create trigger lesson_grades_check before insert or update on public.lesson_grades for each row execute function public.check_lesson_grade();

-- حساب الشفاهي من درجات الدروس: معدّل الدرس = مجموع الخانات الثلاث ÷ 3، والشفاهي = مجموع المعدّلات
-- (بلا تقريب قبل الجمع). الخانة الفارغة ليست صفرًا: الدرس الناقص يُذكر ولا تُعتمد النتيجة.
create or replace function public.compute_oral(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s record; mxj jsonb; inc int[]; L int; mx numeric; total numeric := 0; omax numeric := 0;
        scores jsonb := '{}'::jsonb; missing jsonb := '[]'::jsonb; n int; sm numeric; have int[];
begin
  if not public.is_examiner() and coalesce(current_setting('app.grading', true), '') <> '1' then return null; end if;
  select * into s from public.sessions where id = p_session; if not found then return null; end if;
  select lesson_max into mxj from public.settings where id = 1;
  inc := public.session_lessons(s.lessons, mxj);
  foreach L in array inc loop
    mx := nullif(mxj->>L::text, '')::numeric;
    select count(*), coalesce(sum(score), 0), coalesce(array_agg(slot::int), '{}'::int[]) into n, sm, have
      from public.lesson_grades where session_id = p_session and lesson = L;
    if mx is null then
      missing := missing || jsonb_build_array(jsonb_build_object('lesson', L, 'slots', '[]'::jsonb, 'nomax', true));
    elsif n < 3 then
      missing := missing || jsonb_build_array(jsonb_build_object('lesson', L, 'slots',
        (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(array[1, 2, 3]) x where not (x = any(have)))));
    else
      total := total + sm; omax := omax + mx; scores := scores || jsonb_build_object(L::text, sm / 3);
    end if;
  end loop;
  return jsonb_build_object('lessons', to_jsonb(inc),
    'complete', jsonb_array_length(missing) = 0 and coalesce(array_length(inc, 1), 0) > 0,
    'oral', total / 3, 'oral_max', omax, 'scores', scores, 'missing', missing);
end $$;
revoke all on function public.compute_oral(uuid) from public, anon;
grant execute on function public.compute_oral(uuid) to authenticated;

create or replace function public.missing_text(m jsonb) returns text language sql immutable as $$
  select string_agg('الدرس ' || (x->>'lesson') || case when (x->>'nomax') = 'true' then ' (بلا درجة كاملة)' else ' (' ||
    (select string_agg(case v::int when 1 then 'المختبِر' when 2 then 'لجنة ١' else 'لجنة ٢' end, '، ') from jsonb_array_elements_text(x->'slots') v) || ')' end, '، ')
  from jsonb_array_elements(m) x
$$;

-- إنهاء الاختبار واعتماد النتيجة: يحسبها الخادم من درجات الدروس، ويرفض إن نقصت درجة
create or replace function public.finalize_session(p_session uuid, p_written numeric) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s record; c jsonb; wmax numeric;
begin
  if not public.can('sessions') then raise exception 'ليس لديك صلاحية إنهاء الاختبار واعتماد النتيجة'; end if;
  select * into s from public.sessions where id = p_session for update;
  if not found then raise exception 'الاختبار غير موجود'; end if;
  if s.status = 'graded' and not (public.is_admin() or s.examiner_id = auth.uid() or coalesce(s.tester_id, s.examiner_id) = auth.uid()) then
    raise exception 'ليس لديك صلاحية تعديل هذه النتيجة';
  end if;
  select written_max into wmax from public.settings where id = 1;
  if wmax is null then raise exception 'لم تُضبط الدرجة الكاملة للكتابي بعد'; end if;
  if p_written is null or p_written < 0 or p_written > wmax then raise exception 'درجة الكتابي يجب أن تكون بين 0 و%', wmax; end if;
  c := public.compute_oral(p_session);
  if c is null or not (c->>'complete')::boolean then
    raise exception 'لا تُعتمد النتيجة قبل اكتمال درجات الدروس. ينقص: %', coalesce(public.missing_text(c->'missing'), 'لم تُحدَّد دروس الاختبار');
  end if;
  perform set_config('app.grading', '1', true);
  update public.sessions set written = p_written, oral = (c->>'oral')::numeric, written_max = wmax, oral_max = (c->>'oral_max')::numeric,
         lesson_scores = c->'scores', status = 'graded', graded_at = now(), graded_by = auth.uid() where id = p_session;
  perform set_config('app.grading', '', true);
  insert into public.grade_log (session_id, written, oral, written_max, oral_max)
    values (p_session, p_written, (c->>'oral')::numeric, wmax, (c->>'oral_max')::numeric);
  return c || jsonb_build_object('written', p_written, 'written_max', wmax);
end $$;
revoke all on function public.finalize_session(uuid, numeric) from public, anon;
grant execute on function public.finalize_session(uuid, numeric) to authenticated;

-- بعد اعتماد النتيجة: إن عُدّلت درجة درس يُعاد حساب الشفاهي والمجموع تلقائيًا
create or replace function public.after_lesson_grade() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.session_id, old.session_id); c jsonb;
begin
  if exists (select 1 from public.sessions where id = sid and status = 'graded') then
    perform set_config('app.grading', '1', true);
    c := public.compute_oral(sid);
    if (c->>'complete')::boolean then
      update public.sessions set oral = (c->>'oral')::numeric, oral_max = (c->>'oral_max')::numeric, lesson_scores = c->'scores' where id = sid;
    end if;
    perform set_config('app.grading', '', true);
  end if;
  return null;
end $$;
drop trigger if exists lesson_grades_after on public.lesson_grades;
create trigger lesson_grades_after after insert or update or delete on public.lesson_grades for each row execute function public.after_lesson_grade();

-- ───────────── حسابات اللجنة (للحساب الرئيسي) ─────────────
-- كلمة المرور تُحفظ مشفّرة في نظام الدخول ولا تُقرأ ولا تُعرض بعد حفظها
drop function if exists public.admin_create_account(text, text, text, text, boolean, boolean, boolean);
create or replace function public.admin_create_account(p_email text, p_login text, p_name text, p_password text,
  p_sessions boolean, p_slots int[], p_certs boolean) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare uid uuid := gen_random_uuid(); em text := lower(btrim(coalesce(p_email, ''))); c text;
        sl smallint[] := (select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') from unnest(coalesce(p_slots, '{}')) x where x between 1 and 3);
begin
  if not public.is_admin() then raise exception 'للحساب الرئيسي فقط'; end if;
  if coalesce(btrim(p_login), '') = '' then raise exception 'اكتب اسم الدخول'; end if;
  if em !~ '^[^@[:space:]]+@[^@[:space:]]+$' then raise exception 'اسم الدخول غير صالح'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'كلمة المرور 6 أحرف أو أرقام على الأقل'; end if;
  if exists (select 1 from auth.users where lower(email) = em) then raise exception 'اسم الدخول مستخدم لحساب آخر'; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name', coalesce(p_name, '')), now(), now());
  -- نظام الدخول يحتاج هذه الحقول نصًا فارغًا لا NULL
  for c in select column_name from information_schema.columns where table_schema = 'auth' and table_name = 'users'
           and column_name in ('confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change',
                               'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token') loop
    execute format('update auth.users set %I = coalesce(%I, '''') where id = $1', c, c) using uid;
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'identities' and column_name = 'provider_id') then
    execute 'insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
             values (gen_random_uuid(), $1, $1::text, $2, ''email'', now(), now(), now())'
      using uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false);
  else
    execute 'insert into auth.identities (id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
             values ($1::text, $1, $2, ''email'', now(), now(), now())'
      using uid, jsonb_build_object('sub', uid::text, 'email', em);
  end if;
  insert into public.examiners (user_id, display_name, login, is_admin, active, can_sessions, can_grade, grade_slots, can_certs)
  values (uid, coalesce(nullif(btrim(p_name), ''), btrim(p_login)), btrim(p_login), false, true,
          coalesce(p_sessions, false), coalesce(array_length(sl, 1), 0) > 0, sl, coalesce(p_certs, false));
  return uid;
end $$;
revoke all on function public.admin_create_account(text, text, text, text, boolean, int[], boolean) from public, anon;
grant execute on function public.admin_create_account(text, text, text, text, boolean, int[], boolean) to authenticated;

create or replace function public.admin_set_password(p_user uuid, p_password text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'للحساب الرئيسي فقط'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'كلمة المرور 6 أحرف أو أرقام على الأقل'; end if;
  if not exists (select 1 from public.examiners where user_id = p_user) then raise exception 'الحساب غير موجود'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
  insert into public.activity_log (user_id, action, details)
  values (auth.uid(), 'password_reset', jsonb_build_object('target', p_user, 'name', (select display_name from public.examiners where user_id = p_user)));
end $$;
revoke all on function public.admin_set_password(uuid, text) from public, anon;
grant execute on function public.admin_set_password(uuid, text) to authenticated;

-- الصلاحيات والتفعيل: تسري فورًا لأن الخادم يقرؤها في كل طلب. التعطيل يمنع الدخول أيضًا، ولا يحذف شيئًا.
drop function if exists public.admin_update_account(uuid, text, boolean, boolean, boolean, boolean);
create or replace function public.admin_update_account(p_user uuid, p_name text, p_active boolean,
  p_sessions boolean, p_slots int[], p_certs boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t record;
        sl smallint[] := (select coalesce(array_agg(distinct x::smallint order by x::smallint), '{}') from unnest(coalesce(p_slots, '{}')) x where x between 1 and 3);
begin
  if not public.is_admin() then raise exception 'للحساب الرئيسي فقط'; end if;
  select * into t from public.examiners where user_id = p_user;
  if not found then raise exception 'الحساب غير موجود'; end if;
  if t.is_admin then
    if not coalesce(p_active, true) then raise exception 'لا يمكن تعطيل الحساب الرئيسي'; end if;
    update public.examiners set display_name = coalesce(nullif(btrim(p_name), ''), display_name) where user_id = p_user;
    return;
  end if;
  update public.examiners set display_name = coalesce(nullif(btrim(p_name), ''), display_name), active = coalesce(p_active, active),
         can_sessions = coalesce(p_sessions, false), can_grade = coalesce(array_length(sl, 1), 0) > 0, grade_slots = sl,
         can_certs = coalesce(p_certs, false)
   where user_id = p_user;
  update auth.users set banned_until = case when coalesce(p_active, true) then null else now() + interval '100 years' end where id = p_user;
  if not coalesce(p_active, true) then   -- إنهاء جلسات الدخول المفتوحة
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id = $1' using p_user::text; end if;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
  end if;
end $$;
revoke all on function public.admin_update_account(uuid, text, boolean, boolean, int[], boolean) from public, anon;
grant execute on function public.admin_update_account(uuid, text, boolean, boolean, int[], boolean) to authenticated;

-- ───────────── من في المنصة الآن، وسجل ما فعله كل حساب ─────────────
-- جلسة دخول لكل جهاز: تبدأ عند الدخول، ويجدّدها الجهاز كل ثوانٍ، وتنتهي عند الخروج
-- (أو تُعدّ منتهية إذا انقطعت أكثر من دقيقة). يقرؤها الحساب الرئيسي وحده.
create table if not exists public.account_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  ended_at   timestamptz,
  device     text not null default ''
);
create index if not exists account_sessions_user on public.account_sessions (user_id, started_at desc);
alter table public.account_sessions enable row level security;
drop policy if exists as_read on public.account_sessions;
create policy as_read on public.account_sessions for select to authenticated using (public.is_admin());

-- سجل النشاط: يكتبه الخادم وحده (من قواعد الحفظ)، فلا يُزوَّر ولا يُحذف من المنصة
create table if not exists public.activity_log (
  id         bigint generated always as identity primary key,
  user_id    uuid,
  at         timestamptz not null default now(),
  action     text not null,
  session_id uuid,          -- الاختبار (بلا ربط، حتى يبقى السجل لو حُذف الاختبار)
  student_id uuid,
  details    jsonb not null default '{}'::jsonb
);
create index if not exists activity_log_user on public.activity_log (user_id, at);
alter table public.activity_log enable row level security;
drop policy if exists al_read on public.activity_log;
create policy al_read on public.activity_log for select to authenticated using (public.is_admin());

create or replace function public.log_act(p_action text, p_session uuid, p_details jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.activity_log (user_id, action, session_id, student_id, details)
  values (auth.uid(), p_action, p_session, (select student_id from public.sessions where id = p_session), coalesce(p_details, '{}'::jsonb));
end $$;
revoke all on function public.log_act(text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.presence_start(p_device text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.is_examiner() then return null; end if;
  update public.account_sessions set ended_at = last_seen
   where user_id = auth.uid() and ended_at is null and last_seen < now() - interval '1 minute';
  insert into public.account_sessions (user_id, device) values (auth.uid(), left(coalesce(p_device, ''), 120)) returning id into pid;
  perform public.log_act('login', null, jsonb_build_object('device', left(coalesce(p_device, ''), 120)));
  return pid;
end $$;
create or replace function public.presence_touch(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_examiner() then return false; end if;
  update public.account_sessions set last_seen = now()
   where id = p_id and user_id = auth.uid() and ended_at is null and last_seen > now() - interval '1 minute';
  return found;
end $$;
create or replace function public.presence_end(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.account_sessions set ended_at = now(), last_seen = now() where id = p_id and user_id = auth.uid() and ended_at is null;
  if found then perform public.log_act('logout', null, '{}'::jsonb); end if;
end $$;
-- أحداث يبلّغ عنها الجهاز (فتح اختبار أو الخروج منه) — أسماء محددة فقط
create or replace function public.log_event(p_action text, p_session uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_examiner() or p_action not in ('open_exam', 'leave_exam') then return; end if;
  perform public.log_act(p_action, p_session, '{}'::jsonb);
end $$;
revoke all on function public.presence_start(text) from public, anon;
revoke all on function public.presence_touch(uuid) from public, anon;
revoke all on function public.presence_end(uuid) from public, anon;
revoke all on function public.log_event(text, uuid) from public, anon;
grant execute on function public.presence_start(text) to authenticated;
grant execute on function public.presence_touch(uuid) to authenticated;
grant execute on function public.presence_end(uuid) to authenticated;
grant execute on function public.log_event(text, uuid) to authenticated;

-- قواعد تسجيل النشاط على الخادم
create or replace function public.act_lesson_grade() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_act('grade_save', new.session_id, jsonb_build_object('lesson', new.lesson, 'slot', new.slot, 'score', new.score));
  elsif tg_op = 'UPDATE' then
    if new.score is distinct from old.score then
      perform public.log_act('grade_edit', new.session_id, jsonb_build_object('lesson', new.lesson, 'slot', new.slot, 'score', new.score, 'old', old.score));
    end if;
  elsif exists (select 1 from public.sessions where id = old.session_id) then   -- لا يُسجَّل ما يُحذف مع حذف الاختبار
    perform public.log_act('grade_clear', old.session_id, jsonb_build_object('lesson', old.lesson, 'slot', old.slot, 'old', old.score));
  end if;
  return null;
end $$;
drop trigger if exists lesson_grades_act on public.lesson_grades;
create trigger lesson_grades_act after insert or update or delete on public.lesson_grades for each row execute function public.act_lesson_grade();

create or replace function public.act_mark() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform public.log_act('mark_add', new.session_id, jsonb_build_object('page', new.lesson, 'g', new.g));
  elsif exists (select 1 from public.sessions where id = old.session_id) then
    perform public.log_act('mark_remove', old.session_id, jsonb_build_object('page', old.lesson, 'g', old.g)); end if;
  return null;
end $$;
drop trigger if exists marks_act on public.marks;
create trigger marks_act after insert or delete on public.marks for each row execute function public.act_mark();

create or replace function public.act_session() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.activity_log (user_id, action, session_id, student_id, details)
    values (auth.uid(), 'exam_start', new.id, new.student_id, jsonb_build_object('riwaya', (select name from public.riwayat where id = new.riwaya_id)));
  elsif tg_op = 'DELETE' then
    insert into public.activity_log (user_id, action, session_id, student_id, details)
    values (auth.uid(), 'exam_delete', old.id, old.student_id, jsonb_build_object('riwaya', (select name from public.riwayat where id = old.riwaya_id)));
  else
    if new.status = 'graded' and (old.status <> 'graded' or new.written is distinct from old.written) then
      perform public.log_act('result_approve', new.id, jsonb_build_object('written', new.written, 'oral', new.oral, 'written_max', new.written_max, 'oral_max', new.oral_max));
    elsif new.status = 'graded' and new.oral is distinct from old.oral then
      perform public.log_act('result_recalc', new.id, jsonb_build_object('oral', new.oral, 'old', old.oral));
    end if;
    if (new.tester_id, new.c1_id, new.c2_id, new.lessons) is distinct from (old.tester_id, old.c1_id, old.c2_id, old.lessons) then
      perform public.log_act('roles_change', new.id, jsonb_build_object('tester', new.tester_id, 'c1', new.c1_id, 'c2', new.c2_id, 'lessons', to_jsonb(new.lessons)));
    end if;
    if new.display_open is distinct from old.display_open then
      perform public.log_act(case when new.display_open then 'screen_open' else 'screen_close' end, new.id, '{}'::jsonb);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists sessions_act on public.sessions;
create trigger sessions_act after insert or update or delete on public.sessions for each row execute function public.act_session();

create or replace function public.act_certificate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.log_act('cert_issue', new.session_id, jsonb_build_object('number', new.number, 'name', new.data->>'name'));
  return null;
end $$;
drop trigger if exists certificates_act on public.certificates;
create trigger certificates_act after insert on public.certificates for each row execute function public.act_certificate();

create or replace function public.act_student() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;
  if new.written is distinct from old.written then
    insert into public.activity_log (user_id, action, student_id, details) values (auth.uid(), 'written_set', new.id, jsonb_build_object('score', new.written, 'old', old.written));
  end if;
  if (new.name, new.cohort, new.active) is distinct from (old.name, old.cohort, old.active) then
    insert into public.activity_log (user_id, action, student_id, details) values (auth.uid(), 'student_edit', new.id, jsonb_build_object('name', new.name));
  end if;
  return null;
end $$;
drop trigger if exists students_act on public.students;
create trigger students_act after update on public.students for each row execute function public.act_student();

-- تغييرات الحسابات (من الحساب الرئيسي) تُسجَّل أيضًا
create or replace function public.act_examiner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.activity_log (user_id, action, details) values (auth.uid(), 'account_create', jsonb_build_object('target', new.user_id, 'name', new.display_name));
  elsif new.active is distinct from old.active then
    insert into public.activity_log (user_id, action, details) values (auth.uid(), case when new.active then 'account_enable' else 'account_disable' end, jsonb_build_object('target', new.user_id, 'name', new.display_name));
    if not new.active then update public.account_sessions set ended_at = now() where user_id = new.user_id and ended_at is null; end if;
  elsif (new.can_sessions, new.grade_slots, new.can_certs, new.display_name) is distinct from (old.can_sessions, old.grade_slots, old.can_certs, old.display_name) then
    insert into public.activity_log (user_id, action, details) values (auth.uid(), 'account_update', jsonb_build_object('target', new.user_id, 'name', new.display_name));
  end if;
  return null;
end $$;
drop trigger if exists examiners_act on public.examiners;
create trigger examiners_act after insert or update on public.examiners for each row execute function public.act_examiner();

-- ───────────── الاختبار الكتابي ─────────────
-- بيانات الطالب التي يكتبها في الاختبار الكتابي: البلد (للشهادة) ورقم الواتساب (لإرسال التصحيح)
alter table public.students add column if not exists country text;
alter table public.students add column if not exists phone   text;

-- الاختبار: أسئلته وإجاباته النموذجية (لا يراها الطالب)، ورابط واحد يفتحه الممتحن ويغلقه
create table if not exists public.written_exams (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  cohort     text not null default '',
  questions  jsonb not null default '[]'::jsonb,   -- [{id, type: text|mcq, text, model, options, correct, points}]
  token      text not null unique default encode(gen_random_bytes(24), 'hex'),
  is_open    boolean not null default false,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.written_exams enable row level security;
drop policy if exists we_read on public.written_exams;
create policy we_read on public.written_exams for select to authenticated using (public.is_examiner());
drop policy if exists we_write on public.written_exams;
create policy we_write on public.written_exams for all to authenticated using (public.can('sessions')) with check (public.can('sessions'));

-- تسليم الطالب: مرة واحدة لكل طالب في كل اختبار. التصحيح يقترحه ChatGPT ثم يعتمده الممتحن.
create table if not exists public.written_submissions (
  id           uuid primary key default gen_random_uuid(),
  exam_id      uuid not null references public.written_exams(id) on delete cascade,
  student_id   uuid not null references public.students(id) on delete restrict,
  country      text not null default '',
  phone        text not null default '',
  answers      jsonb not null default '{}'::jsonb,     -- {qid: إجابة}
  grading      jsonb not null default '{}'::jsonb,     -- {qid: {correct, points, correction}}
  status       text not null default 'submitted' check (status in ('submitted', 'graded', 'approved')),
  score        numeric,
  total        numeric,
  submitted_at timestamptz not null default now(),
  approved_by  uuid references auth.users(id),
  approved_at  timestamptz,
  unique (exam_id, student_id)
);
alter table public.written_submissions enable row level security;
drop policy if exists ws_read on public.written_submissions;
create policy ws_read on public.written_submissions for select to authenticated using (public.is_examiner());
drop policy if exists ws_upd on public.written_submissions;
create policy ws_upd on public.written_submissions for update to authenticated using (public.can('sessions')) with check (public.can('sessions'));
drop policy if exists ws_del on public.written_submissions;
create policy ws_del on public.written_submissions for delete to authenticated using (public.can('sessions'));

-- الأسئلة كما يراها الطالب: بلا إجابات نموذجية ولا الإجابة الصحيحة
create or replace function public.written_public_questions(q jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'type', coalesce(x->>'type', 'text'), 'text', x->>'text',
    'options', coalesce(x->'options', '[]'::jsonb), 'points', x->'points') order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(q, '[]'::jsonb)) with ordinality as t(x, ord)
$$;

-- صفحة الطالب (بلا دخول): الاختبار برابطه، وأسماء الدفعة
create or replace function public.written_exam_for(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e record;
begin
  select * into e from public.written_exams where token = p_token;
  if not found then return null; end if;
  if not e.is_open then return jsonb_build_object('closed', true, 'title', e.title); end if;
  return jsonb_build_object('title', e.title, 'questions', public.written_public_questions(e.questions),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name,
                   'done', exists (select 1 from public.written_submissions w where w.exam_id = e.id and w.student_id = s.id)) order by s.created_at), '[]'::jsonb)
                 from public.students s where s.active and (e.cohort = '' or coalesce(s.cohort, '') = e.cohort)));
end $$;
grant execute on function public.written_exam_for(text) to anon, authenticated;

-- إرسال الاختبار: مرة واحدة لكل طالب، والاختيار من متعدد يُصحَّح فورًا
create or replace function public.written_submit(p_token text, p_student uuid, p_country text, p_phone text, p_answers jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare e record; ph text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); q jsonb; g jsonb := '{}'::jsonb; a text; tot numeric := 0;
begin
  select * into e from public.written_exams where token = p_token;
  if not found then raise exception 'رابط الاختبار غير صالح'; end if;
  if not e.is_open then raise exception 'الاختبار مغلق الآن'; end if;
  if not exists (select 1 from public.students s where s.id = p_student and s.active and (e.cohort = '' or coalesce(s.cohort, '') = e.cohort)) then
    raise exception 'اختر اسمك من القائمة'; end if;
  if exists (select 1 from public.written_submissions where exam_id = e.id and student_id = p_student) then
    raise exception 'أُرسل اختبار بهذا الاسم من قبل. إن لم تكن أنت من أرسله فأخبر الممتحن.'; end if;
  if coalesce(btrim(p_country), '') = '' then raise exception 'اكتب اسم بلدك'; end if;
  if ph !~ '^\+[0-9]{8,15}$' then raise exception 'اكتب رقم الواتساب مع رمز الدولة، مثل +9665xxxxxxxx'; end if;
  if pg_column_size(p_answers) > 200000 then raise exception 'الإجابات طويلة جدًا'; end if;
  for q in select * from jsonb_array_elements(e.questions) loop
    tot := tot + coalesce((q->>'points')::numeric, 0);
    if coalesce(q->>'type', 'text') = 'mcq' then
      a := p_answers->>(q->>'id');
      g := g || jsonb_build_object(q->>'id', jsonb_build_object('correct', a is not null and a = q->>'correct',
             'points', case when a is not null and a = q->>'correct' then coalesce((q->>'points')::numeric, 0) else 0 end,
             'correction', case when a is not null and a = q->>'correct' then '' else 'الصحيح: ' || coalesce(q->'options'->>((q->>'correct')::int), '') end, 'auto', true));
    end if;
  end loop;
  insert into public.written_submissions (exam_id, student_id, country, phone, answers, grading, total)
  values (e.id, p_student, left(btrim(p_country), 60), ph, coalesce(p_answers, '{}'::jsonb), g, tot);
  update public.students set country = left(btrim(p_country), 60), phone = ph where id = p_student;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.written_submit(text, uuid, text, text, jsonb) to anon, authenticated;

-- اعتماد التصحيح: يحسب الخادم الدرجة من التصحيح، وينقلها إلى درجة الكتابي للطالب
create or replace function public.written_approve(p_sub uuid, p_grading jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare w record; e record; q jsonb; gq jsonb; pts numeric; mx numeric; sc numeric := 0; tot numeric := 0; wm numeric; wr numeric; missing text[] := '{}';
begin
  if not public.can('sessions') then raise exception 'ليست لك صلاحية اعتماد التصحيح'; end if;
  select * into w from public.written_submissions where id = p_sub for update; if not found then raise exception 'التسليم غير موجود'; end if;
  select * into e from public.written_exams where id = w.exam_id;
  for q in select * from jsonb_array_elements(e.questions) loop
    mx := coalesce((q->>'points')::numeric, 0); tot := tot + mx; gq := p_grading->(q->>'id');
    if gq is null or gq->'points' is null or jsonb_typeof(gq->'points') <> 'number' then missing := missing || (q->>'id');
    else pts := (gq->>'points')::numeric;
      if pts < 0 or pts > mx then raise exception 'درجة السؤال يجب أن تكون بين 0 و%', mx; end if;
      sc := sc + pts; end if;
  end loop;
  if array_length(missing, 1) > 0 then raise exception 'لم تُصحَّح كل الأسئلة بعد'; end if;
  select written_max into wm from public.settings where id = 1;
  if wm is null then raise exception 'لم تُضبط الدرجة الكاملة للكتابي بعد'; end if;
  wr := case when tot > 0 then round(sc / tot * wm, 2) else 0 end;
  update public.written_submissions set grading = p_grading, score = sc, total = tot, status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_sub;
  update public.students set written = wr where id = w.student_id;
  perform public.log_act('written_approve', null, jsonb_build_object('exam', e.title, 'score', sc, 'total', tot, 'written', wr, 'student', w.student_id));
  return jsonb_build_object('score', sc, 'total', tot, 'written', wr, 'written_max', wm);
end $$;
revoke all on function public.written_approve(uuid, jsonb) from public, anon;
grant execute on function public.written_approve(uuid, jsonb) to authenticated;

-- سجل النشاط: التسليمات والاعتماد
create or replace function public.act_written() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' and auth.uid() is not null then
    insert into public.activity_log (user_id, action, student_id, details) values (auth.uid(), 'written_reset', old.student_id, jsonb_build_object('exam', (select title from public.written_exams where id = old.exam_id)));
  end if;
  return null;
end $$;
drop trigger if exists written_act on public.written_submissions;
create trigger written_act after delete on public.written_submissions for each row execute function public.act_written();

-- ───────────── حساب رئيسي ثانٍ مطابق للمالك، والاسم الثلاثي عند الدخول ─────────────
-- المالك (الحساب الأول) وحده يمنح «الحساب الرئيسي» لحساب آخر أو ينزعه. الحساب الرئيسي الثاني له كل شيء
-- (الإعدادات والإدارة)، لكنه لا يغيّر المالك ولا يحذفه ولا يغيّر كلمة مروره، ولا يمنح أحدًا صلاحية رئيسية.
alter table public.examiners       add column if not exists is_owner  boolean not null default false;
alter table public.account_sessions add column if not exists full_name text;   -- الاسم الثلاثي لمن دخل في هذه المرة
alter table public.lesson_grades    add column if not exists by_name   text;   -- الاسم الثلاثي لمن كتب الدرجة

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners where user_id = auth.uid() and is_owner and is_admin and active)
$$;
grant execute on function public.is_owner() to authenticated;

create or replace function public.guard_examiners() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.db_owner_context() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.is_owner or (old.is_admin and not public.is_owner()) then raise exception 'لا يُحذف الحساب الرئيسي'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.is_owner then raise exception 'غير مسموح'; end if;
    if new.is_admin and not public.is_owner() then raise exception 'الحساب الرئيسي يمنحه المالك فقط'; end if;
    return new;
  end if;
  if new.is_owner is distinct from old.is_owner then raise exception 'غير مسموح'; end if;
  if new.is_admin is distinct from old.is_admin and not public.is_owner() then raise exception 'الحساب الرئيسي يمنحه المالك فقط'; end if;
  if old.is_admin and old.user_id <> auth.uid() and not public.is_owner()
     and (new.active, new.login, new.can_sessions, new.grade_slots, new.can_certs, new.exam_only)
         is distinct from (old.active, old.login, old.can_sessions, old.grade_slots, old.can_certs, old.exam_only) then
    raise exception 'لا يُعدَّل حساب رئيسي آخر إلا من المالك';
  end if;
  return new;
end $$;
drop trigger if exists examiners_guard on public.examiners;
create trigger examiners_guard before insert or update or delete on public.examiners for each row execute function public.guard_examiners();

create or replace function public.admin_set_admin(p_user uuid, p_on boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'يمنح الحساب الرئيسي المالكُ فقط'; end if;
  if p_user = auth.uid() then raise exception 'لا يمكن تغيير حسابك أنت'; end if;
  update public.examiners set is_admin = coalesce(p_on, false), active = case when p_on then true else active end
   where user_id = p_user and not is_owner;
  if not found then raise exception 'الحساب غير موجود'; end if;
  if p_on then update auth.users set banned_until = null where id = p_user; end if;
  perform public.log_act(case when p_on then 'admin_grant' else 'admin_revoke' end, null,
    jsonb_build_object('target', p_user, 'name', (select display_name from public.examiners where user_id = p_user)));
end $$;
revoke all on function public.admin_set_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;

-- كلمة مرور حساب رئيسي لا يغيّرها إلا المالك (أو صاحبها)
create or replace function public.admin_set_password(p_user uuid, p_password text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'للحساب الرئيسي فقط'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'كلمة المرور 6 أحرف أو أرقام على الأقل'; end if;
  if not exists (select 1 from public.examiners where user_id = p_user) then raise exception 'الحساب غير موجود'; end if;
  if p_user <> auth.uid() and not public.is_owner() and exists (select 1 from public.examiners where user_id = p_user and is_admin) then
    raise exception 'كلمة مرور الحساب الرئيسي يغيّرها المالك فقط';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
  insert into public.activity_log (user_id, action, details)
  values (auth.uid(), 'password_reset', jsonb_build_object('target', p_user, 'name', (select display_name from public.examiners where user_id = p_user)));
end $$;

-- الاسم الكامل لهذه المرة من الدخول (يُقبل أي اسم)
create or replace function public.presence_name(p_id uuid, p_name text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare n text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80);
begin
  if not public.is_examiner() then return; end if;
  if n = '' then raise exception 'اكتب اسمك الكامل'; end if;
  update public.account_sessions set full_name = n where id = p_id and user_id = auth.uid();
  perform public.log_act('full_name', null, jsonb_build_object('name', n));
end $$;
revoke all on function public.presence_name(uuid, text) from public, anon;
grant execute on function public.presence_name(uuid, text) to authenticated;

-- تُحفظ مع كل درجة الاسم الثلاثي لمن كتبها (من الجهاز، أو من آخر دخول له)
create or replace function public.check_lesson_grade() returns trigger
language plpgsql security definer set search_path = public as $$
declare mx numeric; inc int[];
begin
  new.by_user := auth.uid(); new.updated_at := now();
  new.by_name := nullif(left(btrim(coalesce(new.by_name, '')), 80), '');
  if new.by_name is null then
    select full_name into new.by_name from public.account_sessions
     where user_id = auth.uid() and full_name is not null order by last_seen desc limit 1;
  end if;
  select nullif(lesson_max->>new.lesson::text, '')::numeric into mx from public.settings where id = 1;
  if mx is null then raise exception 'لم تُحدَّد الدرجة الكاملة للدرس % بعد', new.lesson; end if;
  if new.score < 0 or new.score > mx then raise exception 'الدرجة يجب أن تكون بين 0 و% (الدرجة الكاملة للدرس)', mx; end if;
  select lessons into inc from public.sessions where id = new.session_id;
  if inc is not null and not (new.lesson = any(inc)) then raise exception 'الدرس % ليس من دروس هذا الاختبار', new.lesson; end if;
  return new;
end $$;

-- ───────────── حذف الشهادة (ثم يمكن حذف اختبارها) ─────────────
-- يحذف الشهادة من له صلاحية إصدار الشهادات أو الحساب الرئيسي، ويُسجَّل الحذف في النشاط.
drop policy if exists ex_cert_del on public.certificates;
create policy ex_cert_del on public.certificates for delete to authenticated using (public.can('certs'));
create or replace function public.act_certificate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform public.log_act('cert_delete', old.session_id, jsonb_build_object('number', old.number, 'name', old.data->>'name'));
    return null;
  end if;
  perform public.log_act('cert_issue', new.session_id, jsonb_build_object('number', new.number, 'name', new.data->>'name'));
  return null;
end $$;
drop trigger if exists certificates_act on public.certificates;
create trigger certificates_act after insert or delete on public.certificates for each row execute function public.act_certificate();

-- ───────────── الدرس التاسع صار صفحة واحدة ─────────────
-- علامات الجزء الثاني (الشدة مع التنوين) تنتقل إلى الصفحة الواحدة بعد مربعات الجزء الأول (36 مربعًا)، فلا يضيع شيء.
update public.marks set lesson = 'lesson09-shadda-1.html', g = g + 36 where lesson = 'lesson09-shadda-2.html';
update public.sessions set current_lesson = 'lesson09-shadda-1.html' where current_lesson = 'lesson09-shadda-2.html';

-- ───────────── واجهة خاصة لحساب الإدارة العليا ─────────────
-- ui_style = 'director' يعرض لوحة القيادة الخاصة، و title هي الصفة التي تظهر تحت الاسم.
-- لا يغيّرهما إلا المالك (أو من Supabase مباشرة)، فلا يمنح أحدٌ نفسه هذه الواجهة.
alter table public.examiners add column if not exists ui_style text not null default '';
alter table public.examiners add column if not exists title    text not null default '';
create or replace function public.guard_examiners_ui() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.db_owner_context() or public.is_owner() then return new; end if;
  if tg_op = 'INSERT' then
    if coalesce(new.ui_style, '') <> '' or coalesce(new.title, '') <> '' then raise exception 'الواجهة الخاصة يمنحها المالك فقط'; end if;
  elsif (new.ui_style, new.title) is distinct from (old.ui_style, old.title) then
    raise exception 'الواجهة الخاصة يمنحها المالك فقط';
  end if;
  return new;
end $$;
drop trigger if exists examiners_guard_ui on public.examiners;
create trigger examiners_guard_ui before insert or update on public.examiners for each row execute function public.guard_examiners_ui();

-- ───────────── صلاحية «عرض الدرجات والنتائج» ─────────────
-- الدرجات ومعدّلات الدروس والكتابي والشفاهي والنتيجة والشهادات والتقارير لا يقرؤها إلا الحساب الرئيسي،
-- أو حساب مُنح هذه الصلاحية (المصحّح). يُطبَّق المنع هنا في قاعدة البيانات نفسها، لا في الواجهة فقط:
-- عضو اللجنة والمختبِر يكتب كلٌّ درجته في خانته، ولا تصله أي درجة محفوظة، حتى درجته هو.
alter table public.examiners add column if not exists can_view_grades boolean not null default false;

create or replace function public.can_view_grades() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners where user_id = auth.uid() and active and (is_admin or can_view_grades))
$$;
grant execute on function public.can_view_grades() to authenticated;

create or replace function public.can(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners e where e.user_id = auth.uid() and e.active and
    (e.is_admin or case p when 'sessions' then e.can_sessions when 'grade' then coalesce(array_length(e.grade_slots, 1), 0) > 0
                          when 'certs' then e.can_certs when 'grades' then e.can_view_grades else false end))
$$;

-- منح الصلاحية أو سحبها: للحساب الرئيسي وحده، ولا يعدّل حساب رئيسي آخر إلا المالك
create or replace function public.guard_examiners_vg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.db_owner_context() then return new; end if;
  if (tg_op = 'INSERT' and new.can_view_grades) or (tg_op = 'UPDATE' and new.can_view_grades is distinct from old.can_view_grades) then
    if not public.is_admin() then raise exception 'صلاحية «عرض الدرجات والنتائج» يمنحها الحساب الرئيسي فقط'; end if;
    if tg_op = 'UPDATE' and old.is_admin and old.user_id <> auth.uid() and not public.is_owner() then raise exception 'لا يُعدَّل حساب رئيسي آخر إلا من المالك'; end if;
  end if;
  return new;
end $$;
drop trigger if exists examiners_guard_vg on public.examiners;
create trigger examiners_guard_vg before insert or update on public.examiners for each row execute function public.guard_examiners_vg();

-- درجات الدروس: يقرؤها المصحّح وحده
drop policy if exists lg_read on public.lesson_grades;
create policy lg_read on public.lesson_grades for select to authenticated using (public.can_view_grades());

-- حالة الخانات لمن يعمل في الاختبار: أيّ خانة حُفظت، ومن كتبها، ومتى — بلا أي رقم
create or replace function public.grade_status(p_session uuid)
returns table (lesson int, slot smallint, by_user uuid, by_name text, updated_at timestamptz, mine boolean)
language sql stable security definer set search_path = public as $$
  select g.lesson, g.slot, g.by_user, g.by_name, g.updated_at, g.by_user = auth.uid()
    from public.lesson_grades g where g.session_id = p_session and public.is_examiner()
$$;
revoke all on function public.grade_status(uuid) from public, anon;
grant execute on function public.grade_status(uuid) to authenticated;

-- حفظ درجة في خانة (أو مسحها بـ null): نفس شروط الكتابة السابقة، ولا يعيد أي رقم.
-- يقفل صف الاختبار أولًا، فإذا حفظ اثنان في اللحظة نفسها يُنفَّذ الحفظان بالتتابع، ولا يضيع أحدهما.
create or replace function public.save_lesson_grade(p_session uuid, p_lesson int, p_slot int, p_score numeric, p_by_name text default null)
returns text language plpgsql volatile security definer set search_path = public as $$
declare st text; prev uuid; nm text := nullif(left(btrim(coalesce(p_by_name, '')), 80), '');
begin
  if not public.is_examiner() then raise exception 'ليس لديك صلاحية'; end if;
  if p_slot not between 1 and 3 then raise exception 'خانة غير صحيحة'; end if;
  select status into st from public.sessions where id = p_session for update;
  if not found then raise exception 'الاختبار غير موجود'; end if;
  select by_user into prev from public.lesson_grades where session_id = p_session and lesson = p_lesson and slot = p_slot;
  if found then
    if not public.can_edit_grade(p_session, p_slot, prev) then raise exception 'ليست لك صلاحية الحفظ في هذه الخانة، أو حفظ فيها عضو آخر'; end if;
    if p_score is null then
      if st <> 'open' then raise exception 'لا تُمسح درجة بعد اعتماد النتيجة'; end if;
      delete from public.lesson_grades where session_id = p_session and lesson = p_lesson and slot = p_slot;
      return 'cleared';
    end if;
    update public.lesson_grades set score = p_score, by_name = coalesce(nm, by_name)
     where session_id = p_session and lesson = p_lesson and slot = p_slot;
    return 'saved';
  end if;
  if p_score is null then return 'none'; end if;
  if not public.can_grade_slot(p_session, p_slot) then raise exception 'ليست لك صلاحية الحفظ في هذه الخانة، أو حفظ فيها عضو آخر'; end if;
  insert into public.lesson_grades (session_id, lesson, slot, score, by_name) values (p_session, p_lesson, p_slot, p_score, nm);
  return 'saved';
end $$;
revoke all on function public.save_lesson_grade(uuid, int, int, numeric, text) from public, anon;
grant execute on function public.save_lesson_grade(uuid, int, int, numeric, text) to authenticated;

-- حساب الشفاهي: للمصحّح (أو داخل الاعتماد وإعادة الحساب)
create or replace function public.compute_oral_ok() returns boolean language sql stable security definer set search_path = public as $$
  select public.can_view_grades() or coalesce(current_setting('app.grading', true), '') = '1' or public.db_owner_context()
$$;
do $$ declare src text; begin
  select pg_get_functiondef('public.compute_oral(uuid)'::regprocedure) into src;
  if position('compute_oral_ok' in src) = 0 then
    src := replace(src, 'if not public.is_examiner() and coalesce(current_setting(''app.grading'', true), '''') <> ''1'' then return null; end if;',
                        'if not public.compute_oral_ok() then return null; end if;');
    if position('compute_oral_ok' in src) = 0 then raise exception 'تعذّر تحديث compute_oral'; end if;
    execute src;
  end if;
end $$;

-- اعتماد النتيجة يُظهر الشفاهي والمجموع، فيحتاج إدارة الجلسات و«عرض الدرجات والنتائج» معًا
do $$ declare src text; begin
  select pg_get_functiondef('public.finalize_session(uuid, numeric)'::regprocedure) into src;
  if position('can_view_grades' in src) = 0 then
    src := replace(src, 'if not public.can(''sessions'') then raise exception ''ليس لديك صلاحية إنهاء الاختبار واعتماد النتيجة''; end if;',
                        'if not public.can(''sessions'') or not public.can_view_grades() then raise exception ''اعتماد النتيجة يحتاج صلاحيتي «إدارة جلسات الاختبار» و«عرض الدرجات والنتائج»''; end if;');
    if position('can_view_grades' in src) = 0 then raise exception 'تعذّر تحديث finalize_session'; end if;
    execute src;
  end if;
end $$;

-- بعد الاعتماد: إعادة حساب الشفاهي تقفل صف الاختبار أولًا، فلا تبقى النتيجة قديمة إذا عُدّلت درجتان معًا
create or replace function public.after_lesson_grade() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.session_id, old.session_id); c jsonb; st text;
begin
  select status into st from public.sessions where id = sid for update;
  if st = 'graded' then
    perform set_config('app.grading', '1', true);
    c := public.compute_oral(sid);
    if (c->>'complete')::boolean then
      update public.sessions set oral = (c->>'oral')::numeric, oral_max = (c->>'oral_max')::numeric, lesson_scores = c->'scores' where id = sid;
    end if;
    perform set_config('app.grading', '', true);
  end if;
  return null;
end $$;

-- أعمدة النتيجة في الاختبارات، ودرجة الكتابي عند الطالب: لا يقرؤها أحد مباشرة، وتصل إلى المصحّح من دالتين
do $$ declare cols text; begin
  revoke select on public.sessions from anon, authenticated;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols from information_schema.columns
   where table_schema = 'public' and table_name = 'sessions' and column_name not in ('written', 'oral', 'written_max', 'oral_max', 'lesson_scores');
  execute format('grant select (%s) on public.sessions to authenticated', cols);
  revoke select on public.students from anon, authenticated;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols from information_schema.columns
   where table_schema = 'public' and table_name = 'students' and column_name <> 'written';
  execute format('grant select (%s) on public.students to authenticated', cols);
end $$;

create or replace function public.session_grades(p_ids uuid[] default null)
returns table (id uuid, written numeric, oral numeric, written_max numeric, oral_max numeric, lesson_scores jsonb)
language sql stable security definer set search_path = public as $$
  select s.id, s.written, s.oral, s.written_max, s.oral_max, s.lesson_scores from public.sessions s
   where public.can_view_grades() and (p_ids is null or s.id = any(p_ids))
$$;
revoke all on function public.session_grades(uuid[]) from public, anon;
grant execute on function public.session_grades(uuid[]) to authenticated;

create or replace function public.students_written()
returns table (id uuid, written numeric)
language sql stable security definer set search_path = public as $$
  select s.id, s.written from public.students s where public.can_view_grades()
$$;
revoke all on function public.students_written() from public, anon;
grant execute on function public.students_written() to authenticated;

-- درجة الكتابي: يدخلها أو يغيّرها من له «عرض الدرجات والنتائج»
create or replace function public.guard_students() returns trigger
language plpgsql security definer set search_path = public as $$
declare wm numeric;
begin
  if not public.is_admin() and not public.db_owner_context() and (new.name, new.notes, new.active, new.cohort, new.created_by)
     is distinct from (old.name, old.notes, old.active, old.cohort, old.created_by) then
    raise exception 'تعديل بيانات الطلاب للحساب الرئيسي فقط';
  end if;
  if new.written is distinct from old.written and not public.db_owner_context() and not public.can_view_grades() then
    raise exception 'درجة الكتابي يدخلها من له صلاحية «عرض الدرجات والنتائج»';
  end if;
  select written_max into wm from public.settings where id = 1;
  if new.written is not null and (new.written < 0 or (wm is not null and new.written > wm)) then
    raise exception 'درجة الكتابي يجب أن تكون بين 0 و%', wm;
  end if;
  return new;
end $$;

-- سجل النتائج، والشهادات، وتسليمات الاختبار الكتابي (فيها التصحيح والدرجة): للمصحّح وحده
drop policy if exists ex_read on public.grade_log;
create policy ex_read on public.grade_log for select to authenticated using (public.can_view_grades());
drop policy if exists ex_read on public.certificates;
create policy ex_read on public.certificates for select to authenticated using (public.can_view_grades());
drop policy if exists ex_cert on public.certificates;
create policy ex_cert on public.certificates for insert to authenticated with check (public.can('certs') and public.can_view_grades() and
  (session_id is null or exists (select 1 from public.sessions s where s.id = session_id and s.status = 'graded')));
drop policy if exists ex_cert_del on public.certificates;
create policy ex_cert_del on public.certificates for delete to authenticated using (public.can('certs') and public.can_view_grades());
drop policy if exists ws_read on public.written_submissions;
create policy ws_read on public.written_submissions for select to authenticated using (public.can_view_grades());
drop policy if exists ws_upd on public.written_submissions;
create policy ws_upd on public.written_submissions for update to authenticated using (public.can('sessions') and public.can_view_grades()) with check (public.can('sessions') and public.can_view_grades());
drop policy if exists ws_del on public.written_submissions;
create policy ws_del on public.written_submissions for delete to authenticated using (public.can('sessions') and public.can_view_grades());
do $$ declare src text; begin
  select pg_get_functiondef('public.written_approve(uuid, jsonb)'::regprocedure) into src;
  if position('can_view_grades' in src) = 0 then
    src := replace(src, 'if not public.can(''sessions'') then raise exception ''ليست لك صلاحية اعتماد التصحيح''; end if;',
                        'if not public.can(''sessions'') or not public.can_view_grades() then raise exception ''اعتماد التصحيح يحتاج صلاحية «عرض الدرجات والنتائج»''; end if;');
    if position('can_view_grades' in src) = 0 then raise exception 'تعذّر تحديث written_approve'; end if;
    execute src;
  end if;
end $$;

-- ───────────── المدير الأول ─────────────
-- غيّر البريد إلى بريد حسابك الذي أنشأته في Authentication ← Users
insert into public.examiners (user_id, display_name, is_admin)
select id, 'المدير', true from auth.users where lower(email) = lower('ADMIN_EMAIL_HERE')
on conflict (user_id) do update set is_admin = true;
-- الحساب الأول هو المالك: وحده يمنح «الحساب الرئيسي» لغيره
update public.examiners set is_owner = true where user_id = (select id from auth.users where lower(email) = lower('ADMIN_EMAIL_HERE'));

-- تحديث ذاكرة الخادم ليعرف الدوال والجداول الجديدة فورًا
notify pgrst, 'reload schema';
