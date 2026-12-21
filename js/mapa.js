/* Mapa del día: TODAS las rutas organizadas, superpuestas. Solo las paradas de ese día (lo que está en el plan).
   Se actualiza solo mientras organizas en otra pestaña. */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } } };
  const toast = (msg, kind) => { const t = $('toast'); t.textContent = msg; t.dataset.kind = kind || ''; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 4000); };
  const qs = new URLSearchParams(location.search);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  let date = /^\d{4}-\d{2}-\d{2}$/.test(qs.get('date') || '') ? qs.get('date') : today();
  let data = {};            // route -> { total, plotted:[{stop,order,key}], missing:[{name,order}], items:[{key,order,name,tail,loc}] }
  let rowsNow = [];         // filas de day_plans de la fecha (copia local; los cambios de orden se aplican aquí al instante)
  let sel = null;           // { r, key }: parada seleccionada en el panel
  let dragging = false, dragEnd = 0;   // arrastre en curso (el sondeo no redibuja el panel)
  let pending = 0;          // guardados de orden en curso (mientras haya, el sondeo no pisa la pantalla)
  const saveQ = new Map();  // ruta -> cadena de guardados (uno tras otro)
  const on = new Set();
  const layers = new Map(); // route -> { markers, line, sig }
  let map = null, info = null, sig = '', fullTick = 0, mapOk = false;

  const col = r => C.ROUTE_COLORS[r] || '#888';
  const label = r => r === '9' ? '2WPB' : 'R' + r;

  const tailOf = raw => { const i = String(raw || '').indexOf('/'); return i < 0 ? '' : raw.slice(i + 1).trim().toUpperCase(); };
  const keyOf = l => l.stop_id ? 's:' + l.stop_id : 'r:' + l.raw;
  function build(rows) {
    const out = {};
    BV.state.routes.forEach(r => { out[r.id] = { total: 0, plotted: [], missing: [], items: [] }; });
    rows.forEach(row => {
      const d = out[row.route_id]; if (!d) return;
      (row.lines || []).forEach((l, i) => {
        d.total++;
        const s = l.stop_id ? BV.state.stops.get(l.stop_id) : null, key = keyOf(l), tail = tailOf(l.raw), name = s ? s.name : l.raw;
        if (s && s.lat != null) d.plotted.push({ stop: s, order: i + 1, tail, key });
        else d.missing.push({ name, order: i + 1 });
        d.items.push({ key, order: i + 1, name, tail, loc: !!(s && s.lat != null) });
      });
    });
    return out;
  }

  function toolbar() {
    $('mp-routes').innerHTML = BV.state.routes.map(r => {
      const d = data[r.id] || { total: 0, plotted: [] }, empty = !d.total, isOn = on.has(r.id);
      return `<button class="mp-r${isOn ? ' on' : ''}" data-r="${r.id}" ${empty ? 'disabled' : ''} style="--c:${col(r.id)};--t:${C.textOn(col(r.id))}">${label(r.id)}<small>${empty ? '—' : d.plotted.length + '/' + d.total}</small></button>`;
    }).join('');
  }

  // Panel derecho: paradas de las rutas prendidas en el orden del día. Tocar una la selecciona (se resalta su pin); se cambia el orden arrastrándola desde el asa ⠿.
  function missing() {
    const act = BV.state.routes.map(r => r.id).filter(r => on.has(r));
    if (!act.length) { $('mp-miss-sub').textContent = '—'; $('mp-miss').innerHTML = '<p class="muted small">Prende una o más rutas para ver y cambiar su orden.</p>'; return; }
    let nMiss = 0, h = '';
    act.forEach(r => {
      const d = data[r]; if (!d || !d.items.length) return; nMiss += d.missing.length;
      h += `<div class="mp-mg" style="--c:${col(r)}"><span>${label(r)} · ${d.items.length} paradas${d.missing.length ? ' · ' + d.missing.length + ' sin ubicar' : ''}</span><button type="button" class="lnk mp-cp" data-r="${esc(r)}" title="Copia el orden de ${label(r)} para pegarlo en su hoja del Excel">Copiar</button></div>` + d.items.map(it => {
        const isSel = sel && sel.r === r && sel.key === it.key;
        return `<div class="mp-it${isSel ? ' sel' : ''}${it.loc ? '' : ' noloc'}" data-r="${esc(r)}" data-key="${esc(it.key)}" style="--c:${col(r)}">
          <b class="grip" title="Arrastra para cambiar el orden">⠿</b><span class="mp-n">${it.order}</span><span class="mp-nm">${esc(it.name)}${it.tail ? ' <small>/ ' + esc(it.tail) + '</small>' : ''}</span>${it.loc ? '' : '<span class="mp-nl">sin ubicar</span>'}
        </div>`;
      }).join('');
    });
    $('mp-miss-sub').textContent = nMiss ? `${nMiss} parada${nMiss !== 1 ? 's' : ''} sin ubicar (marcadas en la lista)` : 'Todas ubicadas';
    $('mp-miss').innerHTML = h || '<p class="muted small">Las rutas prendidas no tienen paradas este día.</p>';
  }

  // ---- selección (lista <-> mapa) y mover
  const moveArr = (arr, from, to) => { const a = arr.slice(); const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; };
  function pinOf(r, key) { const L = layers.get(r); return L && L.pins.get(key); }
  function showInfo(r, key, pan) {
    if (!map || !info) return;
    const pn = pinOf(r, key), it = (data[r] ? data[r].items : []).find(x => x.key === key);
    if (!pn || !it) { info.close(); return; }
    info.setContent(`<div class="iw"><small>Ruta ${esc(r)} · parada #${it.order}</small><b>${esc(it.name)}${it.tail ? ' / ' + esc(it.tail) : ''}</b></div>`);
    info.open({ map, anchor: pn.m });
    if (pan) map.panTo(pn.m.position);
  }
  function markSel() { layers.forEach((L, r) => L.pins.forEach((pn, key) => pn.el.classList.toggle('selpin', !!(sel && sel.r === r && sel.key === key)))); }
  function scrollToSel() {
    if (!sel) return;
    const el = [...$('mp-miss').querySelectorAll('.mp-it')].find(x => x.dataset.r === sel.r && x.dataset.key === sel.key);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }
  function select(r, key, fromMap) {
    sel = { r, key }; missing(); markSel(); scrollToSel(); showInfo(r, key, !fromMap);
  }
  function deselect() { sel = null; missing(); markSel(); if (info) info.close(); }

  function moveLine(r, key, newPos) {
    const row = rowsNow.find(x => x.route_id === r); if (!row) return;
    const from = (row.lines || []).findIndex(l => keyOf(l) === key); if (from < 0) return;
    const to = Math.max(0, Math.min(row.lines.length - 1, Math.round(newPos) - 1));
    if (!Number.isFinite(to) || to === from) return;
    row.lines = moveArr(row.lines, from, to);                     // al instante en pantalla
    data = build(rowsNow); sig = JSON.stringify(rowsNow.map(x => [x.route_id, x.lines]));
    sel = { r, key }; refreshAll(false); scrollToSel(); showInfo(r, key, false);
    pending++;
    saveQ.set(r, (saveQ.get(r) || Promise.resolve()).then(() => persistMove(r, key, to)).catch(e => { toast('No se guardó el cambio: ' + (e.message || e), 'err'); needSync = true; }).then(() => { pending--; if (!pending && needSync) { needSync = false; fetchPlans(false); } }));
  }
  // Arrastrar para reordenar (como en el Plan): solo desde el asa ⠿, solo dentro de la misma ruta.
  function enableDrag() {
    const box = $('mp-miss'), sc = $('mp-side'); let drag = null, raf = 0;
    const rowsOf = r => [...box.querySelectorAll('.mp-it')].filter(x => x.dataset.r === r);
    const clear = () => box.querySelectorAll('.dragging,.drop-before,.drop-after').forEach(l => l.classList.remove('dragging', 'drop-before', 'drop-after'));
    const mark = () => {
      clear(); drag.row.classList.add('dragging'); let t = null, after = false;
      for (const l of rowsOf(drag.r)) { if (l === drag.row) continue; const rc = l.getBoundingClientRect(); t = l; if (drag.y < rc.top + rc.height / 2) { after = false; break; } after = true; }
      drag.t = t; drag.after = after; if (t) t.classList.add(after ? 'drop-after' : 'drop-before');
    };
    const loop = () => {
      if (!drag) return; const rc = sc.getBoundingClientRect();
      if (drag.y < rc.top + 40) sc.scrollTop -= Math.ceil((rc.top + 40 - drag.y) / 4); else if (drag.y > rc.bottom - 40) sc.scrollTop += Math.ceil((drag.y - (rc.bottom - 40)) / 4);
      mark(); raf = requestAnimationFrame(loop);
    };
    const stop = () => { cancelAnimationFrame(raf); clear(); dragging = false; dragEnd = Date.now(); };
    box.addEventListener('pointerdown', e => {
      const g = e.target.closest('.grip'); if (!g || e.button > 0) return; e.preventDefault();
      try { g.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
      const row = g.closest('.mp-it'); dragging = true;
      drag = { row, r: row.dataset.r, key: row.dataset.key, pid: e.pointerId, y: e.clientY, t: null, after: false };
      mark(); raf = requestAnimationFrame(loop);
    });
    box.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.pid) drag.y = e.clientY; });
    box.addEventListener('pointercancel', () => { if (!drag) return; stop(); drag = null; });
    box.addEventListener('pointerup', e => {
      if (!drag || e.pointerId !== drag.pid) return; const d = drag; drag = null; stop();
      if (!d.t) return;
      const items = (data[d.r] || { items: [] }).items, from = items.findIndex(x => x.key === d.key), tIdx = items.findIndex(x => x.key === d.t.dataset.key);
      if (from < 0 || tIdx < 0) return;
      let slot = tIdx + (d.after ? 1 : 0); if (slot > from) slot--;
      moveLine(d.r, d.key, slot + 1);
    });
  }
  let needSync = false;
  // Guarda releyendo la fila actual (por si cambió en otra pestaña) y moviendo la parada por su identidad; solo cambia el orden de las líneas.
  async function persistMove(r, key, to) {
    const { data: cur, error } = await BV.sb.from('day_plans').select('*').eq('plan_date', date).eq('route_id', r).maybeSingle();
    if (error) throw error;
    if (!cur) throw new Error('el plan de esa ruta ya no existe');
    const lines = cur.lines || [], from = lines.findIndex(l => keyOf(l) === key);
    if (from < 0) { needSync = true; throw new Error('esa parada ya no está en el plan de la ruta'); }
    const dest = Math.max(0, Math.min(lines.length - 1, to));
    if (from === dest) return;
    await BV.data.savePlan({ plan_date: cur.plan_date, route_id: cur.route_id, input_text: cur.input_text, lines: moveArr(lines, from, dest), route_snapshot: cur.route_snapshot, organized_at: cur.organized_at });
  }

  function clearLayer(r) { const L = layers.get(r); if (!L) return; L.markers.forEach(m => { m.map = null; }); if (L.line) L.line.setMap(null); layers.delete(r); }

  function draw(fit) {
    if (!map) return;
    const b = new google.maps.LatLngBounds(); let any = false;
    BV.state.routes.forEach(({ id: r }) => {
      if (!on.has(r)) { clearLayer(r); return; }
      const d = data[r]; if (!d || !d.plotted.length) { clearLayer(r); return; }
      const rsig = JSON.stringify(d.plotted.map(p => [p.stop.id, p.stop.lat, p.stop.lng, p.order])) + ($('mp-line').checked ? 'L' : '');
      const L = layers.get(r);
      if (L && L.sig === rsig) { d.plotted.forEach(p => { b.extend({ lat: p.stop.lat, lng: p.stop.lng }); any = true; }); return; }
      clearLayer(r);
      const pins = new Map();
      const markers = d.plotted.map(p => {
        const el = document.createElement('div'); el.className = 'apin'; el.textContent = p.order; el.title = `${label(r)} #${p.order} · ${p.stop.name}${p.tail ? ' / ' + p.tail : ''}`;
        el.style.setProperty('--c', col(r)); el.style.setProperty('--t', C.textOn(col(r)));
        const m = new google.maps.marker.AdvancedMarkerElement({ map, position: { lat: p.stop.lat, lng: p.stop.lng }, content: el, zIndex: 10 });
        el.addEventListener('click', e => { e.stopPropagation(); select(r, p.key, true); });
        pins.set(p.key, { el, m });
        b.extend({ lat: p.stop.lat, lng: p.stop.lng }); any = true;
        return m;
      });
      let line = null;
      if ($('mp-line').checked) {
        const dp = BV.state.depot, path = (dp ? [{ lat: dp.lat, lng: dp.lng }] : []).concat(d.plotted.map(p => ({ lat: p.stop.lat, lng: p.stop.lng }))).concat(dp ? [{ lat: dp.lat, lng: dp.lng }] : []);
        line = new google.maps.Polyline({ path, map, strokeColor: col(r), strokeOpacity: 0.6, strokeWeight: 2.5, zIndex: 1 });
      }
      layers.set(r, { markers, line, sig: rsig, pins });
    });
    if (fit && any) map.fitBounds(b, 40);
    markSel();
  }

  function refreshAll(fit) { toolbar(); missing(); draw(fit); g20(); }

  // Capa "Cierres G20": dibuja los cierres, resalta las paradas del plan que quedan cerca y llena el cuadro de arriba del panel.
  let g20Seq = 0;
  async function g20() {
    const box = $('mp-g20'), on_ = $('mp-g20t').checked, seq = ++g20Seq;
    if (!window.BV_G20 || !mapOk) { box.hidden = true; return; }
    let res; try { res = await BV_G20.render(date, on_, data); } catch (e) { res = { html: '', hits: new Map() }; if (on_) toast('No se pudo dibujar la capa G20: ' + (e.message || e), 'err'); }
    if (seq !== g20Seq) return;                                   // llegó otra actualización mientras tanto
    box.hidden = !on_ || !res.html; if (on_) box.innerHTML = res.html;
    layers.forEach((L, r) => L.pins.forEach((pn, key) => pn.el.classList.toggle('g20pin', !!(on_ && res.hits.get(r) && res.hits.get(r).has(key)))));
  }

  async function fetchPlans(quiet) {
    if (pending || dragging) return;
    try {
      const rows = await BV.data.loadPlansForDate(date);
      if (pending || dragging) return;                              // empezó un guardado mientras se leía: manda lo de pantalla
      rowsNow = rows;
      const s = JSON.stringify(rows.map(r => [r.route_id, r.lines]));
      const changed = s !== sig; sig = s;
      data = build(rows);
      if (sel && !(data[sel.r] && data[sel.r].items.some(x => x.key === sel.key))) sel = null;
      $('mp-upd').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
      if (changed || !quiet) refreshAll(false);
    } catch (e) { $('mp-upd').textContent = 'Sin conexión'; if (!quiet) toast('No se cargaron los planes: ' + (e.message || e), 'err'); }
  }

  async function fullReload() { try { await BV.data.load(); await fetchPlans(false); } catch (e) { /* se reintenta */ } }


  // ---- Compartir: copia del día (todas las rutas organizadas) que se abre sin usuario en borrador.html y vence a los 3 días.
  function snapshot() {
    const routes = [];
    BV.state.routes.forEach(r => {
      const d = data[r.id]; if (!d || !d.total) return;
      const items = d.plotted.map(p => ({ o: p.order, name: p.stop.name, lat: p.stop.lat, lng: p.stop.lng, tail: p.tail || '' }))
        .concat(d.missing.map(m => ({ o: m.order, name: m.name, lat: null, lng: null, tail: '' })))
        .sort((a, b) => a.o - b.o).map(({ name, lat, lng, tail }) => ({ name, lat, lng, tail }));
      routes.push({ id: r.id, label: label(r.id), color: col(r.id), items });
    });
    const dp = BV.state.depot;
    return { v: 1, mapsKey: ls.get('bvMapsApiKey', null), depot: dp ? { lat: dp.lat, lng: dp.lng, name: dp.name } : null, routes };
  }
  async function share() {
    const snap = snapshot();
    if (!snap.routes.length) { toast('Ese día no tiene rutas organizadas para compartir', 'err'); return; }
    if (!snap.mapsKey) { toast('Falta la llave de Google Maps en este navegador: ábrela primero en la app de Rutas', 'err'); return; }
    const b = $('mp-share'); b.disabled = true;
    try {
      await BV.sb.from('shared_days').delete().lt('expires_at', new Date().toISOString());   // limpia las vencidas
      const { data: row, error } = await BV.sb.from('shared_days').insert({ plan_date: date, data: snap }).select('id, expires_at').single();
      if (error) throw error;
      const url = new URL('borrador.html?c=' + row.id, location.href).href;
      $('sh-link').value = url;
      $('sh-info').textContent = `Copia del ${date} con ${snap.routes.length} ruta${snap.routes.length !== 1 ? 's' : ''}. Vence el ` + new Date(row.expires_at).toLocaleString('es-US', { dateStyle: 'medium', timeStyle: 'short' }) + '. Lo que Kevin mueva no cambia tus rutas.';
      $('dlg-share').showModal(); $('sh-link').select();
    } catch (e) { toast('No se creó el enlace: ' + (e.message || e), 'err'); }
    finally { b.disabled = false; }
  }

  function wire() {
    $('mp-date').value = date; $('mp-g20t').checked = ls.get('bvMapaG20', 1) !== 0;
    $('mp-date').addEventListener('change', e => { if (!e.target.value) return; date = e.target.value; on.clear(); sel = null; sig = ''; fetchPlans(false); });
    // clic: prende/apaga · doble clic: aísla (se detecta a mano porque los botones se redibujan al hacer clic)
    let lastR = null, lastT = 0;
    $('mp-routes').addEventListener('click', e => {
      const b = e.target.closest('[data-r]'); if (!b || b.disabled) return;
      const r = b.dataset.r, now = Date.now();
      if (r === lastR && now - lastT < 400) { on.clear(); on.add(r); lastR = null; refreshAll(true); return; }
      lastR = r; lastT = now;
      on.has(r) ? on.delete(r) : on.add(r); refreshAll(false);
    });
    $('mp-all').onclick = () => { BV.state.routes.forEach(r => { if (data[r.id] && data[r.id].total) on.add(r.id); }); refreshAll(true); };
    $('mp-none').onclick = () => { on.clear(); refreshAll(false); };
    $('mp-line').addEventListener('change', () => { layers.forEach((_, r) => clearLayer(r)); draw(false); g20(); });
    $('mp-g20t').addEventListener('change', () => { try { localStorage.setItem('bvMapaG20', $('mp-g20t').checked ? '1' : '0'); } catch (e) { /* sin almacenamiento */ } g20(); });
    // Copiar el orden del día: una ruta (botón de su título) o todas las prendidas en columnas (botón de arriba), tal como están ahora en pantalla.
    const linesOf = r => ((rowsNow.find(x => x.route_id === r) || {}).lines || []);
    async function copyRoutes(ids, what) {
      const act = ids.filter(r => linesOf(r).length);
      if (!act.length) { toast('No hay paradas para copiar', 'err'); return; }
      const text = act.length === 1 ? BV.fmt.column(linesOf(act[0])) : BV.fmt.grid(act.map(linesOf));
      const ok = await BV.fmt.copy(text);
      toast(ok ? `Copiado: ${what || act.map(label).join(', ')}` : 'No se pudo copiar', ok ? '' : 'err');
    }
    $('mp-board').addEventListener('click', () => { $('mp-board').href = 'tablero.html?date=' + date; });
    $('mp-copy').onclick = () => copyRoutes(BV.state.routes.map(r => r.id).filter(r => on.has(r)));
    $('mp-miss').addEventListener('click', e => {
      const cp = e.target.closest('.mp-cp'); if (cp) { copyRoutes([cp.dataset.r], label(cp.dataset.r)); return; }
      if (e.target.closest('.grip') || Date.now() - dragEnd < 300) return;       // el soltar de un arrastre no cuenta como clic
      const row = e.target.closest('.mp-it'); if (!row) return;
      const r = row.dataset.r, key = row.dataset.key;
      if (sel && sel.r === r && sel.key === key) deselect(); else select(r, key, false);
    });
    enableDrag();
    $('mp-refresh').onclick = () => fullReload();
    $('mp-share').onclick = share;
    $('sh-close').onclick = () => $('dlg-share').close();
    $('sh-copy').onclick = async () => {
      const t = $('sh-link').value;
      try { await navigator.clipboard.writeText(t); toast('Enlace copiado'); }
      catch (e) { $('sh-link').select(); document.execCommand('copy'); toast('Enlace copiado'); }
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) fullReload(); });
    setInterval(() => { if (document.hidden || pending) return; fullTick++; fullTick % 6 === 0 ? fullReload() : fetchPlans(true); }, 10000);
  }

  async function start() {
    if (!(await BV.auth.session())) { location.href = 'index.html'; return; }
    try { await BV.data.load(); } catch (e) { toast('No cargaron los datos: ' + (e.message || e), 'err'); return; }
    $('mp').hidden = false; wire();
    await fetchPlans(false);
    BV.state.routes.forEach(r => { if (data[r.id] && data[r.id].total) on.add(r.id); });   // arranca con lo organizado prendido
    const key = ls.get('bvMapsApiKey', null), msg = $('mp-msg');
    if (!key) { msg.hidden = false; msg.textContent = 'Falta la llave de Google Maps. Ábrela primero en la app de Rutas (te la pide ahí) y vuelve aquí.'; refreshAll(false); return; }
    try {
      await BV.map.init(key, $('mp-map')); map = BV.map.gmap(); info = new google.maps.InfoWindow(); mapOk = true;
      if (window.BV_G20) BV_G20.attach({ map, geocode: a => BV.map.geocode(a, key), label });
      refreshAll(true);
    } catch (e) { msg.hidden = false; msg.textContent = 'El mapa no cargó: ' + (e.message || e); }
  }
  document.addEventListener('DOMContentLoaded', start);
})();
