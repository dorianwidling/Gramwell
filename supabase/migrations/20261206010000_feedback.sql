-- In-app bug reports and feature requests (Settings → Help & feedback, the paywall and the sign-in screen).
-- Written only by the `feedback` Edge Function, so people without a subscription (or without an account) can still report.
-- Read and triaged in the admin dashboard's Feedback tab.

create table if not exists public.feedback_reports (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- Deleting the account deletes their reports (the function also removes their screenshots).
  user_id uuid references auth.users (id) on delete cascade,
  -- The account email, or the email someone typed when signed out, so you can reply.
  email text check (char_length(email) <= 254),
  -- The random install id from analytics (rate limits for signed-out reports).
  anon_id text check (char_length(anon_id) <= 64),
  kind text not null check (kind in ('bug', 'feature')),
  message text not null check (char_length(message) between 1 and 4000),
  -- Path in the private `feedback` storage bucket.
  screenshot_path text,
  -- Sent automatically by the app.
  app_version text check (char_length(app_version) <= 60),
  platform text check (char_length(platform) <= 20),
  os text check (char_length(os) <= 60),
  device text check (char_length(device) <= 80),
  -- Where they opened the form ('settings', 'paywall', 'sign-in') and which tab they were on.
  source text check (char_length(source) <= 30),
  screen text check (char_length(screen) <= 40),
  viewport text check (char_length(viewport) <= 20),
  locale text check (char_length(locale) <= 20),
  -- Subscription status when they sent it: 'trial', 'active', 'cancelled', 'expired', 'none', ...
  plan_status text check (char_length(plan_status) <= 20),
  -- Triage, from the dashboard.
  status text not null default 'new' check (status in ('new', 'in_progress', 'done')),
  note text check (char_length(note) <= 2000),
  updated_at timestamptz not null default now(),
  emailed_at timestamptz,
  email_error text
);
create index if not exists feedback_reports_at on public.feedback_reports (at desc);
create index if not exists feedback_reports_status on public.feedback_reports (status, at desc);
create index if not exists feedback_reports_user on public.feedback_reports (user_id, at desc);
create index if not exists feedback_reports_anon on public.feedback_reports (anon_id, at desc);

-- No policies: the app never reads or writes this table directly; only server functions (service_role) do.
alter table public.feedback_reports enable row level security;
revoke all on public.feedback_reports from anon, authenticated;
grant all on public.feedback_reports to service_role;

-- Screenshots: private bucket, 5 MB max, images only. Viewed through short-lived signed links in the dashboard.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
