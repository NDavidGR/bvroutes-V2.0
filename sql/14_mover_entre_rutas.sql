-- Mover una parada del día de una ruta a otra (o cambiar su lugar dentro de la ruta) en UNA sola operación. Ejecutar después de 06.
--
-- Qué hace move_plan_stop(fecha, ruta_origen, ruta_destino, clave, posición):
--  · Quita la línea del plan del día de la ruta origen y la pone en la de destino, en la posición pedida (1 = primera; null = al final).
--    Las dos filas se cambian en la misma transacción: no puede quedar la parada en las dos rutas ni en ninguna.
--  · Ajusta también el Input (input_text) de las dos rutas: quita el texto de la parada del origen y lo agrega al destino.
--    Sin esto, el siguiente ORGANIZE del Plan del día la devolvería a su ruta (porque seguiría en el Input de origen)
--    o la borraría del destino (porque no estaría en su Input).
--  · Si la ruta destino no tiene plan ese día, lo crea.
--  · Deja un evento en day_plan_moves: quién, cuándo, de qué ruta a cuál, en qué posición, y las dos rutas antes y después.
--    Los cambios de las dos filas también quedan como versiones en day_plan_versions (el evento guarda sus ids).
--  · La clave de la parada es la misma que usa la app: 's:<stop_id>' o, si no está reconocida, 'r:<texto>'.
--  · Con ruta origen = ruta destino solo cambia el orden dentro de la ruta (el Input no se toca).
--  · Si la parada ya estaba en esa posición no hace nada y no deja evento.

create table if not exists public.day_plan_moves (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by uuid default auth.uid(),
  plan_date date not null,
  stop_id uuid,                                  -- null si la línea no estaba reconocida
  line jsonb not null,                           -- la línea movida: {raw, stop_id, name, status}
  from_route text not null,
  to_route text not null,
  from_pos integer not null,                     -- posición que tenía en la ruta origen
  to_pos integer not null,                       -- posición final en la ruta destino
  before jsonb not null,                         -- {"<ruta>": [líneas]} de las rutas afectadas, antes
  after jsonb not null,                          -- lo mismo, después
  from_version_id bigint,                        -- última versión de day_plan_versions de la ruta origen tras el movimiento
  to_version_id bigint                           -- ídem de la ruta destino
);
create index if not exists day_plan_moves_date_idx on public.day_plan_moves (plan_date, at);

alter table public.day_plan_moves enable row level security;
drop policy if exists moves_read on public.day_plan_moves;
create policy moves_read on public.day_plan_moves for select to authenticated using (public.is_editor());
drop policy if exists moves_insert on public.day_plan_moves;
create policy moves_insert on public.day_plan_moves for insert to authenticated with check (public.is_editor());
-- sin políticas de update/delete: el registro solo crece

-- Auxiliares (puras): poner un elemento en la posición pos (1..n+1) de un arreglo json, y quitar/agregar una línea de un texto.
create or replace function public._jsonb_put(arr jsonb, el jsonb, pos integer)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(s.e order by s.k), '[]'::jsonb) from (
    select t.e, t.n::numeric as k from jsonb_array_elements(arr) with ordinality as t(e, n) where t.n < pos
    union all select el, pos - 0.5
    union all select t.e, t.n::numeric from jsonb_array_elements(arr) with ordinality as t(e, n) where t.n >= pos
  ) s
$$;

-- Quita del texto la primera línea que sea igual a raw (sin importar mayúsculas ni espacios en los bordes). Si no está, lo deja igual.
create or replace function public._input_without(txt text, raw text)
returns text language sql immutable set search_path = public as $$
  with u as (select l, n from unnest(string_to_array(coalesce(txt, ''), E'\n')) with ordinality as x(l, n)),
       hit as (select min(n) as n from u where lower(btrim(l, E' \t\r')) = lower(btrim(coalesce(raw, ''), E' \t\r')))
  select case when (select n from hit) is null then coalesce(txt, '')
              else coalesce((select string_agg(l, E'\n' order by n) from u where n <> (select n from hit)), '') end
$$;

create or replace function public._input_with(txt text, raw text)
returns text language sql immutable set search_path = public as $$
  select case when btrim(coalesce(txt, ''), E' \t\r\n') = '' then coalesce(raw, '')
              else rtrim(txt, E'\r\n') || E'\n' || coalesce(raw, '') end
