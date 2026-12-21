-- Nombre visible de cada editor, para mostrar quién hizo cada cambio. Ejecutar después de 14.
-- La base ya guarda el usuario (by) en cada versión del plan, en cada movimiento (day_plan_moves) y en el historial (changes);
-- falta poder ponerle nombre. Los editores pueden leer esta lista (id y nombre); nadie puede cambiarla desde la app.

alter table public.editors add column if not exists name text;

drop policy if exists editors_read on public.editors;
create policy editors_read on public.editors for select to authenticated using (public.is_editor());

-- ── Crear el usuario de Kevin ─────────────────────────────────────────────────────────────────────────────────────
-- 1) Supabase → Authentication → Users → Add user → Create new user: correo y contraseña de Kevin, con «Auto Confirm User» marcado.
-- 2) Ejecutar esto (cambia los dos correos) para autorizarlo como editor y ponerles nombre a los dos:
--
--   insert into public.editors(user_id, name)
--     select id, 'Kevin' from auth.users where email = 'CORREO_DE_KEVIN'
--     on conflict (user_id) do update set name = excluded.name;
--   update public.editors set name = 'David' where user_id = (select id from auth.users where email = 'TU_CORREO');
--
-- 3) Comprobar (debe salir una fila por persona, con su nombre):
--   select e.name, u.email from public.editors e join auth.users u on u.id = e.user_id;
