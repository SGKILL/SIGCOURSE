-- F8: certificados de participacion.
-- Emision solo por RPC (valida >= 80% de lecciones); el cliente solo puede leer los propios.

create extension if not exists pgcrypto;

create table if not exists public.certificates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  serial text not null unique,
  hash text not null,
  issued_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (user_id, course_id)
);

alter table public.certificates enable row level security;
drop policy if exists certificates_select_own on public.certificates;
create policy certificates_select_own on public.certificates for select using (auth.uid() = user_id);
-- sin insert/update/delete para el cliente: solo la RPC.

drop view if exists public.certificate_registry;
create view public.certificate_registry
with (security_invoker = false) as
select
  c.serial,
  c.hash,
  co.title as course_title,
  c.issued_at,
  (c.revoked_at is null) as valid
from public.certificates c
join public.courses co on co.id = c.course_id;

grant select on public.certificate_registry to anon, authenticated;

create or replace function public.issue_certificate(p_course_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_course public.courses;
  v_profile public.profiles;
  v_cert public.certificates;
  v_total integer;
  v_done integer;
  v_serial text;
  v_hash text;
  v_already boolean := false;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;

  select * into v_course from public.courses where id = p_course_id;
  if v_course.id is null then
    raise exception 'curso no encontrado';
  end if;
  if not exists (
    select 1 from public.enrollments e
    where e.course_id = p_course_id and e.user_id = v_uid and e.status <> 'dropped'
  ) then
    raise exception 'no estás inscripto en este curso';
  end if;

  select count(*) into v_total
  from public.lessons l join public.modules m on m.id = l.module_id
  where m.course_id = p_course_id;

  select count(distinct pe.lesson_id) into v_done
  from public.progress_events pe
  join public.lessons l on l.id = pe.lesson_id
  join public.modules m on m.id = l.module_id
  where m.course_id = p_course_id
    and pe.user_id = v_uid
    and (
      pe.kind = 'video_completed'
      or coalesce((pe.meta->>'position_s')::numeric, 0) >= greatest(0, coalesce((pe.meta->>'duration_s')::numeric, 0) - 3)
    );

  if v_total = 0 then
    raise exception 'el curso no tiene lecciones';
  end if;
  if v_done * 100 < v_total * 80 then
    raise exception 'progreso insuficiente: % de % lecciones (mínimo 80%%)', v_done, v_total;
  end if;

  select * into v_cert from public.certificates where user_id = v_uid and course_id = p_course_id;
  if v_cert.id is not null then
    v_already := true;
  else
    v_serial := 'SIG-' || upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 12));
    v_hash := encode(digest(v_uid::text || '|' || p_course_id::text || '|' || v_serial || '|' || date_trunc('second', now())::text, 'sha256'), 'hex');
    insert into public.certificates(user_id, course_id, serial, hash)
    values (v_uid, p_course_id, v_serial, v_hash)
    returning * into v_cert;
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  return jsonb_build_object(
    'serial', v_cert.serial,
    'hash', v_cert.hash,
    'course_title', v_course.title,
    'apodo', coalesce(v_profile.apodo, ''),
    'issued_at', v_cert.issued_at,
    'already', v_already
  );
end;
$$;

revoke all on function public.issue_certificate(uuid) from public;
revoke all on function public.issue_certificate(uuid) from anon;
grant execute on function public.issue_certificate(uuid) to authenticated;
