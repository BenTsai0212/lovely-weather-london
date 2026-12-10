-- Store completed stage weather battle verdicts
create table if not exists public.verdicts (
  id uuid primary key default gen_random_uuid(),
  winner text not null check (winner in ('rain', 'fog', 'sun', 'tied')),
  rain_pct smallint not null check (rain_pct between 0 and 100),
  fog_pct smallint not null check (fog_pct between 0 and 100),
  sun_pct smallint not null check (sun_pct between 0 and 100),
  total_casts integer not null default 0 check (total_casts >= 0),
  duration_sec integer not null default 60 check (duration_sec between 5 and 600),
  actual_temp_c smallint not null default 11,
  actual_condition text not null default 'Spitting',
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists verdicts_created_at_desc_idx
  on public.verdicts (created_at desc);

alter table public.verdicts enable row level security;

grant select on public.verdicts to anon, authenticated;
grant insert on public.verdicts to authenticated;

create policy "Anyone can view weather verdicts"
  on public.verdicts
  for select
  to anon, authenticated
  using (true);

create policy "Authenticated and anonymous users can record verdicts"
  on public.verdicts
  for insert
  to authenticated
  with check ((select auth.uid()) = created_by);
