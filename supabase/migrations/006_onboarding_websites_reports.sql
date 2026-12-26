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
