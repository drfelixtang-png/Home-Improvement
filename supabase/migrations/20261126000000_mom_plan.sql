-- Mom page (媽媽): one money plan per owner, kept as a single JSON document.
create table public.mom_plan (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.mom_plan enable row level security;
create policy "owner only" on public.mom_plan for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
