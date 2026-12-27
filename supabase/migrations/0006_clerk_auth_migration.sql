-- ============================================================================
-- NihonSync JLPT — Migrate profiles.id & user_attempts.user_id to Clerk TEXT IDs
-- Migration: 0006_clerk_auth_migration.sql
-- ============================================================================

begin;

-- 1. Ensure pro_expires_at exists on profiles
alter table public.profiles
  add column if not exists pro_expires_at timestamptz;

-- 2. Drop dependent views, functions, and auth.users trigger before altering column types
drop trigger if exists on_auth_user_created on auth.users;
drop view if exists public.public_questions cascade;
drop function if exists public.has_active_pro(uuid) cascade;
drop function if exists public.get_attempt_review_questions(uuid) cascade;

-- 3. Dynamically drop existing RLS policies on user/exam tables that reference uuid auth.uid()
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'profiles',
        'exams',
        'exam_sections',
        'mondai_groups',
        'questions',
        'user_attempts',
        'user_answers'
      )
  loop
    execute format(
      'drop policy if exists %I on %I.%I;',
      pol.policyname,
      pol.schemaname,
      pol.tablename
    );
  end loop;
end $$;

-- 4. Dynamically drop foreign keys from profiles and user_attempts to auth.users
do $$
declare
  fk record;
begin
  for fk in
    select conname, conrelid::regclass as tbl
    from pg_constraint
    where contype = 'f'
      and conrelid in ('public.profiles'::regclass, 'public.user_attempts'::regclass)
      and confrelid = 'auth.users'::regclass
  loop
    execute format('alter table %s drop constraint if exists %I;', fk.tbl, fk.conname);
  end loop;
end $$;

-- 5. Convert user ID columns from UUID to TEXT (preserving existing rows as text)
alter table public.profiles
  alter column id type text using id::text;

alter table public.user_attempts
  alter column user_id type text using user_id::text;

-- 6. Recreate Pro helper & anti-cheat safe view for TEXT Clerk IDs
create or replace function public.has_active_pro(p_user_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.is_pro = true
      and (p.pro_expires_at is null or p.pro_expires_at > now())
  );
$$;

create or replace view public.public_questions
with (security_invoker = true) as
select
  q.id,
  q.mondai_group_id,
  q.question_number,
  q.prompt_html,
  q.options,
  q.points,
  q.audio_url,
  q.image_url
from public.questions q
join public.mondai_groups mg on mg.id = q.mondai_group_id
join public.exam_sections es on es.id = mg.section_id
join public.exams e on e.id = es.exam_id
where e.is_published = true;

-- 7. Post-completion review RPC (service_role only; server verifies Clerk userId)
create or replace function public.get_attempt_review_questions(
  p_attempt_id uuid,
  p_user_id text
)
returns table (
  question_id uuid,
  mondai_group_id uuid,
  question_number int,
  prompt_html text,
  options jsonb,
  correct_option int,
  correct_sequence jsonb,
  points int,
  audio_url text,
  image_url text,
  transcript_ja text,
  explanation jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exam_id uuid;
begin
  select ua.exam_id
  into v_exam_id
  from public.user_attempts ua
  where ua.id = p_attempt_id
    and ua.user_id = p_user_id
    and ua.status = 'completed';

  if v_exam_id is null then
    raise exception 'Review unavailable: attempt does not exist, belongs to another user, or is not completed.';
  end if;

  return query
  select
    q.id as question_id,
    q.mondai_group_id,
    q.question_number,
    q.prompt_html,
    q.options,
    q.correct_option,
    q.correct_sequence,
    q.points,
    q.audio_url,
    q.image_url,
    q.transcript_ja,
    q.explanation
  from public.questions q
  join public.mondai_groups mg on mg.id = q.mondai_group_id
  join public.exam_sections es on es.id = mg.section_id
  where es.exam_id = v_exam_id
  order by es.section_number asc, mg.mondai_number asc, q.question_number asc;
end;
$$;

revoke all on function public.get_attempt_review_questions(uuid, text) from public, anon, authenticated;
grant execute on function public.get_attempt_review_questions(uuid, text) to service_role;

-- 8. Keep RLS enabled everywhere; allow public catalog reads, lock down private/answer tables to service_role
alter table public.profiles enable row level security;
alter table public.exams enable row level security;
alter table public.exam_sections enable row level security;
alter table public.mondai_groups enable row level security;
alter table public.questions enable row level security;
alter table public.user_attempts enable row level security;
alter table public.user_answers enable row level security;

revoke select on public.questions from public, anon, authenticated;
grant select on public.questions to service_role;
grant select on public.public_questions to service_role;

create policy "Public can view published exams"
  on public.exams for select
  to anon, authenticated
  using (is_published = true);

create policy "Public can view published exam sections"
  on public.exam_sections for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.exams e
      where e.id = exam_sections.exam_id
        and e.is_published = true
    )
  );

commit;
