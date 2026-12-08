/* Borrador para Kevin: una COPIA de un día (creada desde el Mapa del día) que se abre con un enlace, sin usuario.
   Kevin mueve paradas y ve cómo queda en el mapa. Nada se guarda en la base de datos: los cambios viven solo en su navegador.
   Al final «Mi orden» le da el orden propuesto para enviárselo a David. */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (msg, kind) => { const t = $('toast'); t.textContent = msg; t.dataset.kind = kind || ''; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3500); };

  /* ---------- lógica pura (se prueba aparte) ---------- */
  function moveInArr(arr, from, to) { const a = arr.slice(); const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; }
  // cur[routeId] = índices originales de las paradas en el orden actual. touched = "ruta:índice" de las que Kevin movió él mismo.
  function outputText(snap, cur, touched) {
    const lines = [];
    snap.routes.forEach(r => {
      const arr = cur[r.id];
      if (!arr || !arr.some((k, i) => k !== i)) return;                 // ruta sin cambios: no se incluye
      lines.push(r.label + ' — orden propuesto');
      arr.forEach((k, i) => {
        const it = r.items[k];
        const mv = touched.has(r.id + ':' + k) && k !== i ? ` ← movida (antes #${k + 1})` : '';
        lines.push(`${i + 1}. ${it.name}${it.tail ? ' / ' + it.tail : ''}${mv}`);
      });
      lines.push('');
    });
    if (!lines.length) return 'No moví ninguna parada.';
    return ['Propuesta sobre la copia del ' + snap.plan_date, ''].concat(lines).join('\n').trim();
  }
  const isPerm = (arr, n) => Array.isArray(arr) && arr.length === n && new Set(arr).size === n && arr.every(k => Number.isInteger(k) && k >= 0 && k < n);

  /* ---------- estado ---------- */
  const code = new URLSearchParams(location.search).get('c') || '';
  const STORE = 'bvbor_' + code;
  let snap = null, cur = {}, touched = new Set(), sel = null;          // sel = { r, k }
  const on = new Set();
  let map = null, info = null;
  const layers = new Map();                                            // ruta -> { markers: Map(k -> marker), line }
  let depotMk = null, fitNext = true;

  const routeOf = id => snap.routes.find(r => r.id === id);
  const posOf = (r, k) => cur[r].indexOf(k) + 1;

  function save() { try { localStorage.setItem(STORE, JSON.stringify({ cur, touched: [...touched] })); } catch (e) { /* sin almacenamiento: queda en memoria */ } }
  function restore() {
    snap.routes.forEach(r => { cur[r.id] = r.items.map((_, i) => i); });
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (s && s.cur) {
        snap.routes.forEach(r => { if (isPerm(s.cur[r.id], r.items.length)) cur[r.id] = s.cur[r.id]; });
        (s.touched || []).forEach(t => touched.add(t));
      }
    } catch (e) { /* ignora */ }
  }

  /* ---------- mover ---------- */
  function move(r, k, newPos) {
    const n = cur[r].length, from = cur[r].indexOf(k);
    const to = Math.max(0, Math.min(n - 1, Math.round(newPos) - 1));
    if (!Number.isFinite(to) || from === to) return;
    cur[r] = moveInArr(cur[r], from, to);
    touched.add(r + ':' + k); sel = { r, k };
    save(); renderAll(false); scrollToSel();
  }

  /* ---------- lista ---------- */
  function renderList() {
    const box = $('bo-list'), top = box.scrollTop;
    const act = snap.routes.filter(r => on.has(r.id));
    if (!act.length) { box.innerHTML = '<p class="bo-empty">Prende una o más rutas arriba para ver sus paradas.</p>'; return; }
    box.innerHTML = act.map(r => {
      const n = r.items.length, moved = cur[r.id].filter((k, i) => k !== i).length;
      const rows = cur[r.id].map((k, i) => {
        const it = r.items[k], isSel = sel && sel.r === r.id && sel.k === k, was = touched.has(r.id + ':' + k) && k !== i;
        return `<div class="bo-row${isSel ? ' sel' : ''}" data-r="${esc(r.id)}" data-k="${k}" style="--c:${esc(r.color)}">
          <span class="bo-n">${i + 1}</span>
          <span class="bo-name">${esc(it.name)}${it.tail ? ' <small>/ ' + esc(it.tail) + '</small>' : ''}</span>
          ${was ? `<span class="bo-tag">antes #${k + 1}</span>` : ''}${it.lat == null ? '<span class="bo-noloc">sin ubicar</span>' : ''}
          ${isSel ? `<div class="bo-ctl"><button class="btn-ghost" data-act="up" aria-label="Subir una posición">↑</button><button class="btn-ghost" data-act="down" aria-label="Bajar una posición">↓</button>
            <label>a la posición <input type="number" inputmode="numeric" min="1" max="${n}" value="${i + 1}" aria-label="Posición nueva"></label><button class="btn" data-act="go">Mover</button></div>` : ''}
        </div>`;
      }).join('');
      return `<div class="bo-rh" style="--c:${esc(r.color)}"><span>${esc(r.label)}</span><small>${n} paradas${moved ? ' · ' + moved + ' cambiaron de lugar' : ''}</small></div>${rows}`;
    }).join('');
    box.scrollTop = top;
  }
  function scrollToSel() {
    if (!sel) return;
    const el = $('bo-list').querySelector(`.bo-row[data-r="${CSS.escape(sel.r)}"][data-k="${sel.k}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- barra de rutas ---------- */
  function renderBar() {
    $('bo-routes').innerHTML = snap.routes.map(r => {
      const moved = cur[r.id].filter((k, i) => k !== i).length;
      return `<button class="mp-r${on.has(r.id) ? ' on' : ''}" data-r="${esc(r.id)}" style="--c:${esc(r.color)};--t:${C.textOn(r.color)}">${esc(r.label)}<small>${r.items.length}${moved ? ' · ' + moved + '↕' : ''}</small></button>`;
    }).join('');
  }

  /* ---------- mapa ---------- */
  function clearLayer(r) { const L = layers.get(r); if (!L) return; L.markers.forEach(m => { m.map = null; }); if (L.line) L.line.setMap(null); layers.delete(r); }
  function select(r, k, fromMap) {
    sel = { r, k }; renderList(); scrollToSel(); draw();
    if (!fromMap && map) { const L = layers.get(r), m = L && L.markers.get(k); if (m) map.panTo(m.position); }
  }
  function drawInfo() {
    if (!map || !info) return;
    if (!sel) { info.close(); return; }
    const L = layers.get(sel.r), m = L && L.markers.get(sel.k);
    if (!m) { info.close(); return; }
    const it = routeOf(sel.r).items[sel.k];
    info.setContent(`<div class="iw"><small>${esc(routeOf(sel.r).label)} · parada #${posOf(sel.r, sel.k)}</small><b>${esc(it.name)}${it.tail ? ' / ' + esc(it.tail) : ''}</b></div>`);
    info.open({ map, anchor: m });
  }
  function draw() {
    if (!map) return;
    const b = new google.maps.LatLngBounds(); let any = false;
    snap.routes.forEach(r => {
      clearLayer(r.id);
      if (!on.has(r.id)) return;
      const markers = new Map(), path = [];
      cur[r.id].forEach((k, i) => {
        const it = r.items[k]; if (it.lat == null) return;
        const el = document.createElement('div');
        el.className = 'apin' + (touched.has(r.id + ':' + k) && k !== i ? ' moved' : '') + (sel && sel.r === r.id && sel.k === k ? ' selpin' : '');
        el.textContent = i + 1; el.title = `${r.label} #${i + 1} · ${it.name}`;
        el.style.setProperty('--c', r.color); el.style.setProperty('--t', C.textOn(r.color));
        const pos = { lat: it.lat, lng: it.lng };
        const m = new google.maps.marker.AdvancedMarkerElement({ map, position: pos, content: el, zIndex: 10 });
        el.addEventListener('click', e => { e.stopPropagation(); select(r.id, k, true); });
        markers.set(k, m); path.push(pos); b.extend(pos); any = true;
      });
      let line = null;
      if ($('bo-line').checked && path.length > 1) {
        const dp = snap.depot, full = (dp ? [{ lat: dp.lat, lng: dp.lng }] : []).concat(path).concat(dp ? [{ lat: dp.lat, lng: dp.lng }] : []);
        line = new google.maps.Polyline({ path: full, map, strokeColor: r.color, strokeOpacity: 0.7, strokeWeight: 3, zIndex: 1 });
      }
      layers.set(r.id, { markers, line });
    });
    if (fitNext && any) { map.fitBounds(b, 40); fitNext = false; }
    drawInfo();
  }

  function renderAll(fit) { if (fit) fitNext = true; renderBar(); renderList(); draw(); }

  function loadMaps(key) {
    return new Promise((ok, no) => {
      window.__bvBor = ok;
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&libraries=marker&callback=__bvBor&loading=async';
      s.onerror = () => no(new Error('No cargó Google Maps'));
      document.head.appendChild(s);
    });
  }

  /* ---------- salida ---------- */
  function showOut() {
    $('out-text').value = outputText(snap, cur, touched);
    $('out-share').hidden = !navigator.share;
    $('dlg-out').showModal();
  }
  async function copyOut() {
    const t = $('out-text').value;
    try { await navigator.clipboard.writeText(t); }
    catch (e) { $('out-text').select(); document.execCommand('copy'); }
    toast('Copiado');
  }

  /* ---------- arranque ---------- */
  function wire() {
    $('bo-routes').addEventListener('click', e => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      const r = b.dataset.r; on.has(r) ? on.delete(r) : on.add(r);
      if (sel && !on.has(sel.r)) sel = null;
      renderAll(true);
    });
    $('bo-all').onclick = () => { snap.routes.forEach(r => on.add(r.id)); renderAll(true); };
    $('bo-none').onclick = () => { on.clear(); sel = null; renderAll(false); };
    $('bo-line').addEventListener('change', () => draw());
    $('bo-reset').onclick = () => {
      if (!touched.size && snap.routes.every(r => cur[r.id].every((k, i) => k === i))) { toast('No hay cambios que deshacer'); return; }
      if (!confirm('¿Deshacer todos tus cambios y volver al orden original?')) return;
      snap.routes.forEach(r => { cur[r.id] = r.items.map((_, i) => i); }); touched.clear(); sel = null; save(); renderAll(false);
    };
    $('bo-out').onclick = showOut;
    $('out-copy').onclick = copyOut;
    $('out-close').onclick = () => $('dlg-out').close();
    $('out-share').onclick = async () => { try { await navigator.share({ title: 'Mi orden propuesto', text: $('out-text').value }); } catch (e) { /* canceló */ } };
    $('bo-list').addEventListener('click', e => {
      const row = e.target.closest('.bo-row'); if (!row) return;
      const r = row.dataset.r, k = Number(row.dataset.k), act = e.target.closest('[data-act]');
      if (act) {
        const pos = posOf(r, k);
        if (act.dataset.act === 'up') move(r, k, pos - 1);
        else if (act.dataset.act === 'down') move(r, k, pos + 1);
        else { const v = Number(row.querySelector('input').value); if (Number.isFinite(v) && v >= 1) move(r, k, v); else toast('Escribe un número de posición', 'err'); }
        return;
      }
      if (e.target.closest('input,label')) return;
      if (sel && sel.r === r && sel.k === k) { sel = null; renderList(); draw(); return; }
      select(r, k, false);
    });
    $('bo-list').addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
      const row = e.target.closest('.bo-row'); const v = Number(e.target.value);
      if (row && Number.isFinite(v) && v >= 1) move(row.dataset.r, Number(row.dataset.k), v);
    });
  }

  const fail = t => { const m = $('bo-msg'); m.hidden = false; m.textContent = t; };

  async function start() {
    if (!/^[0-9a-f-]{36}$/i.test(code)) { fail('Este enlace no es válido. Pídele a David uno nuevo.'); return; }
    let data = null;
    try { const r = await BV.sb.rpc('get_shared_day', { p_id: code }); if (r.error) throw r.error; data = r.data; }
    catch (e) { fail('No se pudo abrir la copia: ' + (e.message || e)); return; }
    if (!data || !Array.isArray(data.routes)) { fail('Este enlace venció o no existe. Pídele a David uno nuevo.'); return; }
    snap = data; restore();
    snap.routes.forEach(r => on.add(r.id));
    const [y, m, d] = String(snap.plan_date).split('-').map(Number);
    $('bo-meta').textContent = 'Copia del ' + new Date(y, m - 1, d).toLocaleDateString('es-US', { weekday: 'short', day: 'numeric', month: 'short' }) +
      ' · vence ' + new Date(snap.expires_at).toLocaleString('es-US', { weekday: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    $('bo').hidden = false; wire(); renderBar(); renderList();
    const mm = $('bo-mapmsg');
    if (!snap.mapsKey) { mm.hidden = false; mm.textContent = 'Esta copia no trae la llave del mapa. Pídele a David una nueva.'; return; }
    try {
      await loadMaps(snap.mapsKey);
      map = new google.maps.Map($('bo-map'), { center: C.MAP_CENTER, zoom: C.MAP_ZOOM, mapId: C.MAP_ID, streetViewControl: false, fullscreenControl: false, mapTypeControl: false, clickableIcons: false, gestureHandling: 'greedy' });
      info = new google.maps.InfoWindow();
      if (snap.depot) { const el = document.createElement('div'); el.className = 'apin'; el.style.setProperty('--c', '#FFC107'); el.style.setProperty('--t', '#14110d'); el.textContent = 'BV'; depotMk = new google.maps.marker.AdvancedMarkerElement({ map, position: { lat: snap.depot.lat, lng: snap.depot.lng }, content: el, zIndex: 5 }); }
      map.addListener('click', () => { sel = null; renderList(); draw(); });
      renderAll(true);
    } catch (e) { mm.hidden = false; mm.textContent = 'El mapa no cargó: ' + (e.message || e); }
  }
  window.__BVBOR_TEST = { moveInArr, outputText, isPerm };
  document.addEventListener('DOMContentLoaded', start);
})();
