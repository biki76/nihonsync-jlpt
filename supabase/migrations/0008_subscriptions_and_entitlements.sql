-- ============================================================================
-- NihonSync — Subscriptions Table, Profile Tamper Guard & Entitlements (NS-002)
-- ============================================================================

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  provider_customer_id text,
  provider_subscription_id text not null,
  plan_code text not null default 'pro_monthly',
  status text not null default 'active',
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_subscription_id)
);

create index if not exists idx_subscriptions_user_status
  on public.subscriptions (user_id, status, current_period_end);

alter table public.subscriptions enable row level security;

drop policy if exists "Users can view own subscriptions" on public.subscriptions;
create policy "Users can view own subscriptions"
  on public.subscriptions for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Prevent authenticated clients from self-granting Pro fields on public.profiles
create or replace function public.guard_profile_entitlement_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('role', true) = 'authenticated' then
    if new.is_pro is distinct from old.is_pro
      or new.pro_expires_at is distinct from old.pro_expires_at
      or new.subscription_provider is distinct from old.subscription_provider
      or new.subscription_id is distinct from old.subscription_id then
      raise exception 'Insufficient privileges to modify subscription entitlement fields'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_entitlements on public.profiles;
create trigger trg_guard_profile_entitlements
  before update on public.profiles
  for each row
  execute function public.guard_profile_entitlement_columns();

-- Verify active Pro via profiles OR subscriptions
create or replace function public.has_active_pro(p_user_id uuid)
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
  )
  or exists (
    select 1
    from public.subscriptions s
    where s.user_id = p_user_id
      and s.status in ('active', 'trialing', 'lifetime')
      and (s.current_period_end is null or s.current_period_end > now())
  );
$$;

revoke all on function public.has_active_pro(uuid) from public;
grant execute on function public.has_active_pro(uuid) to authenticated;
