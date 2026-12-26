-- SHENANIGANS: complete database setup. Paste ALL of this into Supabase > SQL Editor and tap Run, once.
-- (Migrations 001 to 008 joined together.)

-- SHENANIGANS: admin access, clients, Reference Video Studio

create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);

create or replace function public.is_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  business_name text not null,
  category text not null check (category in ('barbershop','car_wash','clothing_store','restaurant','nail_salon','gym','other')),
  created_at timestamptz not null default now()
);

create table public.reference_collections (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null,
  style_description text not null default '',
  instruction text not null default 'Use these videos as inspiration. Recreate the editing style for this client''s business, but use our own footage and original ideas.',
  learn_elements text[] not null default array['hooks','editing_style','transitions','camera_angles','captions','pacing','storytelling','music'],
  created_at timestamptz not null default now()
);

create table public.reference_items (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.reference_collections(id) on delete cascade,
  kind text not null check (kind in ('upload','link')),
  title text not null default '',
  url text,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  status text not null default 'pending' check (status in ('pending','analyzing','analyzed','inaccessible','failed')),
  status_detail text,
  analysis jsonb,
  analyzed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'upload' and storage_path is not null) or (kind = 'link' and url is not null))
);

alter table public.admins enable row level security;
alter table public.clients enable row level security;
alter table public.reference_collections enable row level security;
alter table public.reference_items enable row level security;

create policy "admin all" on public.clients for all using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.reference_collections for all using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.reference_items for all using (public.is_admin()) with check (public.is_admin());
-- admins table: no policies = nobody can read it through the API. Only is_admin() and the SQL editor can.

-- Private storage bucket for reference videos
insert into storage.buckets (id, name, public) values ('references', 'references', false) on conflict do nothing;
create policy "admin read refs" on storage.objects for select using (bucket_id = 'references' and public.is_admin());
create policy "admin write refs" on storage.objects for insert with check (bucket_id = 'references' and public.is_admin());
create policy "admin update refs" on storage.objects for update using (bucket_id = 'references' and public.is_admin());
create policy "admin delete refs" on storage.objects for delete using (bucket_id = 'references' and public.is_admin());

