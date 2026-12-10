-- Create casts table for 60-second rolling London weather battles
create table if not exists public.casts (
  id uuid primary key default gen_random_uuid(),
  faction text not null check (faction in ('rain', 'fog', 'sun')),
  intensity smallint not null default 1 check (intensity between 1 and 10),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists casts_created_at_desc_idx
  on public.casts (created_at desc);

alter table public.casts enable row level security;

grant select on public.casts to anon, authenticated;
grant insert on public.casts to authenticated;

create policy "Anyone can view recent weather casts"
  on public.casts
  for select
  to anon, authenticated
  using (true);

create policy "Authenticated and anonymous users can insert own casts"
  on public.casts
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.casts;
