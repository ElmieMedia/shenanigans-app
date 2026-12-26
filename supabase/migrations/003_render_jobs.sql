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