-- After you create your account in Supabase (Authentication > Users), run this once with your email:
-- insert into public.admins (user_id) select id from auth.users where email = 'YOUR_EMAIL_HERE';
-- Footage by filming session, plus AI-suggested clips you review before editing
create table public.filming_sessions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  session_date date not null default current_date,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table public.footage_items (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.filming_sessions(id) on delete cascade,
  title text not null default '',
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  status text not null default 'pending' check (status in ('pending','analyzing','analyzed','failed')),
  status_detail text,
  summary text,
  analyzed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.clip_candidates (
  id uuid primary key default gen_random_uuid(),
  footage_id uuid not null references public.footage_items(id) on delete cascade,
  start_seconds numeric not null,
  end_seconds numeric not null,
  label text not null default '',
  hook_idea text not null default '',
  reason text not null default '',
  review_status text not null default 'suggested' check (review_status in ('suggested','approved','rejected')),
  created_at timestamptz not null default now(),
  check (end_seconds > start_seconds)
);

alter table public.filming_sessions enable row level security;
alter table public.footage_items enable row level security;
alter table public.clip_candidates enable row level security;
create policy "admin all" on public.filming_sessions for all using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.footage_items for all using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.clip_candidates for all using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public) values ('footage', 'footage', false) on conflict do nothing;
create policy "admin read footage" on storage.objects for select using (bucket_id = 'footage' and public.is_admin());
create policy "admin write footage" on storage.objects for insert with check (bucket_id = 'footage' and public.is_admin());
create policy "admin update footage" on storage.objects for update using (bucket_id = 'footage' and public.is_admin());
create policy "admin delete footage" on storage.objects for delete using (bucket_id = 'footage' and public.is_admin());
-- Editing queue: the web app adds jobs, the worker (worker/ folder) renders them
create table public.render_jobs (
  id uuid primary key default gen_random_uuid(),
  clip_id uuid not null references public.clip_candidates(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','rendering','done','failed')),
  options jsonb not null default '{"captions":true,"zoom":true,"watermark":true}'::jsonb,
  output_path text,
  duration_seconds numeric,
  log text,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
alter table public.render_jobs enable row level security;
create policy "admin all" on public.render_jobs for all using (public.is_admin()) with check (public.is_admin());

-- Worker claims one queued job at a time (safe if two workers run)
create or replace function public.claim_render_job() returns setof public.render_jobs
language plpgsql security definer set search_path = public as $$
declare j public.render_jobs;
begin
  select * into j from public.render_jobs where status = 'queued' order by created_at for update skip locked limit 1;
  if not found then return; end if;
  update public.render_jobs set status = 'rendering', started_at = now(), error = null where id = j.id returning * into j;
  return next j;
end $$;
revoke all on function public.claim_render_job() from public, anon, authenticated;

-- Jobs stuck in "rendering" (worker crashed) go back to the queue
create or replace function public.requeue_stuck_render_jobs() returns void
language sql security definer set search_path = public as $$
  update public.render_jobs set status = 'queued' where status = 'rendering' and started_at < now() - interval '30 minutes';
$$;
revoke all on function public.requeue_stuck_render_jobs() from public, anon, authenticated;

insert into storage.buckets (id, name, public) values ('renders', 'renders', false) on conflict do nothing;
create policy "admin read renders" on storage.objects for select using (bucket_id = 'renders' and public.is_admin());
create policy "admin delete renders" on storage.objects for delete using (bucket_id = 'renders' and public.is_admin());
-- The worker uses the service key, which bypasses these rules, to write finished videos.
-- Agency settings (single row) and AI-written content + quality score per finished Reel
create table public.agency_settings (
  id int primary key default 1 check (id = 1),
  min_video_score int not null default 80 check (min_video_score between 1 and 100),
  posting_times text[] not null default array['12:00','18:00'],
  reels_per_month int not null default 12 check (reels_per_month between 1 and 60),
  posts_per_week int not null default 3 check (posts_per_week between 1 and 14),
  updated_at timestamptz not null default now()
);
insert into public.agency_settings (id) values (1) on conflict do nothing;

create table public.reel_content (
  job_id uuid primary key references public.render_jobs(id) on delete cascade,
  hook text not null default '',
  payoff text not null default '',
  caption text not null default '',
  description text not null default '',
  hashtags text[] not null default '{}',
  cta text not null default '',
  suggested_post_time text,
  score int not null check (score between 1 and 100),
  score_breakdown jsonb not null,
  score_notes text not null default '',
  threshold int not null,
  flagged boolean not null,
  generated_at timestamptz not null default now(),
  edited_at timestamptz
);

alter table public.agency_settings enable row level security;
alter table public.reel_content enable row level security;
create policy "admin all" on public.agency_settings for all using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.reel_content for all using (public.is_admin()) with check (public.is_admin());
-- Settings extensions
alter table public.agency_settings
  add column currency text not null default 'ZAR' check (currency in ('ZAR','USD','GBP')),
  add column package_price numeric,
  add column website_price numeric,
  add column monthly_management_fee numeric,
  add column cancellation_notice_days int not null default 30 check (cancellation_notice_days between 0 and 365),
  add column contract_min_months int not null default 3 check (contract_min_months between 1 and 36);

-- Client approvals (the client's link carries a secret token; only its hash is stored)
create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.render_jobs(id) on delete cascade,
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending','approved','changes_requested','expired')),
  publish_date date,
  client_comment text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  responded_at timestamptz
);

-- Scheduling. 'published' is reserved for platform-confirmed posts; 'posted_manually' is you confirming it yourself.
create table public.scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.render_jobs(id) on delete cascade,
  platform text not null check (platform in ('instagram','tiktok')),
  scheduled_for timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','published','posted_manually','failed','cancelled')),
  platform_post_id text,
  error text,
  created_at timestamptz not null default now()
);
create or replace function public.enforce_approved_before_schedule() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.approval_requests where job_id = new.job_id and status = 'approved') then
    raise exception 'This Reel has no client approval, so it cannot be scheduled.';
  end if;
  return new;
