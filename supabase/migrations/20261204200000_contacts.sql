-- Each person's onboarding answers, email-marketing consent and subscription status,
-- kept so new sign-ups can be sent to the email tool (GoHighLevel) and segmented by their answers.
-- Only the `profile`, `revenuecat-webhook` and `account` functions (service role) write here.

create table if not exists public.contact_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  first_name text,
  -- The onboarding quiz answers (goal, diet, avoid, struggles, wins, activity and body stats for the plan).
  answers jsonb not null default '{}'::jsonb,
  platform text,
  -- Canada's anti-spam law (CASL) needs express consent, and a record of it, before any marketing email.
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  -- The exact checkbox wording the person agreed to, and where (android, web).
  marketing_consent_text text,
  -- 'signed-up' (no trial yet), 'trial', 'subscriber', 'cancelled', 'billing-issue', 'expired'
  subscription_status text not null default 'signed-up',
  ghl_contact_id text,
  -- true when Gramwell created the GHL contact (not an existing contact matched by email)
  ghl_created boolean not null default false,
  ghl_synced_at timestamptz,
  ghl_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.contact_profiles enable row level security;
drop policy if exists "read own contact profile" on public.contact_profiles;
create policy "read own contact profile" on public.contact_profiles
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.contact_profiles from anon, authenticated;
grant select on public.contact_profiles to authenticated;
grant all on public.contact_profiles to service_role;
