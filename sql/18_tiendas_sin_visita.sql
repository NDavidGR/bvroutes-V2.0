-- Tiendas que llevan días sin entrar en ningún plan del día (para sinvisita.html). Ejecutar después de 17 (solo necesita 01 y 06).
--
-- stops_not_visited(p_days) → { meta, rows }. Solo editores.
--  · rows: cada parada ACTIVA cuya última aparición en un plan del día (day_plans) es de hace más de p_days días, o que no aparece nunca en el historial.
--    Cada fila trae: id, name, type, routes (rutas a las que pertenece hoy), last_plan (fecha del último plan donde estuvo, o null),
--    days (días desde esa fecha hasta hoy, o null si nunca) y plan_days (en cuántos días distintos del historial apareció).
--    Orden: primero las que nunca aparecen, luego la más antigua primero.
--  · meta: first_plan / last_plan / plan_days (cuánto historial hay), today (fecha de hoy en Miami) y unrecognized
--    (líneas de planes de los últimos p_days días que la app no pudo identificar con ninguna parada: si una tienda se escribió con un nombre
--    raro, aparece aquí y no cuenta como visita de la tienda).
--  · Mide qué tiendas ENTRARON EN EL PLAN, no qué tiendas se entregaron. La fecha es la del plan del día.
--  · Solo lee. Se puede ejecutar más de una vez.

create or replace function public.stops_not_visited(p_days integer default 60)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  if not public.is_editor() then raise exception 'sin_acceso'; end if;
  if p_days is null or p_days < 1 or p_days > 3650 then raise exception 'dias_invalidos'; end if;

  return jsonb_build_object(
    'meta', jsonb_build_object(
      'today', today,
      'days', p_days,
      'first_plan', (select min(plan_date) from public.day_plans),
      'last_plan', (select max(plan_date) from public.day_plans),
      'plan_days', (select count(distinct plan_date) from public.day_plans),
      'unrecognized', (select count(*) from public.day_plans dp cross join lateral jsonb_array_elements(dp.lines) l
                        where dp.plan_date > today - p_days and (l ->> 'stop_id') is null)),
    'rows', coalesce((
      with seen as (
        select (l ->> 'stop_id')::uuid as stop_id, max(dp.plan_date) as last_plan, count(distinct dp.plan_date)::int as plan_days
        from public.day_plans dp cross join lateral jsonb_array_elements(dp.lines) l
        where (l ->> 'stop_id') is not null
        group by 1)
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'name', s.name, 'type', s.type,
               'routes', (select coalesce(jsonb_agg(rs.route_id order by length(rs.route_id), rs.route_id), '[]'::jsonb)
                          from public.route_stops rs where rs.stop_id = s.id),
               'last_plan', se.last_plan,
               'days', today - se.last_plan,
               'plan_days', coalesce(se.plan_days, 0))
             order by se.last_plan nulls first, s.name)
      from public.stops s
      left join seen se on se.stop_id = s.id
      where s.active and (se.last_plan is null or se.last_plan <= today - p_days)), '[]'::jsonb));
end $$;

revoke all on function public.stops_not_visited(integer) from public, anon;
grant execute on function public.stops_not_visited(integer) to authenticated;
