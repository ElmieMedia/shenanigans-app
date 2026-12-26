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
