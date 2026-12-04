-- ============================================================================
-- NihonSync JLPT Mock Test Platform — Supabase Security & Performance Advisors
-- Migration: 0005_fix_supabase_advisors.sql
-- Fixes:
--   1. CRITICAL: Security Definer View on public.public_questions
--      (switched to security_invoker = true + column-level SELECT grants
--       so answer keys/transcripts/explanations remain strictly inaccessible)
--   2. WARN (8x): Auth RLS Initialization Plan on profiles, mondai_groups,
--      user_attempts, and user_answers via (select auth.uid())
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Column-Level Anti-Cheat Lockdown + security_invoker View (public_questions)
-- ----------------------------------------------------------------------------
revoke select on public.questions from public, anon, authenticated;

grant select (
  id,
  mondai_group_id,
  question_number,
  prompt_html,
  options,
  points,
  audio_url,
  image_url
) on public.questions to authenticated;

grant select on public.questions to service_role;

drop policy if exists "Deny direct question table select for clients" on public.questions;
drop policy if exists "Authorized users can view safe question columns" on public.questions;
create policy "Authorized users can view safe question columns"
  on public.questions for select
  to authenticated
  using (
    exists (
      select 1
      from public.mondai_groups mg
      join public.exam_sections es on es.id = mg.section_id
      join public.exams e on e.id = es.exam_id
      where mg.id = questions.mondai_group_id
        and e.is_published = true
        and (
          e.is_premium = false
          or public.has_active_pro((select auth.uid()))
        )
    )
  );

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
where e.is_published = true
  and (
    e.is_premium = false
    or public.has_active_pro((select auth.uid()))
  );

grant select on public.public_questions to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Optimize RLS InitPlan on public.profiles (2 policies)
-- ----------------------------------------------------------------------------
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ----------------------------------------------------------------------------
-- 3. Optimize RLS InitPlan on public.mondai_groups (1 policy)
-- ----------------------------------------------------------------------------
drop policy if exists "Authorized users can view mondai groups" on public.mondai_groups;
create policy "Authorized users can view mondai groups"
  on public.mondai_groups for select
  to authenticated
  using (
    exists (
      select 1
      from public.exam_sections es
      join public.exams e on e.id = es.exam_id
      where es.id = mondai_groups.section_id
        and e.is_published = true
        and (
          e.is_premium = false
          or public.has_active_pro((select auth.uid()))
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Optimize RLS InitPlan on public.user_attempts (2 policies)
-- ----------------------------------------------------------------------------
drop policy if exists "Users can view own attempts" on public.user_attempts;
create policy "Users can view own attempts"
  on public.user_attempts for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create own attempts if authorized for exam" on public.user_attempts;
create policy "Users can create own attempts if authorized for exam"
  on public.user_attempts for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.exams e
      where e.id = user_attempts.exam_id
        and e.is_published = true
        and (
          e.is_premium = false
          or public.has_active_pro((select auth.uid()))
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 5. Optimize RLS InitPlan on public.user_answers (3 policies)
--    Preserves server-side section timer bounds from 0004_security_hardening.sql
-- ----------------------------------------------------------------------------
drop policy if exists "Users can view own answers" on public.user_answers;
create policy "Users can view own answers"
  on public.user_answers for select
  to authenticated
  using (
    exists (
      select 1
      from public.user_attempts ua
      where ua.id = user_answers.attempt_id
        and ua.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users can insert answers for own in-progress attempts" on public.user_answers;
create policy "Users can insert answers for own in-progress attempts"
  on public.user_answers for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.user_attempts ua
      join public.exam_sections es
        on es.exam_id = ua.exam_id
       and es.section_number = ua.current_section
      where ua.id = user_answers.attempt_id
        and ua.user_id = (select auth.uid())
        and ua.status = 'in_progress'
        and now() <= (
          ua.section_started_at
          + make_interval(mins => es.time_limit_minutes)
          + interval '5 seconds'
        )
    )
  );

drop policy if exists "Users can update answers for own in-progress attempts" on public.user_answers;
create policy "Users can update answers for own in-progress attempts"
  on public.user_answers for update
  to authenticated
  using (
    exists (
      select 1
      from public.user_attempts ua
      join public.exam_sections es
        on es.exam_id = ua.exam_id
       and es.section_number = ua.current_section
      where ua.id = user_answers.attempt_id
        and ua.user_id = (select auth.uid())
        and ua.status = 'in_progress'
        and now() <= (
          ua.section_started_at
          + make_interval(mins => es.time_limit_minutes)
          + interval '5 seconds'
        )
    )
  )
  with check (
    exists (
      select 1
      from public.user_attempts ua
      join public.exam_sections es
        on es.exam_id = ua.exam_id
       and es.section_number = ua.current_section
      where ua.id = user_answers.attempt_id
        and ua.user_id = (select auth.uid())
        and ua.status = 'in_progress'
        and now() <= (
          ua.section_started_at
          + make_interval(mins => es.time_limit_minutes)
          + interval '5 seconds'
        )
    )
  );
