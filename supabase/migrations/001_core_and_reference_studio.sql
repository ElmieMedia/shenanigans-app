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