$$;

create or replace function public.move_plan_stop(p_date date, p_from text, p_to text, p_key text, p_pos integer default null)
returns jsonb language plpgsql set search_path = public as $$
declare
  a public.day_plans; b public.day_plans;
  i integer; ln jsonb; al jsonb; bl jsonb; n integer; pos integer;
  same boolean := (p_from is not distinct from p_to);
  vf bigint; vt bigint; ev bigint; before_j jsonb; after_j jsonb; routes_j jsonb;
begin
  if p_date is null or p_from is null or p_to is null or p_key is null then raise exception 'Faltan datos del movimiento'; end if;

  -- bloquea las filas en un orden fijo (dos personas moviendo entre las mismas rutas no se bloquean entre sí)
  perform 1 from public.day_plans where plan_date = p_date and route_id in (p_from, p_to) order by route_id for update;

  select * into a from public.day_plans where plan_date = p_date and route_id = p_from;
  if not found then raise exception 'La ruta % no tiene plan ese día', p_from; end if;

  select x.n::integer, x.e into i, ln
  from jsonb_array_elements(a.lines) with ordinality as x(e, n)
  where case when nullif(x.e->>'stop_id', '') is not null then 's:' || (x.e->>'stop_id') else 'r:' || coalesce(x.e->>'raw', '') end = p_key
  order by x.n limit 1;
  if i is null then raise exception 'Esa parada ya no está en el plan de la ruta %', p_from; end if;

  al := a.lines - (i - 1);                                   -- origen sin la línea

  if same then
    n := jsonb_array_length(al);
    pos := greatest(1, least(coalesce(p_pos, n + 1), n + 1));
    if pos = i then return jsonb_build_object('noop', true, 'routes', jsonb_build_object(p_from, a.lines)); end if;
    bl := public._jsonb_put(al, ln, pos);
    update public.day_plans set lines = bl where id = a.id;
    before_j := jsonb_build_object(p_from, a.lines);
    after_j := jsonb_build_object(p_from, bl);
    routes_j := after_j;
    select max(id) into vf from public.day_plan_versions where plan_id = a.id; vt := vf;
  else
    select * into b from public.day_plans where plan_date = p_date and route_id = p_to;
    if not found then
      if not exists (select 1 from public.routes where id = p_to) then raise exception 'La ruta % no existe', p_to; end if;
      insert into public.day_plans(plan_date, route_id, input_text, lines) values (p_date, p_to, '', '[]'::jsonb) returning * into b;
    end if;
    n := jsonb_array_length(b.lines);
    pos := greatest(1, least(coalesce(p_pos, n + 1), n + 1));
    bl := public._jsonb_put(b.lines, ln, pos);
    update public.day_plans set lines = al, input_text = public._input_without(a.input_text, ln->>'raw') where id = a.id;
    update public.day_plans set lines = bl, input_text = public._input_with(b.input_text, ln->>'raw') where id = b.id;
    before_j := jsonb_build_object(p_from, a.lines, p_to, b.lines);
    after_j := jsonb_build_object(p_from, al, p_to, bl);
    routes_j := after_j;
    select max(id) into vf from public.day_plan_versions where plan_id = a.id;
    select max(id) into vt from public.day_plan_versions where plan_id = b.id;
  end if;

  insert into public.day_plan_moves(plan_date, stop_id, line, from_route, to_route, from_pos, to_pos, before, after, from_version_id, to_version_id)
  values (p_date, nullif(ln->>'stop_id', '')::uuid, ln, p_from, p_to, i, pos, before_j, after_j, vf, vt)
  returning id into ev;

  return jsonb_build_object('event_id', ev, 'routes', routes_j);
end $$;

revoke all on function public.move_plan_stop(date, text, text, text, integer) from public, anon;
grant execute on function public.move_plan_stop(date, text, text, text, integer) to authenticated;
revoke all on function public._jsonb_put(jsonb, jsonb, integer) from public, anon;
grant execute on function public._jsonb_put(jsonb, jsonb, integer) to authenticated;
revoke all on function public._input_without(text, text) from public, anon;
grant execute on function public._input_without(text, text) to authenticated;
revoke all on function public._input_with(text, text) from public, anon;
grant execute on function public._input_with(text, text) to authenticated;
