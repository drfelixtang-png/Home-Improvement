-- Health data now comes from a Google Sheet export (Health Data Export app), not a webhook.
-- The webhook's raw log and per-record tables were never used, so they are removed; health_daily stays.
drop table if exists public.health_records;
drop table if exists public.health_raw;
alter table public.health_daily alter column source set default 'sheet';
