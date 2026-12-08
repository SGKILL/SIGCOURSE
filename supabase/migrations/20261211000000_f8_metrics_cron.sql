-- F8: retención de heartbeats (12 meses) con pg_cron.

create extension if not exists pg_cron;

create index if not exists session_heartbeats_created_idx on public.session_heartbeats (created_at);

select cron.unschedule('sigcourse-purge-heartbeats')
where exists (select 1 from cron.job where jobname = 'sigcourse-purge-heartbeats');

select cron.schedule(
  'sigcourse-purge-heartbeats',
  '15 3 * * *',
  $$delete from public.session_heartbeats where created_at < now() - interval '12 months'$$
);