end $$;
create trigger scheduled_posts_need_approval before insert on public.scheduled_posts for each row execute function public.enforce_approved_before_schedule();

-- Leads and CRM
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  business_name text not null,
  category text, city text, country text,
  phone text, whatsapp text, email text, website text,
  website_status text not null default 'unknown' check (website_status in ('unknown','none','poor','ok')),
  instagram text, tiktok text,
  rating numeric check (rating between 0 and 5),
  followers int check (followers >= 0),
  last_post_date date,
  folder text not null default '',
  score int, tier text check (tier in ('HOT','WARM','SKIP')), signals_known int not null default 0,
  status text not null default 'new' check (status in ('new','contacted','replied','interested','paid','lost')),
  contacted_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.lead_followups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  label text not null, due_date date not null, done boolean not null default false
);
create table public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  note text not null, created_at timestamptz not null default now()
);

-- Contracts and invoices. A signed contract keeps its original terms.
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  months int not null check (months between 1 and 36),
  start_date date not null,
  price_monthly numeric not null check (price_monthly >= 0),
  currency text not null check (currency in ('ZAR','USD','GBP')),
  terms text not null,
  legal_flags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','signed','cancelled')),
  signed_at timestamptz,
  created_at timestamptz not null default now()
);
create or replace function public.lock_signed_contract() returns trigger language plpgsql as $$
begin
  if old.status = 'signed' and (new.terms is distinct from old.terms or new.price_monthly is distinct from old.price_monthly or new.currency is distinct from old.currency or new.months is distinct from old.months or new.start_date is distinct from old.start_date) then
    raise exception 'Signed contracts keep their original terms.';
  end if;
  return new;
end $$;
create trigger contracts_lock before update on public.contracts for each row execute function public.lock_signed_contract();

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid references public.contracts(id) on delete set null,
  client_id uuid not null references public.clients(id) on delete cascade,
  number text not null unique,
  amount numeric not null check (amount >= 0),
  currency text not null check (currency in ('ZAR','USD','GBP')),
  due_date date not null,
  status text not null default 'unpaid' check (status in ('unpaid','paid','void')),
  paid_at date,
  payment_link text,
  created_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['approval_requests','scheduled_posts','leads','lead_followups','lead_notes','contracts','invoices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "admin all" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;
create table public.client_profiles (
  client_id uuid primary key references public.clients(id) on delete cascade,
  address text, business_hours text, services text, prices text,
  contact_email text, contact_phone text, whatsapp text, filming_availability text,
  instagram text, tiktok text, facebook text, website_url text,
  brand_colors text[] not null default '{}',
  content_preferences text, excluded_content text,
  logo_path text,
  wifi_needed boolean not null default false, wifi_ssid text, wifi_password_enc text,
  onboarding_status text not null default 'not_started' check (onboarding_status in ('not_started','complete')),
  completed_at timestamptz, welcome_sent_at timestamptz,
  updated_at timestamptz not null default now()
);
create table public.onboarding_links (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  token_hash text not null unique, used_at timestamptz,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '14 days'
);
create table public.websites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique references public.clients(id) on delete cascade,
  slug text not null unique,
  description text not null default '', headline text not null default '', tagline text not null default '', about text not null default '',
  reel_links text[] not null default '{}',
  html text not null default '', published boolean not null default false,
  updated_at timestamptz not null default now()
);
create table public.report_metrics (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  month date not null,
  platform text not null check (platform in ('instagram','tiktok','website','other')),
  metric text not null check (metric in ('views','reach','likes','comments','shares','saves','follower_growth','website_clicks','leads_generated')),
  value numeric not null,
  unique (client_id, month, platform, metric)
);
create table public.report_links (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  token_hash text not null unique,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '30 days'
);
do $$ declare t text; begin
  foreach t in array array['client_profiles','onboarding_links','websites','report_metrics','report_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "admin all" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;
insert into storage.buckets (id, name, public) values ('logos', 'logos', false) on conflict do nothing;
create policy "admin read logos" on storage.objects for select using (bucket_id = 'logos' and public.is_admin());
create policy "admin write logos" on storage.objects for insert with check (bucket_id = 'logos' and public.is_admin());
create policy "admin update logos" on storage.objects for update using (bucket_id = 'logos' and public.is_admin());
create policy "admin delete logos" on storage.objects for delete using (bucket_id = 'logos' and public.is_admin());
-- Reference-driven render style (per collection)
alter table public.reference_collections add column render_style jsonb;

-- Audio library (music and sound effects you upload and have the rights to use)
create table public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('music','sfx')),
  storage_path text not null,
  created_at timestamptz not null default now()
);
alter table public.music_tracks enable row level security;
create policy "admin all" on public.music_tracks for all using (public.is_admin()) with check (public.is_admin());
insert into storage.buckets (id, name, public) values ('audio', 'audio', false) on conflict do nothing;
create policy "admin read audio" on storage.objects for select using (bucket_id = 'audio' and public.is_admin());
create policy "admin write audio" on storage.objects for insert with check (bucket_id = 'audio' and public.is_admin());
create policy "admin delete audio" on storage.objects for delete using (bucket_id = 'audio' and public.is_admin());

