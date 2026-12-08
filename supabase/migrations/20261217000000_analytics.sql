-- F9: analítica agregada y anonimizada.
--
-- Qué excluye y por qué:
--   - Nada de PII: no se proyectan user_id, email, apodo, nombre, país ni IP.
--   - Las vistas agregan por día/semana/curso/examen/lab/plan y solo publican
--     una fila si representa a 20 usuarios distintos o más (k-anonimato >= 20).
--   - Los contadores se redondean hacia abajo a múltiplos de 10 para reducir
--     la precisión y dificultar la reidentificación.
--   - Las respuestas de exámenes, el contenido de labs, los mensajes y los
--     archivos del usuario nunca se leen en estas vistas.
--   - Los eventos crudos de analytics_events se purgan a los 12 meses.

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  kind text not null check (char_length(kind) between 1 and 40),
  course_id uuid references public.courses(id) on delete set null,
  lesson_id uuid references public.lessons(id) on delete set null,
  props jsonb not null default '{}'::jsonb,
  app_version text not null default '',
  os text not null default '',
  arch text not null default '',
  created_at timestamptz not null default now(),
  constraint analytics_events_props_check
    check (jsonb_typeof(props) = 'object' and pg_column_size(props) <= 2048),
  constraint analytics_events_app_version_check check (char_length(app_version) <= 40),
  constraint analytics_events_os_check check (char_length(os) <= 20),
  constraint analytics_events_arch_check check (char_length(arch) <= 20)
);

alter table public.analytics_events enable row level security;

-- Solo el propio usuario inserta y lee sus eventos; sin update ni delete.
drop policy if exists analytics_events_insert_own on public.analytics_events;
create policy analytics_events_insert_own on public.analytics_events
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists analytics_events_select_own on public.analytics_events;
create policy analytics_events_select_own on public.analytics_events
  for select to authenticated using (auth.uid() = user_id);

create index if not exists analytics_events_created_idx on public.analytics_events (created_at);
create index if not exists analytics_events_kind_created_idx on public.analytics_events (kind, created_at);

-- Retención: 12 meses de eventos crudos.
create extension if not exists pg_cron;

select cron.unschedule('sigcourse-purge-analytics-events')
where exists (select 1 from cron.job where jobname = 'sigcourse-purge-analytics-events');

select cron.schedule(
  'sigcourse-purge-analytics-events',
  '45 3 * * *',
  $$delete from public.analytics_events where created_at < now() - interval '12 months'$$
);

-- Vistas agregadas: solo service_role las lee. Se declaran security_invoker=false
-- para que el dueño de la vista (no el rol que consulta) resuelva las tablas, y
-- se revocan los permisos de anon/authenticated de forma explícita.

create or replace view public.analytics_daily
with (security_invoker = false) as
with activity as (
  select (created_at at time zone 'UTC')::date as day, user_id from public.progress_events
  union
  select (created_at at time zone 'UTC')::date, user_id from public.session_heartbeats
  union
  select (issued_at at time zone 'UTC')::date, user_id from public.certificates
),
active as (
  select day, count(distinct user_id) as usuarios
  from activity
  group by day
),
lessons as (
  select (created_at at time zone 'UTC')::date as day,
    count(distinct user_id) as usuarios, count(*) as total
  from public.progress_events
  where kind = 'lesson_complete'
  group by 1
),
exams as (
  select (submitted_at at time zone 'UTC')::date as day,
    count(distinct user_id) as usuarios, count(*) as total
  from public.exam_attempts
  where submitted_at is not null
  group by 1
),
certs as (
  select (issued_at at time zone 'UTC')::date as day,
    count(distinct user_id) as usuarios, count(*) as total
  from public.certificates
  group by 1
)
select
  a.day,
  (a.usuarios / 10) * 10 as usuarios_activos,
  case when coalesce(l.usuarios, 0) >= 20 then (coalesce(l.total, 0) / 10) * 10 end as lecciones_completadas,
  case when coalesce(e.usuarios, 0) >= 20 then (coalesce(e.total, 0) / 10) * 10 end as examenes_enviados,
  case when coalesce(c.usuarios, 0) >= 20 then (coalesce(c.total, 0) / 10) * 10 end as certificados
