-- F11b: canal de chat exclusivo para PRO y acceso por plan.

alter table public.chat_channels
  add column if not exists min_plan text references public.plans(slug);

insert into public.chat_channels(slug, name, category, position, min_plan)
values ('pro', 'pro', null, 10, 'pro')
on conflict (slug) do update set min_plan = 'pro';

update public.plans
set features = features || '["chat exclusivo pro"]'::jsonb
where slug = 'pro' and not features @> '["chat exclusivo pro"]'::jsonb;

-- true si el plan activo del usuario es igual o superior a p_slug.
create or replace function public.has_plan(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.subscriptions s
    join public.plans p on p.slug = s.plan_slug
    where s.user_id = auth.uid()
      and s.status = 'active'
      and (s.expires_at is null or s.expires_at > now())
      and p.position >= (select position from public.plans where slug = p_slug)
  );
$$;

grant execute on function public.has_plan(text) to authenticated;

-- Los mensajes de canales con min_plan solo se leen/escriben con el plan.
drop policy if exists messages_select_auth on public.chat_messages;
create policy messages_select_auth on public.chat_messages for select to authenticated using (
  exists (
    select 1 from public.chat_channels c
    where c.id = channel_id and (c.min_plan is null or public.has_plan(c.min_plan))
  )
);

drop policy if exists messages_insert_own on public.chat_messages;
create policy messages_insert_own on public.chat_messages for insert to authenticated with check (
  auth.uid() = user_id
  and exists (
    select 1 from public.chat_channels c
    where c.id = channel_id and (c.min_plan is null or public.has_plan(c.min_plan))
  )
);
