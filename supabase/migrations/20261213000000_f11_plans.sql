-- F11: planes, suscripciones y entitlements (monetización).

create table if not exists public.plans (
  slug text primary key,
  name text not null,
  price_cents integer not null default 0 check (price_cents >= 0),
  currency text not null default 'USD',
  features jsonb not null default '[]'::jsonb,
  highlight boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

insert into public.plans(slug, name, price_cents, currency, features, highlight, position) values
  ('free', 'gratis', 0, 'USD', '["catalogo completo","progreso y certificados","chat general","leaderboard"]', false, 0),
  ('pro', 'pro', 900, 'USD', '["fuentes personalizadas","color de nombre y bordes","chat en todos los canales","badge pro en el chat"]', true, 1),
  ('elite', 'elite', 2900, 'USD', '["todo lo de pro","tutoria mensual 1:1","soporte prioritario","acceso anticipado a labs"]', false, 2),
  ('tutoria', 'tutoria 1:1', 4900, 'USD', '["sesion de 60 min","repaso de un curso","plan de estudio a medida"]', false, 3)
on conflict (slug) do nothing;

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_slug text not null references public.plans(slug) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'expired', 'cancelled')),
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  expires_at timestamptz,
  unique (user_id, plan_slug)
);

alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;

drop policy if exists plans_select_auth on public.plans;
create policy plans_select_auth on public.plans for select to authenticated using (true);

drop policy if exists subscriptions_select_own on public.subscriptions;
create policy subscriptions_select_own on public.subscriptions for select using (auth.uid() = user_id);

-- Plan activo del usuario (o free).
create or replace function public.my_plan()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_sub public.subscriptions;
  v_plan public.plans;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;

  select s.* into v_sub
  from public.subscriptions s
  join public.plans p on p.slug = s.plan_slug
  where s.user_id = v_uid
    and s.status = 'active'
    and (s.expires_at is null or s.expires_at > now())
  order by p.position desc
  limit 1;

  if v_sub.id is null then
    select * into v_plan from public.plans where slug = 'free';
    return jsonb_build_object(
      'slug', v_plan.slug, 'name', v_plan.name, 'status', 'active',
      'price_cents', v_plan.price_cents, 'features', v_plan.features, 'expires_at', null
    );
  end if;

  select * into v_plan from public.plans where slug = v_sub.plan_slug;
  return jsonb_build_object(
    'slug', v_plan.slug, 'name', v_plan.name, 'status', v_sub.status,
    'price_cents', v_plan.price_cents, 'features', v_plan.features, 'expires_at', v_sub.expires_at
  );
end;
$$;

-- Solicitar un plan (el pago se coordina por email/cripto).
create or replace function public.request_plan(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_plan public.plans;
  v_existing public.subscriptions;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  select * into v_plan from public.plans where slug = p_slug;
  if v_plan.slug is null or v_plan.price_cents = 0 then
    raise exception 'plan inválido';
  end if;
  select * into v_existing from public.subscriptions where user_id = v_uid and plan_slug = p_slug;
  if v_existing.status = 'active' then
    raise exception 'ya tienes ese plan activo';
  end if;
  insert into public.subscriptions(user_id, plan_slug, status)
  values (v_uid, p_slug, 'pending')
  on conflict (user_id, plan_slug) do update set status = 'pending', requested_at = now();
  return jsonb_build_object('slug', p_slug, 'status', 'pending');
end;
$$;

revoke all on function public.my_plan() from public;
revoke all on function public.my_plan() from anon;
grant execute on function public.my_plan() to authenticated;

revoke all on function public.request_plan(text) from public;
revoke all on function public.request_plan(text) from anon;
grant execute on function public.request_plan(text) to authenticated;

-- El equipo activa planes a mano (service_role) hasta integrar pagos.
insert into public.subscriptions(user_id, plan_slug, status, started_at)
values ('f61efb31-53e7-4aa4-a744-59be83b1dfdc', 'pro', 'active', now())
on conflict (user_id, plan_slug) do update set status = 'active', started_at = now();
