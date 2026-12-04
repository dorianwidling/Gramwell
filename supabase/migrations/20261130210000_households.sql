-- Households: people who share foods and recipes. Logs, targets and presets stay personal.
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our kitchen',
  invite_code text not null unique,
  created_by uuid not null default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  user_id uuid primary key references auth.users (id) on delete cascade, -- one household per person
  household_id uuid not null references public.households (id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index if not exists household_members_household on public.household_members (household_id);

create table if not exists public.shared_records (
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('foods', 'recipes')),
  id text not null,
  data jsonb not null,
  updated_at bigint not null,
  deleted boolean not null default false,
  updated_by uuid default auth.uid(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (household_id, kind, id)
);
create index if not exists shared_records_cursor on public.shared_records (household_id, server_updated_at);

-- Helper used by policies (security definer avoids recursive RLS on household_members)
create or replace function public.my_household_id() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.household_members where user_id = auth.uid()
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.shared_records enable row level security;

drop policy if exists "members read household" on public.households;
create policy "members read household" on public.households
  for select to authenticated using (id = public.my_household_id());
drop policy if exists "members rename household" on public.households;
create policy "members rename household" on public.households
  for update to authenticated using (id = public.my_household_id()) with check (id = public.my_household_id());

drop policy if exists "see household members" on public.household_members;
create policy "see household members" on public.household_members
  for select to authenticated using (household_id = public.my_household_id());

drop policy if exists "household records" on public.shared_records;
create policy "household records" on public.shared_records
  for all to authenticated
  using (household_id = public.my_household_id())
  with check (household_id = public.my_household_id());

drop trigger if exists shared_records_lww on public.shared_records;
create trigger shared_records_lww before insert or update on public.shared_records
  for each row execute function public.records_lww();

-- Create a household and get its invite code
create or replace function public.create_household(p_name text default 'Our kitchen')
returns table (household_id uuid, invite_code text)
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if exists (select 1 from household_members m where m.user_id = auth.uid()) then
    raise exception 'You are already in a household.';
  end if;
  loop
    -- 6 characters, no look-alikes (0/O, 1/I)
    v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6));
    exit when not exists (select 1 from households h where h.invite_code = v_code);
  end loop;
  insert into households (name, invite_code, created_by) values (coalesce(nullif(trim(p_name), ''), 'Our kitchen'), v_code, auth.uid())
    returning id into v_id;
  insert into household_members (user_id, household_id) values (auth.uid(), v_id);
  return query select v_id, v_code;
end $$;

-- Join with an invite code
create or replace function public.join_household(p_code text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  select id into v_id from households where invite_code = upper(trim(p_code));
  if v_id is null then raise exception 'That invite code was not found.'; end if;
  if exists (select 1 from household_members m where m.user_id = auth.uid() and m.household_id <> v_id) then
    raise exception 'Leave your current household before joining another.';
  end if;
  insert into household_members (user_id, household_id) values (auth.uid(), v_id)
    on conflict (user_id) do nothing;
  return v_id;
end $$;

create or replace function public.leave_household()
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := public.my_household_id();
begin
  delete from household_members where user_id = auth.uid();
  -- remove empty households
  delete from households h where h.id = v_id and not exists (select 1 from household_members m where m.household_id = v_id);
end $$;

-- Household name, invite code and members' emails, for Settings
create or replace function public.household_info()
returns table (household_id uuid, name text, invite_code text, member_emails text[])
language sql stable security definer set search_path = public as $$
  select h.id, h.name, h.invite_code,
    array(select u.email::text from household_members m join auth.users u on u.id = m.user_id where m.household_id = h.id order by m.joined_at)
  from households h
  where h.id = public.my_household_id()
$$;

revoke all on function public.create_household(text), public.join_household(text), public.leave_household(), public.household_info() from public, anon;
grant execute on function public.create_household(text), public.join_household(text), public.leave_household(), public.household_info(), public.my_household_id() to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.shared_records;
exception when duplicate_object then null;
end $$;
