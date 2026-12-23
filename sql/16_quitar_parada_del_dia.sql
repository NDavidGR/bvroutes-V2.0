-- Quitar una parada del plan del día de una ruta (cuando se decide no enviarla). Ejecutar después de 14.
--
-- Qué hace remove_plan_stop(fecha, ruta, clave):
--  · Quita la línea del plan del día de esa ruta. La tienda NO se borra del catálogo (stops) ni pierde su pin: solo sale de ese día.
--  · Quita también su texto del Input (input_text) de la ruta. Sin esto, el siguiente ORGANIZE del Plan del día la devolvería al plan.
--  · Deja un evento en day_plan_moves (action = 'remove'): quién, cuándo, de qué ruta y en qué posición estaba, y la ruta antes y después.
--    El cambio de la fila también queda como versión en day_plan_versions (el evento guarda su id), así que se puede recuperar desde el historial del Plan.
--  · La clave de la parada es la misma que usa la app: 's:<stop_id>' o, si no está reconocida, 'r:<texto>'.
--  · Si la parada ya no está en el plan de la ruta, avisa con un error y no cambia nada.

alter table public.day_plan_moves add column if not exists action text not null default 'move';
alter table public.day_plan_moves drop constraint if exists day_plan_moves_action_check;
alter table public.day_plan_moves add constraint day_plan_moves_action_check check (action in ('move', 'remove'));
alter table public.day_plan_moves alter column to_route drop not null;   -- en un 'remove' no hay ruta destino
alter table public.day_plan_moves alter column to_pos drop not null;

create or replace function public.remove_plan_stop(p_date date, p_route text, p_key text)
returns jsonb language plpgsql set search_path = public as $$
declare
  a public.day_plans; i integer; ln jsonb; al jsonb; v bigint; ev bigint;
begin
  if p_date is null or p_route is null or p_key is null then raise exception 'Faltan datos del movimiento'; end if;

  select * into a from public.day_plans where plan_date = p_date and route_id = p_route for update;
  if not found then raise exception 'La ruta % no tiene plan ese día', p_route; end if;

  select x.n::integer, x.e into i, ln
  from jsonb_array_elements(a.lines) with ordinality as x(e, n)
  where case when nullif(x.e->>'stop_id', '') is not null then 's:' || (x.e->>'stop_id') else 'r:' || coalesce(x.e->>'raw', '') end = p_key
  order by x.n limit 1;
  if i is null then raise exception 'Esa parada ya no está en el plan de la ruta %', p_route; end if;

  al := a.lines - (i - 1);
  update public.day_plans set lines = al, input_text = public._input_without(a.input_text, ln->>'raw') where id = a.id;
  select max(id) into v from public.day_plan_versions where plan_id = a.id;

  insert into public.day_plan_moves(action, plan_date, stop_id, line, from_route, to_route, from_pos, to_pos, before, after, from_version_id, to_version_id)
  values ('remove', p_date, nullif(ln->>'stop_id', '')::uuid, ln, p_route, null, i, null,
          jsonb_build_object(p_route, a.lines), jsonb_build_object(p_route, al), v, null)
  returning id into ev;

  return jsonb_build_object('event_id', ev, 'routes', jsonb_build_object(p_route, al));
end $$;

revoke all on function public.remove_plan_stop(date, text, text) from public, anon;
grant execute on function public.remove_plan_stop(date, text, text) to authenticated;
