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
