# BV Route Control Center 2.0

Panel de rutas sobre Supabase. Sitio estático (HTML + JS sin build): se publica tal cual en Vercel.

## Puesta en marcha
1. Base de datos: correr `01_schema.sql`, `02_seed.sql` y `03_triggers.sql` (carpeta `sql/`) en el SQL Editor de Supabase.
2. Crear el usuario en Authentication → Users y autorizarlo:
   `insert into editors select id from auth.users where email = 'TU_CORREO';`
3. En Vercel: Add New → Project → importar este repo (sin framework, sin build).
4. Al abrir la página: iniciar sesión y pegar la llave de Google Maps (se guarda solo en el navegador).
   La llave debe permitir el dominio de Vercel como referente HTTP.

## Archivos
- `js/config.js`: URL y clave pública (anon) de Supabase, colores de rutas.
- `js/data.js`: carga paginada y escritura (stops, routes, route_stops).
- `js/map.js`: mapa y marcadores. `js/panel.js`: edición de una parada. `js/app.js`: lista, filtros, alta.


## SQL a ejecutar (en orden)
`01_schema.sql` → `02_seed.sql` → `03_triggers.sql` → `04_move_functions.sql` (mover/agregar/quitar con renumeración y un solo registro de historial) → `05_reorder.sql` (reordenar arrastrando) → `06_day_plans.sql` (plan del día y sus versiones) → `07_route_order.sql` (guardar el orden completo de una ruta, con respaldo en el historial) → `08_homonimas.sql` (limpieza única de tiendas con el mismo nombre: renombres con zona, unificaciones y bajas; correr una sola vez) → `12_ruta10_tampa_orlando.sql` (ruta 10 sin orden con las 96 paradas de Tampa/Orlando; se puede repetir sin duplicar).

## Páginas
- `index.html` — Rutas: mapa, edición de paradas, mover/agregar, reordenar, historial.
- `plan.html` — Plan del día: pegar paradas, ORGANIZE, salida ordenada, mapa del orden del día. Si el día ya tiene Output (p. ej. con el orden que dejó el conductor), ORGANIZE lo conserva: solo ubica las paradas nuevas junto a la más cercana y quita las que borraste del Input; para rehacer todo desde el orden de la ruta, Limpiar y ORGANIZE. Cada 10 s (y al volver a la pestaña) relee el día de la base y, si cambió desde otra pestaña (p. ej. un arrastre en el Mapa del día), lo trae solo; no refresca con cambios sin guardar, durante un arrastre, con un diálogo abierto ni pisando el Input mientras escribes. Comparte la sesión con `index.html`.
- `mapa.html` — Mapa de TODAS las rutas del día superpuestas (solo las paradas del plan), en vivo; se abre desde el Plan del día. El panel derecho muestra el orden del día de las rutas prendidas: tocar una parada resalta su pin (y viceversa) y se arrastra desde el asa ⠿ (como en el Plan) para cambiar su lugar dentro de la ruta; el cambio se guarda en el plan del día (solo el orden, releyendo la fila actual) y queda en el historial de versiones. Capa temporal «Cierres G20» (`js/g20.js`, interruptor en la barra): cierres de la cumbre de Doral (10 al 16 dic 2026) tomados solo de la página de Miami-Dade (calles de Doral, Palmetto, Turnpike, Downtown, Coconut Grove, zona de manifestaciones y moratoria de obras), dibujados de forma aproximada (intersecciones buscadas con el Geocoder de Google y guardadas en el navegador), con los del día en rojo y los de otros días en gris; resalta las paradas del plan a menos de 350 m de un cierre y las lista por ruta en el panel. También aparece en `index.html` (Rutas): cuadro sobre el mapa con el interruptor «Cierres G20» y un selector de día; usa las paradas de los camiones visibles y resalta las afectadas. Los datos están fijos en el archivo (no en la base): borrar `js/g20.js`, `css/g20.css` y sus referencias en `index.html`, `mapa.html`, `app.js`, `mapa.js` y `map.js` (`flag`) después del 16 de diciembre.
- `borrador.html` — Borrador para Kevin (sin usuario, solo con el enlace). Desde el Mapa del día, «Compartir con Kevin» guarda una copia de ese día en `shared_days` (SQL 13) y da el enlace; la copia vence a los 3 días. Kevin mueve paradas y ve el mapa; nada se escribe en la base de datos (sus cambios viven en su navegador) y «Mi orden» le da el orden propuesto para enviarlo.
- `reordenar.html` — Reordenar una ruta sobre el mapa: clic en pines, ▢ Área, orden por eje, proponer, arrastrar en la lista, guardar y restaurar órdenes anteriores.

## Otras funciones
- Búsqueda por dirección (Google Geocoder) al crear o ubicar una parada; sugiere en qué posición cae (después de la parada más cercana).
- `Exportar` (CSV y JSON) en la app de Rutas; filtro y etiqueta `SIN PIN`.
- Historial de todos los cambios, incluido `Orden guardado`.
