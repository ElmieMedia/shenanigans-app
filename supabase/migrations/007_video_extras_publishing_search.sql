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
