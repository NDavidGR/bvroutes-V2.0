-- Horario de apertura de las tiendas, capturado por los vendedores en horarios.html. Ejecutar después de 16.
--
-- Qué hace:
--  · Crea la lista de vendedores (vendors: usuario + nombre), igual que editors pero SIN permiso de editar la app.
--    Un vendedor no puede leer ni cambiar nada directamente; solo usa las tres funciones de abajo.
--  · vendor_routes()            → rutas activas con cuántas tiendas tienen y a cuántas les falta la hora.
--  · vendor_stops(ruta)         → tiendas activas de esa ruta con su hora de apertura, quién la puso y cuándo.
--  · vendor_set_hour(tienda, hora) → pone la hora SOLO si la tienda no tiene ninguna. Después queda cerrada:
--    un vendedor ya no puede cambiarla (da el error ya_tiene_hora); solo un editor, desde el panel de la parada.
--    Si dos vendedores mandan a la vez, gana el primero y el segundo recibe ya_tiene_hora.
--    Si el mismo vendedor repite el mismo envío (por mala señal), se acepta sin error.
--  · Cada hora puesta queda en el Historial (changes) con el nombre de quien la puso y source = 'vendor'.
--  · Los editores también pueden usar la página (con las mismas reglas: no pisan una hora ya puesta).
--  · Se puede ejecutar más de una vez.

create table if not exists public.vendors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null
);
alter table public.vendors enable row level security;
drop policy if exists vendors_read on public.vendors;
create policy vendors_read on public.vendors for select to authenticated using (public.is_editor());   -- los editores ven la lista; nadie la cambia desde la app

create or replace function public.is_vendor()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.vendors where user_id = auth.uid()) $$;

create or replace function public._can_capture()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.is_editor() or public.is_vendor() $$;

create or replace function public._person_name(u uuid)
returns text language sql stable security definer set search_path = ''
as $$ select coalesce((select name from public.vendors where user_id = u), (select name from public.editors where user_id = u)) $$;

-- El historial automático de paradas (03) ahora toma el origen del cambio de una variable de la transacción;
-- sin ella sigue siendo 'admin', igual que antes.
create or replace function public.log_stop_edit() returns trigger language plpgsql as $$
declare b jsonb := '{}'; a jsonb := '{}'; k text; o jsonb := to_jsonb(old); n jsonb := to_jsonb(new);
begin
  for k in select jsonb_object_keys(n) loop
    continue when k in ('updated_at');
    if o -> k is distinct from n -> k then b := b || jsonb_build_object(k, o -> k); a := a || jsonb_build_object(k, n -> k); end if;
  end loop;
  if a = '{}'::jsonb then return new; end if;
  insert into public.changes(type, stop_id, before, after, source)
  values (case when old.active and not new.active then 'deactivate'
               when not old.active and new.active then 'reactivate' else 'edit' end,
          new.id, b, a, coalesce(nullif(current_setting('bv.source', true), ''), 'admin'));
  return new;
end $$;

create or replace function public.vendor_routes()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public._can_capture() then raise exception 'sin_acceso'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'destination', r.destination, 'color', r.color,
                                        'total', t.total, 'pending', t.pending) order by length(r.id), r.id)
    from public.routes r
    cross join lateral (
      select count(*)::int as total, (count(*) filter (where s.opens_at is null))::int as pending
      from public.route_stops rs join public.stops s on s.id = rs.stop_id
      where rs.route_id = r.id and s.active) t
    where r.active and t.total > 0), '[]'::jsonb);
end $$;

create or replace function public.vendor_stops(p_route text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public._can_capture() then raise exception 'sin_acceso'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'opens_at', to_char(s.opens_at, 'HH24:MI'),
                                        'set_by', w.who, 'set_at', w.at)
                     order by rs.position nulls last, s.name)
    from public.route_stops rs
    join public.stops s on s.id = rs.stop_id
    left join lateral (
      select c.at, public._person_name(c.by) as who
      from public.changes c
      where c.stop_id = s.id and c.type = 'edit' and c.after ? 'opens_at'
      order by c.id desc limit 1) w on s.opens_at is not null
    where rs.route_id = p_route and s.active), '[]'::jsonb);
end $$;

create or replace function public.vendor_set_hour(p_stop uuid, p_time time)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare s record; last_by uuid;
begin
  if not public._can_capture() then raise exception 'sin_acceso'; end if;
  if p_time is null then raise exception 'hora_vacia'; end if;

  select id, active, opens_at into s from public.stops where id = p_stop for update;   -- bloquea la fila: el segundo en llegar espera y ve la hora ya puesta
  if not found or not s.active then raise exception 'parada_no_existe'; end if;

  if s.opens_at is not null then
    select c.by into last_by from public.changes c
      where c.stop_id = p_stop and c.type = 'edit' and c.after ? 'opens_at' order by c.id desc limit 1;
    if s.opens_at = p_time and last_by is not distinct from auth.uid() then   -- mismo vendedor, misma hora: reintento
      return jsonb_build_object('id', p_stop, 'opens_at', to_char(p_time, 'HH24:MI'), 'set_by', public._person_name(auth.uid()), 'set_at', now());
    end if;
    raise exception 'ya_tiene_hora';
  end if;

  perform set_config('bv.source', 'vendor', true);   -- solo dentro de esta transacción
  update public.stops set opens_at = p_time where id = p_stop;
  perform set_config('bv.source', '', true);

  return jsonb_build_object('id', p_stop, 'opens_at', to_char(p_time, 'HH24:MI'), 'set_by', public._person_name(auth.uid()), 'set_at', now());
end $$;

revoke all on function public.is_vendor() from public, anon;
revoke all on function public._can_capture() from public, anon, authenticated;
revoke all on function public._person_name(uuid) from public, anon, authenticated;
revoke all on function public.vendor_routes() from public, anon;
revoke all on function public.vendor_stops(text) from public, anon;
revoke all on function public.vendor_set_hour(uuid, time) from public, anon;
grant execute on function public.is_vendor() to authenticated;
grant execute on function public.vendor_routes() to authenticated;
grant execute on function public.vendor_stops(text) to authenticated;
grant execute on function public.vendor_set_hour(uuid, time) to authenticated;

-- ── Crear el usuario de un vendedor ──────────────────────────────────────────────────────
-- 1) Supabase → Authentication → Users → Add user → Create new user: correo y contraseña del vendedor, con «Auto Confirm User» marcado.
-- 2) Ejecutar esto (cambia el correo y el nombre) para darle acceso solo a la página de horarios:
--
--   insert into public.vendors(user_id, name)
--     select id, 'NOMBRE DEL VENDEDOR' from auth.users where email = 'CORREO_DEL_VENDEDOR'
--     on conflict (user_id) do update set name = excluded.name;
--
-- 3) Comprobar (una fila por vendedor, con su nombre):
--   select v.name, u.email from public.vendors v join auth.users u on u.id = v.user_id;
--
-- Quitarle el acceso a un vendedor (sus horas ya puestas se quedan):
--   delete from public.vendors where user_id = (select id from auth.users where email = 'CORREO_DEL_VENDEDOR');
