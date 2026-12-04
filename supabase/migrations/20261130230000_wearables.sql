-- Wearable connections (Oura today). Tokens are only readable by edge functions (service role).
create table if not exists public.wearable_connections (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  primary key (user_id, provider)
);
alter table public.wearable_connections enable row level security;
-- no policies: clients cannot read tokens

create table if not exists public.oauth_states (
  state text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  created_at timestamptz not null default now()
);
alter table public.oauth_states enable row level security;

-- What the app may know about its own connections (no tokens)
create or replace function public.wearable_status()
returns table (provider text, connected_at timestamptz, last_synced_at timestamptz)
language sql stable security definer set search_path = public as $$
  select provider, connected_at, last_synced_at from wearable_connections where user_id = auth.uid()
$$;
revoke all on function public.wearable_status() from public, anon;
grant execute on function public.wearable_status() to authenticated;