from active a
left join lessons l on l.day = a.day
left join exams e on e.day = a.day
left join certs c on c.day = a.day
where a.usuarios >= 20
order by a.day;

create or replace view public.analytics_course
with (security_invoker = false) as
with per_course as (
  select
    course_id,
    count(distinct user_id) as usuarios,
    count(distinct user_id) filter (where kind = 'course_open') as usuarios_inicio,
    count(*) filter (where kind = 'course_open') as inicios,
    count(distinct user_id) filter (where kind = 'lesson_complete') as usuarios_leccion,
    count(*) filter (where kind = 'lesson_complete') as lecciones
  from public.progress_events
  where course_id is not null
  group by course_id
)
select
  c.id as course_id,
  c.slug,
  c.title,
  c.category,
  (p.usuarios / 10) * 10 as usuarios,
  case when p.usuarios_inicio >= 20 then (p.inicios / 10) * 10 end as inicios,
  case when p.usuarios_leccion >= 20 then (p.lecciones / 10) * 10 end as lecciones_completadas
from per_course p
join public.courses c on c.id = p.course_id
where p.usuarios >= 20
order by c.title;

create or replace view public.analytics_feature
with (security_invoker = false) as
select
  date_trunc('week', created_at at time zone 'UTC')::date as semana,
  kind,
  (count(distinct user_id) / 10) * 10 as usuarios,
  (count(*) / 10) * 10 as eventos
from public.analytics_events
group by 1, 2
having count(distinct user_id) >= 20
order by 1, 2;

create or replace view public.analytics_exam
with (security_invoker = false) as
select
  e.id as exam_id,
  c.id as course_id,
  c.title as course_title,
  (count(distinct a.user_id) / 10) * 10 as usuarios,
  (count(*) / 10) * 10 as intentos,
  (count(*) filter (where a.passed) / 10) * 10 as aprobados,
  case when count(distinct a.user_id) filter (where a.score is not null) >= 20
    then round(avg(a.score))::int end as nota_media
from public.exam_attempts a
join public.exams e on e.id = a.exam_id
join public.courses c on c.id = e.course_id
where a.submitted_at is not null
group by e.id, c.id, c.title
having count(distinct a.user_id) >= 20
order by c.title, e.id;

create or replace view public.analytics_lab
with (security_invoker = false) as
select
  l.id as lab_id,
  l.title,
  (count(distinct a.user_id) / 10) * 10 as usuarios,
  (count(*) / 10) * 10 as intentos
from public.lab_attempts a
join public.labs l on l.id = a.lab_id
group by l.id, l.title
having count(distinct a.user_id) >= 20
order by l.title;

-- Un plan con menos de 20 usuarios queda suprimido por completo: es el precio
-- de no poder publicar celdas chicas.
create or replace view public.analytics_plan
with (security_invoker = false) as
select
  s.plan_slug,
  s.status,
  (count(distinct s.user_id) / 10) * 10 as usuarios
from public.subscriptions s
group by s.plan_slug, s.status
having count(distinct s.user_id) >= 20
order by s.plan_slug, s.status;

revoke all on public.analytics_daily from public, anon, authenticated;
revoke all on public.analytics_course from public, anon, authenticated;
revoke all on public.analytics_feature from public, anon, authenticated;
revoke all on public.analytics_exam from public, anon, authenticated;
revoke all on public.analytics_lab from public, anon, authenticated;
revoke all on public.analytics_plan from public, anon, authenticated;

grant select on public.analytics_daily to service_role;
grant select on public.analytics_course to service_role;
grant select on public.analytics_feature to service_role;
grant select on public.analytics_exam to service_role;
grant select on public.analytics_lab to service_role;
grant select on public.analytics_plan to service_role;
