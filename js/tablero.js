/* Tablero del día: una columna por ruta (como la hoja ROUTE de BV) con el mapa al lado.
   Arrastras una parada desde ⠿ a cualquier columna (o dentro de la misma) y el cambio se guarda en el plan del día
   con la función move_plan_stop (SQL 14): una sola operación que toca las dos rutas y deja el evento. El mapa se redibuja al instante.
   «Remove» saca la parada seleccionada del plan de ese día (tras confirmar) con remove_plan_stop (SQL 16); la tienda sigue en el catálogo. */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } } };
  const toast = (msg, kind) => { const t = $('toast'); t.textContent = msg; t.dataset.kind = kind || ''; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 4500); };
  const qs = new URLSearchParams(location.search);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const { keyOf, tailOf } = BV.fmt;

  let date = /^\d{4}-\d{2}-\d{2}$/.test(qs.get('date') || '') ? qs.get('date') : today();
  let rowsNow = [];                 // filas de day_plans de la fecha (copia local; los movimientos se aplican aquí al instante)
  const extra = new Set();          // columnas abiertas a mano (rutas sin plan ese día)
  const hidden = new Set();         // rutas ocultas en el mapa
  let sel = null;                   // { r, key }
  let dragging = false, dragEnd = 0;
  let pending = 0, needSync = false, chain = Promise.resolve();
  let map = null, info = null, mapOk = false, fullTick = 0, sig = '';
  const layers = new Map();         // ruta -> { markers, line, pins, sig }
  let movesNow = [];               // movimientos del día (day_plan_moves), el más reciente primero
  let editors = new Map();          // id de usuario -> nombre (SQL 15)
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;   // móvil / tablet: arranca bloqueado y se vuelve a bloquear solo
  const AUTOLOCK_MS = 30000;
  let locked = touch, lockTimer = 0;
  const undoStack = [];             // mis movimientos de esta sesión y este día: { from, to, key, fromPos }

  const col = r => C.ROUTE_COLORS[r] || '#888';
  const label = r => r === '9' ? '2WPB' : 'R' + r;
  const linesOf = r => ((rowsNow.find(x => x.route_id === r) || {}).lines || []);

  // ---- modelo
  function model() {
    const out = {};
    rowsNow.forEach(row => {
      out[row.route_id] = (row.lines || []).map((l, i) => {
        const s = l.stop_id ? BV.state.stops.get(l.stop_id) : null;
        return { key: keyOf(l), order: i + 1, name: s ? s.name : l.raw, tail: tailOf(l.raw), loc: !!(s && s.lat != null), stop: s };
      });
    });
    return out;
  }
  const shown = () => BV.state.routes.map(r => r.id).filter(r => rowsNow.some(x => x.route_id === r) || extra.has(r));
  let M = {};

  // Mismo efecto que move_plan_stop en la base, para que la pantalla cambie al instante. pos = posición final (1 = primera), null = al final.
  function applyMove(from, to, key, pos) {
    const a = rowsNow.find(x => x.route_id === from); if (!a) return false;
    const i = (a.lines || []).findIndex(l => keyOf(l) === key); if (i < 0) return false;
    const ln = a.lines[i], al = a.lines.filter((_, k) => k !== i);
    if (from === to) {
      const p = Math.max(1, Math.min(pos == null ? al.length + 1 : pos, al.length + 1));
      if (p === i + 1) return false;
      a.lines = al.slice(0, p - 1).concat([ln], al.slice(p - 1)); return true;
    }
    let b = rowsNow.find(x => x.route_id === to);
    if (!b) { b = { plan_date: date, route_id: to, input_text: '', lines: [] }; rowsNow.push(b); }
    const p = Math.max(1, Math.min(pos == null ? b.lines.length + 1 : pos, b.lines.length + 1));
    a.lines = al; b.lines = b.lines.slice(0, p - 1).concat([ln], b.lines.slice(p - 1)); return true;
  }

  // ---- columnas
  function renderCols() {
    const root = $('tb-cols'), sx = root.scrollLeft, sy = {};
    root.querySelectorAll('.tb-list').forEach(l => { sy[l.dataset.r] = l.scrollTop; });
    M = model(); const ids = shown();
    root.innerHTML = ids.map(r => {
      const items = M[r] || [], nm = items.filter(i => !i.loc).length;
      return `<section class="tb-col" data-r="${esc(r)}" style="--c:${col(r)};--t:${C.textOn(col(r))}">
        <header class="tb-ch"><label class="tb-vis" title="Show on map"><input type="checkbox" data-vis="${esc(r)}"${hidden.has(r) ? '' : ' checked'}></label><b>${label(r)}</b><span class="tb-cnt">${items.length}${nm ? ' · ' + nm + " unloc." : ''}</span><button type="button" class="lnk tb-cp" data-r="${esc(r)}" title="Copy the order of ${label(r)} to paste into its Excel sheet">Copy</button></header>
        <div class="tb-list" data-r="${esc(r)}">${items.map(it => `<div class="tb-it${sel && sel.r === r && sel.key === it.key ? ' sel' : ''}${it.loc ? '' : ' noloc'}" data-r="${esc(r)}" data-key="${esc(it.key)}" style="--c:${col(r)}"><b class="grip" title="Drag to move">⠿</b><span class="tb-n">${it.order}</span><span class="tb-nm">${esc(it.name)}${it.tail ? ' <small>/ ' + esc(it.tail) + '</small>' : ''}</span>${it.loc ? '' : '<span class="tb-nl">unlocated</span>'}</div>`).join('') || '<div class="tb-empty">Drop here</div>'}</div>
      </section>`;
    }).join('');
    root.scrollLeft = sx;
    root.querySelectorAll('.tb-list').forEach(l => { if (sy[l.dataset.r]) l.scrollTop = sy[l.dataset.r]; });
    const more = BV.state.routes.map(r => r.id).filter(r => !ids.includes(r));
    $('tb-add').innerHTML = '<option value="">+ Route…</option>' + more.map(r => `<option value="${esc(r)}">${label(r)}</option>`).join('');
    $('tb-add').hidden = !more.length;
  }

  // ---- mapa
  const pinOf = (r, key) => { const L = layers.get(r); return L && L.pins.get(key); };
  function markSel() {
    layers.forEach((L, r) => L.pins.forEach((pn, key) => pn.el.classList.toggle('selpin', !!(sel && sel.r === r && sel.key === key))));
    document.querySelectorAll('#tb-cols .tb-it').forEach(el => el.classList.toggle('sel', !!(sel && el.dataset.r === sel.r && el.dataset.key === sel.key)));
    syncDel();
  }
  function showInfo(r, key, pan) {
    if (!map || !info) return;
    const pn = pinOf(r, key), it = (M[r] || []).find(x => x.key === key);
    if (!pn || !it) { info.close(); return; }
    info.setContent(`<div class="iw"><small>${label(r)} · stop #${it.order}</small><b>${esc(it.name)}${it.tail ? ' / ' + esc(it.tail) : ''}</b></div>`);
    info.open({ map, anchor: pn.m });
    if (pan) map.panTo(pn.m.position);
  }
  function scrollToSel() {
    if (!sel) return;
    const el = [...document.querySelectorAll('#tb-cols .tb-it')].find(x => x.dataset.r === sel.r && x.dataset.key === sel.key);
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function select(r, key, fromMap) { sel = { r, key }; markSel(); scrollToSel(); showInfo(r, key, !fromMap); }
  function deselect() { sel = null; markSel(); if (info) info.close(); }

  function clearLayer(r) { const L = layers.get(r); if (!L) return; L.markers.forEach(m => { m.map = null; }); if (L.line) L.line.setMap(null); layers.delete(r); }
  function draw(fit) {
    if (!map) return;
    const b = new google.maps.LatLngBounds(); let any = false;
    BV.state.routes.forEach(({ id: r }) => {
      const items = (M[r] || []).filter(i => i.loc);
      if (hidden.has(r) || !items.length || !shown().includes(r)) { clearLayer(r); return; }
      const rsig = JSON.stringify(items.map(i => [i.stop.id, i.stop.lat, i.stop.lng, i.order])) + ($('tb-line').checked ? 'L' : '');
      const L = layers.get(r);
      if (L && L.sig === rsig) { items.forEach(i => { b.extend({ lat: i.stop.lat, lng: i.stop.lng }); any = true; }); return; }
      clearLayer(r);
      const pins = new Map();
      const markers = items.map(i => {
        const el = document.createElement('div'); el.className = 'apin'; el.textContent = i.order; el.title = `${label(r)} #${i.order} · ${i.name}${i.tail ? ' / ' + i.tail : ''}`;
        el.style.setProperty('--c', col(r)); el.style.setProperty('--t', C.textOn(col(r)));
        const m = new google.maps.marker.AdvancedMarkerElement({ map, position: { lat: i.stop.lat, lng: i.stop.lng }, content: el, zIndex: 10 });
        el.addEventListener('click', e => { e.stopPropagation(); select(r, i.key, true); });
        pins.set(i.key, { el, m });
        b.extend({ lat: i.stop.lat, lng: i.stop.lng }); any = true;
        return m;
      });
      let line = null;
      if ($('tb-line').checked) {
        const dp = BV.state.depot, pts = items.map(i => ({ lat: i.stop.lat, lng: i.stop.lng }));
        const path = (dp ? [{ lat: dp.lat, lng: dp.lng }] : []).concat(pts).concat(dp ? [{ lat: dp.lat, lng: dp.lng }] : []);
        line = new google.maps.Polyline({ path, map, strokeColor: col(r), strokeOpacity: 0.6, strokeWeight: 2.5, zIndex: 1 });
      }
      layers.set(r, { markers, line, sig: rsig, pins });
    });
    if (fit && any) map.fitBounds(b, 40);
    markSel();
  }
  function refreshAll(fit) { renderCols(); draw(fit); if (sel) { markSel(); } syncDel(); }

  // ---- mover
  function moveFail(e) {
    const m = String((e && e.message) || e || '');
    if (/\bmove_plan_stop/.test(m) && /(could not find|does not exist|not find the function|schema cache)/i.test(m)) return 'SQL 14 (move between routes) has not been run in Supabase';
    if (/\bremove_plan_stop/.test(m) && /(could not find|does not exist|not find the function|schema cache)/i.test(m)) return 'SQL 16 (remove a stop from the day plan) has not been run in Supabase';
    const tr = m
      .replace(/Esa parada ya no está en el plan de la ruta (\S+)/, 'That stop is no longer in the plan of route $1')
      .replace(/La ruta (\S+) no tiene plan ese día/, 'Route $1 has no plan that day')
      .replace(/La ruta (\S+) no existe/, 'Route $1 does not exist')
      .replace(/Faltan datos del movimiento/, 'Move data is missing');
    return 'The change was not saved: ' + tr;
  }
  function setLock(v, why) {
    locked = v; clearTimeout(lockTimer);
    const b = $('tb-lock'); b.classList.toggle('locked', v); b.classList.toggle('moving', !v); b.setAttribute('aria-pressed', String(!v));
    b.textContent = v ? '🔒 Locked' : '✋ Moving';
    b.title = v ? 'Locked: scrolling can never move a stop. Tap to allow moving.' : 'Moving is on. Tap to lock the board.';
    document.body.classList.toggle('locked-board', v);
    $('tb-hint').textContent = v ? 'locked · tap 🔒 to move stops' : 'drag from ⠿ to any route';
    if (!v && touch) lockTimer = setTimeout(() => { setLock(true); toast('Locked again (no moves for 30 s)'); }, AUTOLOCK_MS);
    if (v && why) toast(why);
  }
  const touchLock = () => { if (!locked && touch) { clearTimeout(lockTimer); lockTimer = setTimeout(() => { setLock(true); toast('Locked again (no moves for 30 s)'); }, AUTOLOCK_MS); } };
  function syncUndo() { const u = $('tb-undo'); u.disabled = !undoStack.length; u.title = undoStack.length ? 'Put the last stop you moved back where it was (' + undoStack.length + ' to undo)' : 'Nothing to undo'; }
  function undoLast() {
    const m = undoStack.pop(); syncUndo(); if (!m) return;
    const here = linesOf(m.to).some(l => keyOf(l) === m.key);
    if (!here) { toast('Can’t undo: that stop is no longer where you left it', 'err'); return; }
    doMove(m.to, m.from, m.key, m.fromPos, true);
    touchLock();
  }
  function doMove(from, to, key, pos, isUndo) {
    const fi = linesOf(from).findIndex(l => keyOf(l) === key);
    if (!applyMove(from, to, key, pos)) return;                  // ya estaba ahí
    if (!isUndo && fi >= 0) { undoStack.push({ from, to, key, fromPos: fi + 1 }); if (undoStack.length > 50) undoStack.shift(); syncUndo(); }
    sig = JSON.stringify(rowsNow.map(x => [x.route_id, x.lines]));
    sel = { r: to, key }; refreshAll(false); scrollToSel(); showInfo(to, key, false);
    pending++;
    chain = chain.then(() => BV.data.movePlanStop(date, from, to, key, pos)).then(res => {
      if (pending > 1) return;                                   // hay más movimientos en cola: el último resultado es el que cuenta
      const rt = (res && res.routes) || {};                      // lo que quedó guardado manda
      Object.keys(rt).forEach(r => { const row = rowsNow.find(x => x.route_id === r); if (row && JSON.stringify(row.lines) !== JSON.stringify(rt[r])) { row.lines = rt[r]; sig = ''; redo = true; } });
    }).catch(e => { toast(moveFail(e), 'err'); needSync = true; }).then(() => {
      pending--;
      if (!pending) { loadMoves(); if (needSync) { needSync = false; fetchPlans(false); } else if (redo) { redo = false; refreshAll(false); } }
    });
  }
  let redo = false;

  // ---- quitar la parada seleccionada del plan del día (pide confirmación)
  function syncDel() { const b = $('tb-del'); b.disabled = !sel; b.title = sel ? 'Remove the selected stop from this day’s plan (asks first)' : 'Select a stop first. It asks before removing it from this day’s plan.'; }
  function askRemove() {
    if (!sel) return;
    const it = (M[sel.r] || []).find(x => x.key === sel.key); if (!it) return;
    $('del-msg').innerHTML = `<b>${esc(it.name)}${it.tail ? ' / ' + esc(it.tail) : ''}</b> — ${label(sel.r)}, stop #${it.order}, ${esc(new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }))}.`;
    $('dlg-del').dataset.r = sel.r; $('dlg-del').dataset.key = sel.key; $('dlg-del').showModal();
  }
  function doRemove(r, key) {
    const row = rowsNow.find(x => x.route_id === r); if (!row) return;
    const i = (row.lines || []).findIndex(l => keyOf(l) === key); if (i < 0) { toast('That stop is no longer in the plan', 'err'); return; }
    const nm = (M[r] || []).find(x => x.key === key); const name = nm ? nm.name : 'Stop';
    row.lines = row.lines.filter((_, k) => k !== i);
    sig = JSON.stringify(rowsNow.map(x => [x.route_id, x.lines]));
    sel = null; if (info) info.close(); refreshAll(false);
    pending++;
    chain = chain.then(() => BV.data.removePlanStop(date, r, key)).then(res => {
      toast(`${name} removed from ${label(r)}`);
      if (pending > 1) return;
      const rt = (res && res.routes) || {};
      Object.keys(rt).forEach(x => { const rw = rowsNow.find(y => y.route_id === x); if (rw && JSON.stringify(rw.lines) !== JSON.stringify(rt[x])) { rw.lines = rt[x]; sig = ''; redo = true; } });
    }).catch(e => { toast(moveFail(e).replace('The change was not saved', 'The stop was not removed'), 'err'); needSync = true; }).then(() => {
      pending--;
      if (!pending) { loadMoves(); if (needSync) { needSync = false; fetchPlans(false); } else if (redo) { redo = false; refreshAll(false); } }
    });
  }

  // Arrastrar desde ⠿ a cualquier columna. Con el puntero (sirve con ratón y con el dedo).
  function enableDrag() {
    const root = $('tb-cols'); let drag = null, raf = 0, ghost = null;
    const colAt = (x, y) => { for (const el of document.elementsFromPoint(x, y)) { const c = el.closest && el.closest('.tb-col'); if (c && root.contains(c)) return c; } return null; };
    const clear = () => root.querySelectorAll('.dragging,.drop-before,.drop-after,.over').forEach(l => l.classList.remove('dragging', 'drop-before', 'drop-after', 'over'));
    const mark = () => {
      clear(); drag.row.classList.add('dragging');
      const c = colAt(drag.x, drag.y); drag.col = c; drag.slot = null;
      if (ghost) { ghost.style.left = (drag.x - drag.ox) + 'px'; ghost.style.top = (drag.y - drag.oy) + 'px'; }
      if (!c) return;
      c.classList.add('over');
      const its = [...c.querySelectorAll('.tb-it')].filter(x => x !== drag.row);
      let t = null, after = false, idx = 0;
      for (let k = 0; k < its.length; k++) { const rc = its[k].getBoundingClientRect(); t = its[k]; if (drag.y < rc.top + rc.height / 2) { after = false; idx = k; break; } after = true; idx = k + 1; }
      if (t) t.classList.add(after ? 'drop-after' : 'drop-before');
      drag.slot = idx;
    };
    const loop = () => {
      if (!drag) return;
      const rr = root.getBoundingClientRect();
      if (drag.x < rr.left + 50) root.scrollLeft -= 14; else if (drag.x > rr.right - 50) root.scrollLeft += 14;
      if (drag.col) {
        const list = drag.col.querySelector('.tb-list'), rc = list.getBoundingClientRect();
        if (drag.y < rc.top + 36) list.scrollTop -= Math.ceil((rc.top + 36 - drag.y) / 3); else if (drag.y > rc.bottom - 36) list.scrollTop += Math.ceil((drag.y - (rc.bottom - 36)) / 3);
      }
      mark(); raf = requestAnimationFrame(loop);
    };
    const stop = () => { cancelAnimationFrame(raf); clear(); if (ghost) { ghost.remove(); ghost = null; } dragging = false; dragEnd = Date.now(); };
    root.addEventListener('pointerdown', e => {
      const g = e.target.closest('.grip'); if (!g || e.button > 0 || locked) return; e.preventDefault();
      try { g.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
      const row = g.closest('.tb-it'), rc = row.getBoundingClientRect(); dragging = true;
      ghost = row.cloneNode(true); ghost.classList.add('tb-ghost'); ghost.classList.remove('sel'); ghost.style.width = rc.width + 'px'; document.body.appendChild(ghost);
      drag = { row, r: row.dataset.r, key: row.dataset.key, pid: e.pointerId, x: e.clientX, y: e.clientY, ox: e.clientX - rc.left, oy: e.clientY - rc.top, col: null, slot: null };
      mark(); raf = requestAnimationFrame(loop);
    });
    root.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.pid) { drag.x = e.clientX; drag.y = e.clientY; } });
    root.addEventListener('pointercancel', () => { if (!drag) return; stop(); drag = null; });
    root.addEventListener('pointerup', e => {
      if (!drag || e.pointerId !== drag.pid) return; drag.x = e.clientX; drag.y = e.clientY; mark();
      const d = drag; drag = null; const c = d.col, slot = d.slot; stop();
      if (!c || slot == null) return;
      doMove(d.r, c.dataset.r, d.key, slot + 1); touchLock();
    });
  }

  // ---- registro de movimientos: quién movió qué, de dónde a dónde
  const who = id => !id ? '—' : (editors.get(id) || 'User');
  const ltag = r => `<b class="ltag" style="--c:${col(r)};--t:${C.textOn(col(r))}">${label(r)}</b>`;
  function renderLog() {
    $('tb-logn').textContent = movesNow.length || '';
    if (!$('dlg-log').open) return;
    $('log-body').innerHTML = movesNow.map(m => {
      const d = new Date(m.at), st = m.line && m.line.stop_id ? BV.state.stops.get(m.line.stop_id) : null, nm = st ? st.name : (m.line && m.line.raw) || '';
      const det = m.action === 'remove' ? `${ltag(m.from_route)} <span>#${m.from_pos}</span> → <span class="lrm">removed from the plan</span>` : m.from_route === m.to_route ? `${ltag(m.to_route)} <span>#${m.from_pos} → #${m.to_pos}</span>` : `${ltag(m.from_route)} <span>#${m.from_pos}</span> → ${ltag(m.to_route)} <span>#${m.to_pos}</span>`;
      return `<div class="lrow"><time title="${esc(m.at)}">${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time><span class="lwho">${esc(who(m.by))}</span><span class="lst">${esc(nm)}</span><span class="ldet">${det}</span></div>`;
    }).join('') || '<p class="muted">No stop has been moved or removed this day yet.</p>';
  }
  async function loadMoves() {
    try { movesNow = await BV.data.movesForDate(date); renderLog(); } catch (e) { /* sin el SQL 14 no hay registro: el tablero sigue */ }
  }

  // ---- datos
  async function fetchPlans(quiet) {
    if (pending || dragging) return;
    try {
      const rows = await BV.data.loadPlansForDate(date); loadMoves();
      if (pending || dragging) return;                              // empezó un guardado mientras se leía: manda lo de pantalla
      rowsNow = rows;
      const s = JSON.stringify(rows.map(r => [r.route_id, r.lines])), changed = s !== sig; sig = s;
      if (sel && !linesOf(sel.r).some(l => keyOf(l) === sel.key)) sel = null;
      $('tb-upd').textContent = 'Updated ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
      if (changed || !quiet) refreshAll(false);
    } catch (e) { $('tb-upd').textContent = 'Offline'; if (!quiet) toast('Could not load the plans: ' + (e.message || e), 'err'); }
  }
  async function fullReload() { try { await BV.data.load(); await fetchPlans(false); } catch (e) { /* se reintenta */ } }

  async function copyRoutes(ids, what) {
    // Una ruta = una columna de texto. Varias = una columna por ruta del tablero; una ruta vacía (p. ej. sin conductor) deja su columna en blanco para que las demás no se corran.
    if (!ids.some(r => linesOf(r).length)) { toast('No stops to copy', 'err'); return; }
    const text = ids.length === 1 ? BV.fmt.column(linesOf(ids[0])) : BV.fmt.grid(ids.map(linesOf));
    const ok = await BV.fmt.copy(text);
    toast(ok ? `Copied: ${what || ids.map(label).join(', ')}` : 'Could not copy', ok ? '' : 'err');
  }

  function wire() {
    $('tb-date').value = date;
    $('tb-date').addEventListener('change', e => { if (!e.target.value) return; date = e.target.value; sel = null; syncDel(); sig = ''; extra.clear(); movesNow = []; undoStack.length = 0; syncUndo(); renderLog(); fetchPlans(false); });
    $('tb-add').addEventListener('change', e => { const r = e.target.value; if (!r) return; extra.add(r); refreshAll(false); });
    $('tb-line').addEventListener('change', () => { layers.forEach((_, r) => clearLayer(r)); draw(false); });
    $('tb-copy').onclick = () => copyRoutes(shown());
    $('tb-log').onclick = () => { $('dlg-log').showModal(); renderLog(); loadMoves(); };
    $('log-close').onclick = () => $('dlg-log').close();
    $('tb-refresh').onclick = () => fullReload();
    $('tb-lock').onclick = () => setLock(!locked);
    $('tb-undo').onclick = undoLast;
    $('tb-del').onclick = askRemove;
    $('del-cancel').onclick = () => $('dlg-del').close();
    $('del-ok').onclick = () => { const d = $('dlg-del'), r = d.dataset.r, key = d.dataset.key; d.close(); doRemove(r, key); };
    setLock(locked); syncUndo();
    const root = $('tb-cols');
    root.addEventListener('change', e => {
      const v = e.target.closest('[data-vis]'); if (!v) return;
      v.checked ? hidden.delete(v.dataset.vis) : hidden.add(v.dataset.vis); draw(false);
    });
    root.addEventListener('click', e => {
      const cp = e.target.closest('.tb-cp'); if (cp) { copyRoutes([cp.dataset.r], label(cp.dataset.r)); return; }
      if (e.target.closest('.grip') || e.target.closest('.tb-vis') || Date.now() - dragEnd < 300) return;   // el soltar de un arrastre no cuenta como clic
      const row = e.target.closest('.tb-it'); if (!row) return;
      const r = row.dataset.r, key = row.dataset.key;
      if (sel && sel.r === r && sel.key === key) deselect(); else select(r, key, false);
    });
    enableDrag();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) fullReload(); });
    setInterval(() => { if (document.hidden || pending || dragging) return; fullTick++; fullTick % 6 === 0 ? fullReload() : fetchPlans(true); }, 10000);
  }

  async function start() {
    if (!(await BV.auth.session())) { BV.auth.toLogin(); return; }
    try { await BV.data.load(); } catch (e) { toast('Could not load the data: ' + (e.message || e), 'err'); return; }
    $('tb').hidden = false; wire();
    editors = await BV.data.editors();
    await fetchPlans(false);
    const key = ls.get('bvMapsApiKey', null), msg = $('tb-msg');
    if (!key) { msg.hidden = false; msg.textContent = 'Google Maps key missing. Open the Routes app first (it asks for it there) and come back here.'; return; }
    try {
      await BV.map.init(key, $('tb-map')); map = BV.map.gmap(); info = new google.maps.InfoWindow(); mapOk = true;
      refreshAll(true);
    } catch (e) { msg.hidden = false; msg.textContent = 'The map did not load: ' + (e.message || e); }
  }
  document.addEventListener('DOMContentLoaded', start);
})();
