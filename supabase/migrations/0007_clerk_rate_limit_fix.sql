-- ============================================================================
-- NihonSync JLPT — Clerk TEXT user_id compatibility for enforce_rate_limit
-- Migration: 0007_clerk_rate_limit_fix.sql
-- ============================================================================

begin;

-- 1. Create TEXT-keyed rate limit bucket table (service_role only via RLS)
create table if not exists public.app_rate_limits (
  user_id text not null,
  action text not null,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 1,
  blocked_until timestamptz,
  primary key (user_id, action)
);

alter table public.app_rate_limits enable row level security;

-- 2. Drop legacy UUID overload if present
drop function if exists public.enforce_rate_limit(uuid, text, integer, interval, interval);

-- 3. Create Clerk TEXT-compatible enforce_rate_limit
--    Returns boolean so both PERFORM and IF NOT callers succeed.
create or replace function public.enforce_rate_limit(
  p_user_id text,
  p_action text,
  p_max_requests integer,
  p_window interval,
  p_block_duration interval
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_row public.app_rate_limits%rowtype;
begin
  if p_user_id is null or length(trim(p_user_id)) = 0 then
    return true;
  end if;

  insert into public.app_rate_limits (user_id, action, window_started_at, request_count, blocked_until)
  values (p_user_id, p_action, v_now, 1, null)
  on conflict (user_id, action) do nothing;

  select *
  into v_row
  from public.app_rate_limits
  where user_id = p_user_id
    and action = p_action
  for update;

  if v_row.blocked_until is not null and v_row.blocked_until > v_now then
    raise exception 'Rate limit exceeded for %. Please try again later.', p_action
      using errcode = 'P0001';
  end if;

  if v_row.window_started_at + p_window <= v_now then
    update public.app_rate_limits
    set window_started_at = v_now,
        request_count = 1,
        blocked_until = null
    where user_id = p_user_id
      and action = p_action;
    return true;
  end if;

  if v_row.request_count + 1 > p_max_requests then
    update public.app_rate_limits
    set request_count = v_row.request_count + 1,
        blocked_until = v_now + p_block_duration
    where user_id = p_user_id
      and action = p_action;

    raise exception 'Rate limit exceeded for %. Please try again later.', p_action
      using errcode = 'P0001';
  end if;

  update public.app_rate_limits
  set request_count = v_row.request_count + 1
  where user_id = p_user_id
    and action = p_action;

  return true;
end;
$$;

revoke all on function public.enforce_rate_limit(text, text, integer, interval, interval) from public, anon;
grant execute on function public.enforce_rate_limit(text, text, integer, interval, interval) to authenticated, service_role;

-- 4. Also convert payment_events.user_id to TEXT if it is still UUID
do $$
declare
  fk record;
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'payment_events'
      and column_name = 'user_id'
      and data_type = 'uuid'
  ) then
    for fk in
      select conname
      from pg_constraint
      where contype = 'f'
        and conrelid = 'public.payment_events'::regclass
        and confrelid = 'auth.users'::regclass
    loop
      execute format('alter table public.payment_events drop constraint if exists %I;', fk.conname);
    end loop;

    alter table public.payment_events
      alter column user_id type text using user_id::text;
  end if;
end $$;

commit;
