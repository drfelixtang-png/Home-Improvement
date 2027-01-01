-- Health tab: data from the owner's Samsung Galaxy Fit3, sent by phone apps from Android Health Connect.
-- health_raw keeps every delivery exactly as it arrived (for checking and re-reading);
-- health_daily holds one row per day, worked out from those deliveries.
create table public.health_raw (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  received_at timestamptz not null default now(),
  source text not null default 'webhook',      -- 'webhook' or 'sheet'
  payload jsonb not null
);
create index health_raw_user_idx on public.health_raw (user_id, received_at desc);
alter table public.health_raw enable row level security;
create policy "owner only" on public.health_raw for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table public.health_daily (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,                           -- Vancouver date; sleep belongs to the morning it ended
  steps integer,
  distance_m numeric,
  active_kcal numeric,
  total_kcal numeric,
  active_min integer,                          -- minutes of recorded exercise
  sleep_start timestamptz,
  sleep_end timestamptz,
  sleep_min integer,
  deep_min integer, rem_min integer, light_min integer, awake_min integer,
  resting_hr numeric, avg_hr numeric, min_hr numeric, max_hr numeric,
  spo2 numeric,                                -- average blood oxygen, %
  weight_kg numeric, body_fat numeric,
  workouts jsonb not null default '[]'::jsonb, -- [{type, start, end, minutes, title}]
  extra jsonb not null default '{}'::jsonb,    -- anything else that arrives (for example stress or respiratory rate)
  source text not null default 'webhook',
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.health_daily enable row level security;
create policy "owner only" on public.health_daily for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Individual Health Connect records, each kept once (the app sends only new records, and may resend).
create table public.health_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,                           -- record id, or type + times when there is no id
  type text not null,                          -- steps, sleep, heart_rate, exercise, weight, ...
  start_at timestamptz,
  end_at timestamptz,
  origin text not null default '',             -- app that wrote it (Samsung Health, the phone, ...)
  value jsonb not null,
  received_at timestamptz not null default now(),
  primary key (user_id, key)
);
create index health_records_user_time_idx on public.health_records (user_id, start_at);
alter table public.health_records enable row level security;
create policy "owner only" on public.health_records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
