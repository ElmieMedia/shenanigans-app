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
