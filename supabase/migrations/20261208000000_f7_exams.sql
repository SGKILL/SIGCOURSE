-- F7: exámenes server-authoritative.
-- El cliente nunca puede leer preguntas correctas ni respuestas; todo pasa por RPC.

create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  duration_min integer not null default 30 check (duration_min between 5 and 240),
  pass_score integer not null default 70 check (pass_score between 1 and 100),
  created_at timestamptz not null default now()
);

create table if not exists public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  position integer not null default 0,
  prompt text not null,
  options jsonb not null,
  correct_index integer not null,
  points integer not null default 1 check (points > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  submitted_at timestamptz,
  score integer,
  passed boolean,
  last_seen_at timestamptz not null default now()
);

create table if not exists public.exam_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.exam_attempts(id) on delete cascade,
  question_id uuid not null references public.exam_questions(id) on delete cascade,
  answer_index integer not null,
  created_at timestamptz not null default now(),
  unique (attempt_id, question_id)
);

alter table public.exams enable row level security;
alter table public.exam_questions enable row level security;
alter table public.exam_attempts enable row level security;
alter table public.exam_answers enable row level security;

drop policy if exists exams_select_auth on public.exams;
create policy exams_select_auth on public.exams for select to authenticated using (true);

-- exam_questions / exam_answers: SIN acceso directo del cliente.
drop policy if exists attempts_select_own on public.exam_attempts;
create policy attempts_select_own on public.exam_attempts for select using (auth.uid() = user_id);

-- Arranca (o retoma) un intento. Devuelve preguntas sin la respuesta correcta.
create or replace function public.start_exam(p_exam_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.exams;
  v_attempt public.exam_attempts;
  v_questions jsonb;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;

  select * into v_exam from public.exams where id = p_exam_id;
  if v_exam.id is null then
    raise exception 'examen no encontrado';
  end if;
  if not exists (
    select 1 from public.enrollments e
    where e.course_id = v_exam.course_id and e.user_id = v_uid and e.status <> 'dropped'
  ) then
    raise exception 'no estás inscripto en este curso';
  end if;

  select * into v_attempt
  from public.exam_attempts a
  where a.user_id = v_uid and a.exam_id = p_exam_id and a.submitted_at is null
  order by a.started_at desc limit 1;

  if v_attempt.id is null or v_attempt.ends_at < now() then
    insert into public.exam_attempts(user_id, exam_id, ends_at)
    values (v_uid, p_exam_id, now() + make_interval(mins => v_exam.duration_min))
    returning * into v_attempt;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'options', q.options) order by q.position), '[]'::jsonb)
  into v_questions
  from (
    select q.*
    from public.exam_questions q
    where q.exam_id = p_exam_id
    order by md5(q.id::text || v_attempt.id::text)
  ) q;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'title', v_exam.title,
    'ends_at', v_attempt.ends_at,
    'remaining_s', greatest(0, floor(extract(epoch from (v_attempt.ends_at - now())))::integer),
    'questions', v_questions
  );
end;
$$;

-- Envía respuestas una sola vez y califica en el servidor.
create or replace function public.submit_exam(p_attempt_id uuid, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.exam_attempts;
  v_exam public.exams;
  v_score integer;
  v_passed boolean;
  v_key text;
  v_idx text;
  v_total integer;
  v_earned integer;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'respuestas inválidas';
  end if;

  select * into v_attempt from public.exam_attempts where id = p_attempt_id for update;
  if v_attempt.id is null or v_attempt.user_id <> v_uid then
    raise exception 'intento no encontrado';
  end if;
  if v_attempt.submitted_at is not null then
    raise exception 'este examen ya fue enviado';
  end if;
  if now() > v_attempt.ends_at + interval '15 seconds' then
    raise exception 'tiempo agotado';
  end if;

  select * into v_exam from public.exams where id = v_attempt.exam_id;

  v_total := 0;
  v_earned := 0;
  for v_key, v_idx in select key, value from jsonb_each_text(p_answers) loop
    -- solo preguntas del examen y respuestas dentro de rango
    perform 1 from public.exam_questions q
    where q.exam_id = v_attempt.exam_id and q.id::text = v_key
      and v_idx ~ '^\d{1,9}$' and v_idx::integer < jsonb_array_length(q.options);
    if not found then
      continue;
    end if;
    insert into public.exam_answers(attempt_id, question_id, answer_index)
    values (v_attempt.id, v_key::uuid, v_idx::integer)
    on conflict (attempt_id, question_id) do update set answer_index = excluded.answer_index;
  end loop;

  select coalesce(sum(q.points), 0),
         coalesce(sum(case when a.answer_index = q.correct_index then q.points else 0 end), 0)
  into v_total, v_earned
  from public.exam_questions q
  left join public.exam_answers a on a.question_id = q.id and a.attempt_id = v_attempt.id
  where q.exam_id = v_attempt.exam_id;

  v_score := case when v_total > 0 then round(100.0 * v_earned / v_total) else 0 end;
  v_passed := v_score >= v_exam.pass_score;

  update public.exam_attempts
  set submitted_at = now(), score = v_score, passed = v_passed
  where id = v_attempt.id;

  return jsonb_build_object('score', v_score, 'passed', v_passed, 'pass_score', v_exam.pass_score);
end;
$$;

-- Resincroniza el reloj del cliente con el servidor.
create or replace function public.exam_heartbeat(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.exam_attempts;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  update public.exam_attempts
  set last_seen_at = now()
  where id = p_attempt_id and user_id = v_uid and submitted_at is null
  returning * into v_attempt;
  if v_attempt.id is null then
    raise exception 'intento no encontrado';
  end if;
  return jsonb_build_object(
    'ends_at', v_attempt.ends_at,
    'remaining_s', greatest(0, floor(extract(epoch from (v_attempt.ends_at - now())))::integer)
  );
end;
$$;

revoke all on function public.start_exam(uuid) from public;
revoke all on function public.start_exam(uuid) from anon;
grant execute on function public.start_exam(uuid) to authenticated;

revoke all on function public.submit_exam(uuid, jsonb) from public;
revoke all on function public.submit_exam(uuid, jsonb) from anon;
grant execute on function public.submit_exam(uuid, jsonb) to authenticated;

revoke all on function public.exam_heartbeat(uuid) from public;
revoke all on function public.exam_heartbeat(uuid) from anon;
grant execute on function public.exam_heartbeat(uuid) to authenticated;

create index if not exists exam_questions_exam_idx on public.exam_questions (exam_id, position);
create index if not exists exam_attempts_user_idx on public.exam_attempts (user_id, exam_id);
