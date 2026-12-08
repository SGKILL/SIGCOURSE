-- F10: comunidad (chat por canales, leaderboard, reportes) y vista agregada de métricas.

-- Reportes que los usuarios nos mandan.
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(subject) between 3 and 120),
  body text not null check (char_length(body) between 3 and 4000),
  status text not null default 'open' check (status in ('open', 'read', 'closed')),
  created_at timestamptz not null default now()
);

alter table public.reports enable row level security;
drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports for insert with check (auth.uid() = user_id);
drop policy if exists reports_select_own on public.reports;
create policy reports_select_own on public.reports for select using (auth.uid() = user_id);

-- Chat: un canal general + uno por categoría.
create table if not exists public.chat_channels (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  category text,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

alter table public.chat_channels enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists channels_select_auth on public.chat_channels;
create policy channels_select_auth on public.chat_channels for select to authenticated using (true);

drop policy if exists messages_select_auth on public.chat_messages;
create policy messages_select_auth on public.chat_messages for select to authenticated using (true);
drop policy if exists messages_insert_own on public.chat_messages;
create policy messages_insert_own on public.chat_messages for insert to authenticated with check (auth.uid() = user_id);

insert into public.chat_channels(slug, name, category, position) values
  ('general', 'general', null, 0),
  ('blue-team', 'Blue Team', 'Blue Team', 1),
  ('cloud', 'Cloud', 'Cloud', 2),
  ('forensics', 'Forensics', 'Forensics', 3),
  ('linux', 'Linux', 'Linux', 4),
  ('malware', 'Malware', 'Malware', 5),
  ('network-security', 'Network Security', 'Network Security', 6),
  ('programming', 'Programming', 'Programming', 7),
  ('red-team', 'Red Team', 'Red Team', 8),
  ('web-security', 'Web Security', 'Web Security', 9)
on conflict (slug) do nothing;

-- Leaderboard público (solo apodo + agregados).
drop view if exists public.leaderboard;
create view public.leaderboard
with (security_invoker = false) as
select
  p.apodo,
  count(distinct pe.lesson_id) filter (where pe.kind = 'video_completed') as completed,
  count(distinct pe.lesson_id) as lessons,
  max(pe.created_at) as last_activity
from public.profiles p
join public.progress_events pe on pe.user_id = p.id
group by p.id, p.apodo;

grant select on public.leaderboard to authenticated;

-- Métricas agregadas para reportes comerciales: sin PII, solo el equipo
-- (service_role). No se expone al cliente.
drop view if exists public.metrics_course_country;
create view public.metrics_course_country
with (security_invoker = false) as
select
  coalesce(p.pais, '') as pais,
  coalesce(c.category, '') as categoria,
  count(distinct pe.user_id) as usuarios,
  count(*) as eventos
from public.progress_events pe
join public.profiles p on p.id = pe.user_id
left join public.courses c on c.id = pe.course_id
group by 1, 2;

revoke all on public.metrics_course_country from anon, authenticated;

create index if not exists chat_messages_channel_idx on public.chat_messages (channel_id, created_at desc);
create index if not exists reports_user_idx on public.reports (user_id, created_at desc);
