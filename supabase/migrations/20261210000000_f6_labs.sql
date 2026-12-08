-- F6: labs aislados con Firejail.
-- El cliente puede listar labs y leer sus intentos; arrancar y calificar pasa por RPC.

create table if not exists public.labs (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  instructions text not null default '',
  allowlist jsonb not null default '[]'::jsonb,
  denylist jsonb not null default '[]'::jsonb,
  rubric jsonb not null default '{}'::jsonb,
  time_limit_min integer not null default 60 check (time_limit_min between 5 and 480),
  created_at timestamptz not null default now()
);

create table if not exists public.lab_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lab_id uuid not null references public.labs(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'active' check (status in ('active', 'submitted', 'abandoned')),
  evidence jsonb,
  grade integer,
  passed boolean
);

alter table public.labs enable row level security;
alter table public.lab_attempts enable row level security;

drop policy if exists labs_select_auth on public.labs;
create policy labs_select_auth on public.labs for select to authenticated using (true);

drop policy if exists lab_attempts_select_own on public.lab_attempts;
create policy lab_attempts_select_own on public.lab_attempts for select using (auth.uid() = user_id);

-- Arranca un intento nuevo (o retoma uno activo).
create or replace function public.start_lab(p_lab_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_lab public.labs;
  v_attempt public.lab_attempts;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  select * into v_lab from public.labs where id = p_lab_id;
  if v_lab.id is null then
    raise exception 'lab no encontrado';
  end if;
  if not exists (
    select 1 from public.enrollments e
    where e.course_id = v_lab.course_id and e.user_id = v_uid and e.status <> 'dropped'
  ) then
    raise exception 'no estás inscripto en este curso';
  end if;

  select * into v_attempt
  from public.lab_attempts a
  where a.user_id = v_uid and a.lab_id = p_lab_id and a.status = 'active'
  order by a.started_at desc limit 1;

  if v_attempt.id is null then
    insert into public.lab_attempts(user_id, lab_id) values (v_uid, p_lab_id)
    returning * into v_attempt;
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'lab_id', v_lab.id,
    'title', v_lab.title,
    'instructions', v_lab.instructions,
    'allowlist', v_lab.allowlist,
    'denylist', v_lab.denylist,
    'time_limit_min', v_lab.time_limit_min,
    'started_at', v_attempt.started_at
  );
end;
$$;

-- Califica por evidencia (archivos del workdir) contra la rúbrica server-side.
create or replace function public.grade_lab(p_attempt_id uuid, p_evidence jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.lab_attempts;
  v_lab public.labs;
  v_req jsonb;
  v_files jsonb;
  v_total integer := 0;
  v_ok integer := 0;
  v_found jsonb;
  v_feedback text[] := '{}';
  v_grade integer;
  v_passed boolean;
  v_file jsonb;
  v_name text;
  v_hash text;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  if p_evidence is null or jsonb_typeof(p_evidence) <> 'object' then
    raise exception 'evidencia inválida';
  end if;

  select * into v_attempt from public.lab_attempts where id = p_attempt_id for update;
  if v_attempt.id is null or v_attempt.user_id <> v_uid then
    raise exception 'intento no encontrado';
  end if;
  if v_attempt.status <> 'active' then
    raise exception 'este intento ya fue enviado';
  end if;
  select * into v_lab from public.labs where id = v_attempt.lab_id;
  v_req := coalesce(v_lab.rubric->'files', '[]'::jsonb);
  v_files := coalesce(p_evidence->'files', '[]'::jsonb);

  for v_file in select value from jsonb_array_elements(v_req) loop
    v_total := v_total + 1;
    v_name := v_file->>'path';
    v_hash := v_file->>'sha256';
    select value into v_found
    from jsonb_array_elements(v_files)
    where value->>'path' = v_name
      and (v_hash is null or value->>'sha256' = v_hash)
    limit 1;
    if v_found is not null then
      v_ok := v_ok + 1;
    else
      v_feedback := array_append(v_feedback, 'falta ' || coalesce(v_name, '?') || (case when v_hash is null then '' else ' con el hash esperado' end));
    end if;
  end loop;

  v_grade := case when v_total > 0 then round(100.0 * v_ok / v_total) else 0 end;
  v_passed := v_total > 0 and v_ok = v_total;

  update public.lab_attempts
  set status = 'submitted', ended_at = now(), evidence = p_evidence, grade = v_grade, passed = v_passed
  where id = v_attempt.id;

  return jsonb_build_object('grade', v_grade, 'passed', v_passed, 'feedback', array_to_string(v_feedback, '; '));
end;
$$;

revoke all on function public.start_lab(uuid) from public;
revoke all on function public.start_lab(uuid) from anon;
grant execute on function public.start_lab(uuid) to authenticated;

revoke all on function public.grade_lab(uuid, jsonb) from public;
revoke all on function public.grade_lab(uuid, jsonb) from anon;
grant execute on function public.grade_lab(uuid, jsonb) to authenticated;

create index if not exists labs_course_idx on public.labs (course_id);
create index if not exists lab_attempts_user_idx on public.lab_attempts (user_id, lab_id);
