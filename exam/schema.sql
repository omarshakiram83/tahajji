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

create or replace function public.is_examiner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners where user_id = auth.uid())
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examiners where user_id = auth.uid() and is_admin)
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

-- تعديل الدرجات بعد حفظها: للمدير أو للممتحن صاحب الجلسة فقط
create or replace function public.guard_grades() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.written is distinct from old.written or new.oral is distinct from old.oral)
     and old.status = 'graded'
     and not (public.is_admin() or old.examiner_id = auth.uid()) then
    raise exception 'ليس لديك صلاحية تعديل هذه النتيجة';
  end if;
  return new;
end $$;
drop trigger if exists sessions_guard on public.sessions;
create trigger sessions_guard before update on public.sessions for each row execute function public.guard_grades();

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
drop policy if exists ex_ins on public.sessions;
create policy ex_ins on public.sessions for insert to authenticated with check (public.is_examiner() and examiner_id = auth.uid());
drop policy if exists ex_del_sess on public.sessions;   -- حذف اختبار: المدير أو الممتحن الذي أجراه
create policy ex_del_sess on public.sessions for delete to authenticated using (public.is_admin() or examiner_id = auth.uid());
drop policy if exists ex_upd on public.sessions;
create policy ex_upd on public.sessions for update to authenticated using (public.is_examiner()) with check (public.is_examiner());

-- الممتحن يُدخل درجة الكتابي للطالب قبل الاختبار
drop policy if exists ex_students_upd on public.students;
create policy ex_students_upd on public.students for update to authenticated using (public.is_examiner()) with check (public.is_examiner());

drop policy if exists ex_marks on public.marks;
create policy ex_marks on public.marks for all to authenticated using (public.is_examiner()) with check (public.is_examiner());

drop policy if exists ex_log on public.grade_log;
create policy ex_log on public.grade_log for insert to authenticated with check (public.is_examiner());

alter table public.certificates alter column session_id drop not null;   -- الشهادات اليدوية
drop policy if exists ex_cert on public.certificates;
create policy ex_cert on public.certificates for insert to authenticated with check (public.is_examiner());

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
create policy ex_del on public.display_viewers for delete to authenticated using (public.is_examiner());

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

-- ───────────── المدير الأول ─────────────
-- غيّر البريد إلى بريد حسابك الذي أنشأته في Authentication ← Users
insert into public.examiners (user_id, display_name, is_admin)
select id, 'المدير', true from auth.users where lower(email) = lower('ADMIN_EMAIL_HERE')
on conflict (user_id) do update set is_admin = true;

-- تحديث ذاكرة الخادم ليعرف الدوال والجداول الجديدة فورًا
notify pgrst, 'reload schema';
