-- Reemplazo atómico del contenido de un curso (módulos, lecciones y fuentes).
-- Solo lo usa cmd/ingest con la service role key; ningún cliente puede ejecutarlo.

create or replace function public.replace_course_content(p_course_id uuid, p_modules jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_module jsonb;
  v_lesson jsonb;
  v_module_id uuid;
  v_lesson_id uuid;
  v_position integer := 0;
  v_lesson_position integer;
  v_count integer := 0;
begin
  if p_course_id is null then
    raise exception 'p_course_id requerido';
  end if;
  if p_modules is null or jsonb_typeof(p_modules) <> 'array' then
    raise exception 'p_modules debe ser un array JSON';
  end if;

  delete from public.modules where course_id = p_course_id;

  for v_module in select value from jsonb_array_elements(p_modules) loop
    v_position := v_position + 1;
    insert into public.modules(course_id, position, title)
    values (
      p_course_id,
      coalesce(nullif(v_module->>'position', '')::integer, v_position),
      coalesce(nullif(trim(v_module->>'title'), ''), 'Contenido')
    )
    returning id into v_module_id;

    v_lesson_position := 0;
    for v_lesson in select value from jsonb_array_elements(coalesce(v_module->'lessons', '[]'::jsonb)) loop
      v_lesson_position := v_lesson_position + 1;
      insert into public.lessons(module_id, position, title, kind)
      values (
        v_module_id,
        coalesce(nullif(v_lesson->>'position', '')::integer, v_lesson_position),
        coalesce(nullif(trim(v_lesson->>'title'), ''), 'Leccion'),
        coalesce(nullif(trim(v_lesson->>'kind'), ''), 'video')
      )
      returning id into v_lesson_id;

      if coalesce(trim(v_lesson->>'source_url'), '') <> '' then
        insert into public.lesson_sources(lesson_id, source_url)
        values (v_lesson_id, trim(v_lesson->>'source_url'));
      end if;
      v_count := v_count + 1;
    end loop;
  end loop;

  update public.courses set updated_at = now() where id = p_course_id;
  return v_count;
end;
$$;

revoke all on function public.replace_course_content(uuid, jsonb) from public;
revoke all on function public.replace_course_content(uuid, jsonb) from anon;
revoke all on function public.replace_course_content(uuid, jsonb) from authenticated;
grant execute on function public.replace_course_content(uuid, jsonb) to service_role;
