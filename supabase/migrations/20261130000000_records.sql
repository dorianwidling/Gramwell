-- One table holds every synced record (foods, recipes, log entries, presets, settings) as JSON.
create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  id text not null,
  data jsonb not null,
  updated_at bigint not null,            -- client edit time (ms), used for last-write-wins
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp(), -- sync cursor
  primary key (user_id, kind, id)
);

create index if not exists records_user_cursor on public.records (user_id, server_updated_at);

alter table public.records enable row level security;

drop policy if exists "own records" on public.records;
create policy "own records" on public.records
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Keep the newest edit when two devices change the same record, and stamp the sync cursor.
create or replace function public.records_lww() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists records_lww on public.records;
create trigger records_lww before insert or update on public.records
  for each row execute function public.records_lww();

-- Live updates between devices
do $$
begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null;
end $$;
