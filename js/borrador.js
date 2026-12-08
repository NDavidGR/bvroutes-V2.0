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
      lines.push(r.label + ' — proposed order');
      arr.forEach((k, i) => {
        const it = r.items[k];
        const mv = touched.has(r.id + ':' + k) && k !== i ? ` ← moved (was #${k + 1})` : '';
        lines.push(`${i + 1}. ${it.name}${it.tail ? ' / ' + it.tail : ''}${mv}`);
      });
      lines.push('');
    });
    if (!lines.length) return 'No stops moved.';
    return ['Proposal based on the copy of ' + snap.plan_date, ''].concat(lines).join('\n').trim();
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
    if (!act.length) { box.innerHTML = '<p class="bo-empty">Turn on one or more routes above to see their stops.</p>'; return; }
    box.innerHTML = act.map(r => {
      const n = r.items.length, moved = cur[r.id].filter((k, i) => k !== i).length;
      const rows = cur[r.id].map((k, i) => {
        const it = r.items[k], isSel = sel && sel.r === r.id && sel.k === k, was = touched.has(r.id + ':' + k) && k !== i;
        return `<div class="bo-row${isSel ? ' sel' : ''}" data-r="${esc(r.id)}" data-k="${k}" style="--c:${esc(r.color)}">
          <b class="grip" title="Drag to change the order">⠿</b><span class="bo-n">${i + 1}</span>
          <span class="bo-name">${esc(it.name)}${it.tail ? ' <small>/ ' + esc(it.tail) + '</small>' : ''}</span>
          ${was ? `<span class="bo-tag">was #${k + 1}</span>` : ''}${it.lat == null ? '<span class="bo-noloc">no location</span>' : ''}
        </div>`;
      }).join('');
      return `<div class="bo-rh" style="--c:${esc(r.color)}"><span>${esc(r.label)}</span><small>${n} stops${moved ? ' · ' + moved + ' moved' : ''}</small></div>${rows}`;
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
      return `<button class="mp-r${on.has(r.id) ? ' on' : ''}" data-r="${esc(r.id)}" style="--c:${esc(r.color)};--t:${C.textOn(r.color)}">${esc(r.label)}<small>${r.items.length}${moved ? ' · ✎' : ''}</small></button>`;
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
    info.setContent(`<div class="iw"><small>${esc(routeOf(sel.r).label)} · stop #${posOf(sel.r, sel.k)}</small><b>${esc(it.name)}${it.tail ? ' / ' + esc(it.tail) : ''}</b></div>`);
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
      s.onerror = () => no(new Error('Google Maps did not load'));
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
    toast('Copied');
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
      if (!touched.size && snap.routes.every(r => cur[r.id].every((k, i) => k === i))) { toast('Nothing to undo'); return; }
      if (!confirm('Undo all your changes and go back to the original order?')) return;
      snap.routes.forEach(r => { cur[r.id] = r.items.map((_, i) => i); }); touched.clear(); sel = null; save(); renderAll(false);
    };
    $('bo-out').onclick = showOut;
    $('out-copy').onclick = copyOut;
    $('out-close').onclick = () => $('dlg-out').close();
    $('out-share').onclick = async () => { try { await navigator.share({ title: 'My proposed order', text: $('out-text').value }); } catch (e) { /* canceló */ } };
    $('bo-list').addEventListener('click', e => {
      if (e.target.closest('.grip') || Date.now() - dragEnd < 300) return;       // soltar un arrastre no cuenta como toque
      const row = e.target.closest('.bo-row'); if (!row) return;
      const r = row.dataset.r, k = Number(row.dataset.k);
      if (sel && sel.r === r && sel.k === k) { sel = null; renderList(); draw(); return; }
      select(r, k, false);
    });
    enableDrag();
    $('bo-banner-x').onclick = () => { $('bo-banner').hidden = true; try { localStorage.setItem('bvbor_banner', '1'); } catch (e) { /* ok */ } };
    try { if (localStorage.getItem('bvbor_banner')) $('bo-banner').hidden = true; } catch (e) { /* ok */ }
  }

  // Arrastrar para reordenar (dedo o ratón), como en el Plan: solo desde el asa ⠿, solo dentro de la misma ruta,
  // línea ámbar donde va a caer y desplazamiento automático de la lista cerca de los bordes.
  let dragEnd = 0;
  function enableDrag() {
    const box = $('bo-list'); let drag = null, raf = 0;
    const rowsOf = r => [...box.querySelectorAll('.bo-row')].filter(x => x.dataset.r === r);
    const clear = () => box.querySelectorAll('.dragging,.drop-before,.drop-after').forEach(l => l.classList.remove('dragging', 'drop-before', 'drop-after'));
    const mark = () => {
      clear(); drag.row.classList.add('dragging'); let t = null, after = false;
      for (const l of rowsOf(drag.r)) { if (l === drag.row) continue; const rc = l.getBoundingClientRect(); t = l; if (drag.y < rc.top + rc.height / 2) { after = false; break; } after = true; }
      drag.t = t; drag.after = after; if (t) t.classList.add(after ? 'drop-after' : 'drop-before');
    };
    const loop = () => {
      if (!drag) return; const rc = box.getBoundingClientRect(), edge = Math.min(70, rc.height / 3);
      if (drag.y < rc.top + edge) box.scrollTop -= Math.ceil((rc.top + edge - drag.y) / 3);
      else if (drag.y > rc.bottom - edge) box.scrollTop += Math.ceil((drag.y - (rc.bottom - edge)) / 3);
      mark(); raf = requestAnimationFrame(loop);
    };
    const stop = () => { cancelAnimationFrame(raf); clear(); dragEnd = Date.now(); };
    box.addEventListener('pointerdown', e => {
      const g = e.target.closest('.grip'); if (!g || e.button > 0) return; e.preventDefault();
      try { g.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
      const row = g.closest('.bo-row');
      drag = { row, r: row.dataset.r, k: Number(row.dataset.k), pid: e.pointerId, y: e.clientY, t: null, after: false };
      mark(); raf = requestAnimationFrame(loop);
    });
    box.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.pid) drag.y = e.clientY; });
    box.addEventListener('pointercancel', () => { if (!drag) return; stop(); drag = null; });
    box.addEventListener('pointerup', e => {
      if (!drag || e.pointerId !== drag.pid) return; const d = drag; drag = null; stop();
      if (!d.t) return;
      const arr = cur[d.r], from = arr.indexOf(d.k), tIdx = arr.indexOf(Number(d.t.dataset.k));
      if (from < 0 || tIdx < 0) return;
      let slot = tIdx + (d.after ? 1 : 0); if (slot > from) slot--;
      move(d.r, d.k, slot + 1);
    });
  }

  const fail = t => { const m = $('bo-msg'); m.hidden = false; m.textContent = t; };

  async function start() {
    if (!/^[0-9a-f-]{36}$/i.test(code)) { fail('This link is not valid. Ask David for a new one.'); return; }
    let data = null;
    try { const r = await BV.sb.rpc('get_shared_day', { p_id: code }); if (r.error) throw r.error; data = r.data; }
    catch (e) { fail('Could not open the copy: ' + (e.message || e)); return; }
    if (!data || !Array.isArray(data.routes)) { fail('This link has expired or does not exist. Ask David for a new one.'); return; }
    snap = data; restore();
    snap.routes.forEach(r => on.add(r.id));
    const [y, m, d] = String(snap.plan_date).split('-').map(Number);
    $('bo-meta').textContent = 'Copy of ' + new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' }) +
      ' · expires ' + new Date(snap.expires_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    $('bo').hidden = false; wire(); renderBar(); renderList();
    const mm = $('bo-mapmsg');
    if (!snap.mapsKey) { mm.hidden = false; mm.textContent = 'This copy does not include the map key. Ask David for a new one.'; return; }
    try {
      await loadMaps(snap.mapsKey);
      map = new google.maps.Map($('bo-map'), { center: C.MAP_CENTER, zoom: C.MAP_ZOOM, mapId: C.MAP_ID, streetViewControl: false, fullscreenControl: false, mapTypeControl: false, clickableIcons: false, gestureHandling: 'greedy' });
      info = new google.maps.InfoWindow();
      if (snap.depot) { const el = document.createElement('div'); el.className = 'apin'; el.style.setProperty('--c', '#FFC107'); el.style.setProperty('--t', '#14110d'); el.textContent = 'BV'; depotMk = new google.maps.marker.AdvancedMarkerElement({ map, position: { lat: snap.depot.lat, lng: snap.depot.lng }, content: el, zIndex: 5 }); }
      map.addListener('click', () => { sel = null; renderList(); draw(); });
      renderAll(true);
    } catch (e) { mm.hidden = false; mm.textContent = 'The map did not load: ' + (e.message || e); }
  }
  window.__BVBOR_TEST = { moveInArr, outputText, isPerm };
  document.addEventListener('DOMContentLoaded', start);
})();
