-- The link in the "finish signing up" emails (people who made an account but never started a trial).
-- Android phones go to Google Play, where an installed app shows Open; everyone else goes to the web app.
insert into public.short_links (slug, destination, label, channel) values
  ('finish', 'https://gramwell.app/app?android=play', 'Finish signing up emails', 'email')
on conflict do nothing;
