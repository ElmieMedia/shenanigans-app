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
