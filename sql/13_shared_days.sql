-- Copias de un día para compartir por enlace (modo borrador, sin usuario). Ejecutar después de 06.
-- Cada copia es una foto del día (rutas, paradas, coordenadas, orden). Vence a los 3 días.
-- Solo los editores ven y manejan la tabla. Quien no tiene usuario solo puede pedir UNA copia por su código (get_shared_day),
-- no puede listar las demás. El código es un uuid aleatorio imposible de adivinar.

create table if not exists public.shared_days (
  id uuid primary key default gen_random_uuid(),
  plan_date date not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '3 days'),
  by uuid default auth.uid()
);

alter table public.shared_days enable row level security;
drop policy if exists editors_all on public.shared_days;
create policy editors_all on public.shared_days for all to authenticated using (public.is_editor()) with check (public.is_editor());

create or replace function public.get_shared_day(p_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select s.data || jsonb_build_object('plan_date', s.plan_date, 'expires_at', s.expires_at)
  from public.shared_days s
  where s.id = p_id and s.expires_at > now()
$$;

revoke all on function public.get_shared_day(uuid) from public;
grant execute on function public.get_shared_day(uuid) to anon, authenticated;