-- Website photos (resized in the browser, stored as small data images)
alter table public.websites add column photos text[] not null default '{}';

-- Social connections (tokens are encrypted by the server before they are stored)
create table public.social_connections (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  platform text not null check (platform in ('instagram')),
  account_id text not null,
  token_enc text not null,
  created_at timestamptz not null default now(),
  unique (client_id, platform)
);
alter table public.social_connections enable row level security;
create policy "admin all" on public.social_connections for all using (public.is_admin()) with check (public.is_admin());

-- Publishing needs an in-progress state
alter table public.scheduled_posts drop constraint if exists scheduled_posts_status_check;
alter table public.scheduled_posts add constraint scheduled_posts_status_check check (status in ('scheduled','publishing','published','posted_manually','failed','cancelled'));
alter table public.scheduled_posts add column published_at timestamptz;

-- Leads found through Google Maps
alter table public.leads add column source text not null default 'manual', add column google_place_id text unique, add column maps_url text;
alter table public.agency_settings
  add column agency_name text not null default '', add column agency_email text not null default '', add column agency_phone text not null default '', add column agency_logo_path text,
  add column payment_info text not null default '',
  add column lead_min_followers int not null default 1000, add column lead_max_followers int not null default 20000,
  add column lead_min_rating numeric not null default 4 check (lead_min_rating between 0 and 5), add column lead_inactive_days int not null default 14,
  add column pref_captions boolean not null default true, add column pref_zoom boolean not null default true, add column pref_watermark boolean not null default true, add column pref_trim_pauses boolean not null default false,
  add column pref_caption_tone text not null default '', add column pref_content_language text not null default 'English',
  add column notify_email text not null default '', add column notify_on_approval boolean not null default true, add column notify_on_post_published boolean not null default true,
  add column notify_on_post_failed boolean not null default true, add column notify_on_booking boolean not null default true;

-- Long recordings are analysed by the worker
alter table public.footage_items drop constraint if exists footage_items_status_check;
alter table public.footage_items add constraint footage_items_status_check check (status in ('pending','queued','analyzing','analyzed','failed'));

-- Website booking requests
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  website_id uuid not null references public.websites(id) on delete cascade,
  name text not null, phone text not null, service text, preferred_time text, message text,
  status text not null default 'new' check (status in ('new','confirmed','declined')),
  created_at timestamptz not null default now()
);
alter table public.bookings enable row level security;
create policy "admin all" on public.bookings for all using (public.is_admin()) with check (public.is_admin());

-- Simple rate limiting for public endpoints (only the server touches this table)
create table public.rate_hits (key text not null, at timestamptz not null default now());
create index rate_hits_key_at on public.rate_hits (key, at);
alter table public.rate_hits enable row level security;
