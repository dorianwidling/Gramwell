-- Pro subscriptions and AI usage limits.
-- The edge functions (service role) are the only writers. Each person can read their own row.

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- 'revenuecat' for store purchases, 'comp' for free Pro given by hand (owner, family, testers)
  source text not null default 'revenuecat' check (source in ('revenuecat', 'comp')),
  product_id text,
  -- null means no end date (comp or lifetime)
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
drop policy if exists "read own subscription" on public.subscriptions;
create policy "read own subscription" on public.subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.subscriptions from anon, authenticated;

create or replace function public.is_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
    where s.user_id = uid and (s.expires_at is null or s.expires_at > now())
  )
$$;
revoke execute on function public.is_pro(uuid) from public, anon, authenticated;

-- One row per person, per day, per AI feature.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  feature text not null,
  count int not null default 0,
  primary key (user_id, day, feature)
);
alter table public.ai_usage enable row level security;
drop policy if exists "read own usage" on public.ai_usage;
create policy "read own usage" on public.ai_usage
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.ai_usage from anon, authenticated;

-- Atomically count one use. Returns the new count for today.
create or replace function public.bump_ai_usage(uid uuid, feat text) returns int
language sql volatile security definer set search_path = public as $$
  insert into public.ai_usage as u (user_id, day, feature, count)
  values (uid, (now() at time zone 'utc')::date, feat, 1)
  on conflict (user_id, day, feature) do update set count = u.count + 1
  returning count
$$;
revoke execute on function public.bump_ai_usage(uuid, text) from public, anon, authenticated;

-- Everyone who already has an account (the owner's household, before the store launch)
-- keeps every feature they use today. New sign-ups start on the free tier.
insert into public.subscriptions (user_id, source, expires_at)
select id, 'comp', null from auth.users
on conflict (user_id) do nothing;

-- Account deletion: a household outlives the person who created it.
alter table public.households alter column created_by drop not null;
