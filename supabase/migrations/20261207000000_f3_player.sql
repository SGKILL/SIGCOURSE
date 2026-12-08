-- F3: acceso a la fuente de una lección para el proxy local y progreso del player.
-- La URL de origen nunca llega al webview: solo la pide el proceso Go con la sesión
-- del usuario y se valida que esté inscripto en el curso.

create or replace function public.get_lesson_source(p_lesson_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
begin
  if auth.uid() is null then
    raise exception 'sesión requerida';
  end if;

  select ls.source_url into v_url
  from public.lesson_sources ls
  join public.lessons l on l.id = ls.lesson_id
  join public.modules m on m.id = l.module_id
  join public.enrollments e on e.course_id = m.course_id
  where ls.lesson_id = p_lesson_id
    and e.user_id = auth.uid()
    and e.status <> 'dropped'
  limit 1;

  if v_url is null then
    raise exception 'lección sin fuente o sin inscripción';
  end if;
  return v_url;
end;
$$;

revoke all on function public.get_lesson_source(uuid) from public;
revoke all on function public.get_lesson_source(uuid) from anon;
grant execute on function public.get_lesson_source(uuid) to authenticated;

create index if not exists progress_events_user_lesson_idx
  on public.progress_events (user_id, lesson_id, created_at desc);
