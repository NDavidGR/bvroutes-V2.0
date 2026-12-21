/* Plan del día (página aparte). Pegas las paradas, ORGANIZE las ordena según la ruta (desde la base de datos)
   y todo —lo pegado, el resultado y cómo estaba la ruta— se guarda por fecha y ruta. */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } } };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const toast = (msg, kind) => { const t = $('toast'); t.textContent = msg; t.dataset.kind = kind || ''; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), kind === 'err' ? 5000 : 2200); };

  let date = today(), route = null;
  const plans = new Map();        // route_id -> { input, lines:[{raw, stop_id, status}], snapshot, organizedAt, sug: Map }
  const timers = new Map();
  let mapReady = false;
  const busy = new Set();         // rutas con cambios sin guardar o guardándose: mientras haya alguna, no se refresca desde la base
  let dragging = false, refreshing = false;

  const plan = r => { if (!plans.has(r)) plans.set(r, { input: '', lines: [], snapshot: null, organizedAt: null, sug: new Map() }); return plans.get(r); };
  const cur = () => plan(route);

  /* ---------- coincidencia de nombres ---------- */
  function norm(str) {
    let s = String(str || '').toUpperCase();
    try { s = s.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* sin normalize */ }
    if (s.indexOf('/') > -1) s = s.split('/')[0];
    return s.replace(/[^A-Z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  }
  function bigrams(s) { const t = s.replace(/\s/g, ''); const m = new Map(); for (let i = 0; i < t.length - 1; i++) { const b = t.slice(i, i + 2); m.set(b, (m.get(b) || 0) + 1); } return m; }
  function dice(a, b) {
    if (a === b) return 1; if (a.length < 2 || b.length < 2) return 0;
    const A = bigrams(a), B = bigrams(b); let inter = 0;
    A.forEach((n, k) => { if (B.has(k)) inter += Math.min(n, B.get(k)); });
    return 2 * inter / (a.replace(/\s/g, '').length - 1 + b.replace(/\s/g, '').length - 1);
  }
  function buildIndex() {
    const inRoute = new Set(BV.data.membersOf(route).map(m => m.stop_id));
    const entries = [];
    BV.state.stops.forEach(s => {
      if (!s.active) return;
      const keys = new Set([norm(s.name), norm(s.name_key), ...(s.legacy_names || []).map(norm)]);   // name_key = nombre sin el "(2)" de las homónimas keys.delete('');
      entries.push({ stop: s, keys: [...keys], inRoute: inRoute.has(s.id) });
    });
    return entries;
  }
  function matchLine(raw, idx) {
    const x = norm(raw); if (!x) return null;
    const first = (pred, scope) => { for (const e of idx) if (e.inRoute === scope && e.keys.some(pred)) return e.stop; return null; };
    for (const scope of [true, false]) { const s = first(k => k === x, scope); if (s) return { stop: s, suggestions: [] }; }
    if (x.length >= 4) for (const scope of [true, false]) { const s = first(k => k.length > 3 && (x.startsWith(k) || k.startsWith(x)), scope); if (s) return { stop: s, suggestions: [] }; }
    if (x.length > 5 && x[0] !== '#') {
      const best = scope => { let b = null, bs = 0; idx.forEach(e => { if (e.inRoute !== scope) return; e.keys.forEach(k => { const d = dice(x, k); if (d > bs) { bs = d; b = e.stop; } }); }); return { b, bs }; };
      const r = best(true); if (r.bs >= 0.78) return { stop: r.b, suggestions: [] };
      const o = best(false); if (o.bs >= 0.85) return { stop: o.b, suggestions: [] };
    }
    const sc = []; idx.forEach(e => { let d = 0; e.keys.forEach(k => { d = Math.max(d, dice(x, k)); }); if (d >= 0.35) sc.push({ stop: e.stop, d: d + (e.inRoute ? 0.02 : 0) }); });
    sc.sort((a, b) => b.d - a.d);
    return { stop: null, suggestions: sc.slice(0, 3).map(r => r.stop) };
  }
  // Paradas con nombre parecido a lo escrito (distintas de la ya reconocida y que aún no están en el plan).
  function altsFor(l, idx) {
    const x = norm(l.raw); if (!x || !idx) return [];
    const inPlan = new Set(cur().lines.map(q => q.stop_id)), sc = [];
    idx.forEach(e => {
      if (e.stop.id === l.stop_id || inPlan.has(e.stop.id)) return;
      let d = 0; e.keys.forEach(k => { d = Math.max(d, (k.length > 3 && x.length > 3 && (k.startsWith(x) || x.startsWith(k))) ? 0.9 : dice(x, k)); });
      if (d >= 0.6) sc.push({ stop: e.stop, d: d + (e.inRoute ? 0.02 : 0) });
    });
    sc.sort((a, b) => b.d - a.d);
    return sc.slice(0, 2).map(r => r.stop);
  }
  // ¿Lo escrito es exactamente el nombre (o un nombre anterior) de la parada? Si no, la app la reconoció "a medias" (p. ej. "FOAN SUNRISE" -> FOAN).
  const isExact = (raw, stop) => { const x = norm(raw); return [stop.name, stop.name_key, ...(stop.legacy_names || [])].some(k => norm(k) === x); };
  const statusOf = id => !id ? 'unk' : (BV.data.membersOf(route).some(m => m.stop_id === id) ? 'route' : (BV.state.stops.get(id) ? 'other' : 'unk'));
  const posOf = id => { const m = BV.data.membersOf(route).find(x => x.stop_id === id); return m ? m.position : null; };
  const anchorOf = stop => (stop.lat == null ? null : BV.data.nearest(route, stop.lat, stop.lng, stop.id, 1)[0] || null);
  const isOrdered = () => !!BV.data.route(route).ordered;

  /* ---------- organizar ---------- */
  // Lo que va después del primer "/" (p. ej. "KC HLWD / SHLOMI": paradas que van juntas en el mismo pallet). Solo texto de apoyo: la parada se busca por lo de antes del "/".
  const tailOf = raw => { const i = String(raw || '').indexOf('/'); return i < 0 ? '' : raw.slice(i + 1).trim().toUpperCase(); };
  function organize() {
    const p = cur();
    p.input = $('pp-input').value;
    const rawLines = p.input.split('\n').map(x => x.trim()).filter(Boolean);
    if (!rawLines.length) { toast('No hay paradas pegadas', 'err'); return; }
    const idx = buildIndex(), seen = new Set(), lines = []; let dup = 0;
    p.sug = new Map();
    rawLines.forEach(raw => {
      const m = matchLine(raw, idx); if (!m) return;
      if (m.stop && seen.has(m.stop.id) && !isExact(raw, m.stop)) {   // reconocida a medias y esa parada ya está en el plan: no omitir, que decida (puede ser una parada nueva)
        p.sug.set(raw, [m.stop]); lines.push({ raw, stop_id: null, status: 'unk' }); return;
      }
      if (m.stop) { if (seen.has(m.stop.id)) { dup++; return; } seen.add(m.stop.id); lines.push({ raw, stop_id: m.stop.id, status: statusOf(m.stop.id) }); }
      else { p.sug.set(raw, m.suggestions); lines.push({ raw, stop_id: null, status: 'unk' }); }
    });
    const key = (l, i) => {
      if (l.status === 'unk') return [2, i];
      if (!isOrdered()) return [1, BV.state.stops.get(l.stop_id).name];
      if (l.status === 'route') return [0, posOf(l.stop_id)];
      const a = anchorOf(BV.state.stops.get(l.stop_id)); return [0, a ? a.position + 0.5 : 1e8];
    };
    lines.forEach((l, i) => { l._k = key(l, i); });
    lines.sort((a, b) => a._k[0] - b._k[0] || (typeof a._k[1] === 'string' ? a._k[1].localeCompare(b._k[1]) : a._k[1] - b._k[1]));
    lines.forEach(l => delete l._k);
    // Si el día ya tiene un Output en una ruta con orden, se conserva tal cual (incluido lo que arrastraste):
    // solo se quitan las que ya no están en el Input y se ubican las nuevas junto a la parada más cercana del Output.
    let added = 0, removed = 0, final = lines;
    if (p.lines.some(l => l.stop_id)) {
      const merged = mergeIntoOutput(p.lines, lines);
      // Si ninguna línea del Output coincide con el Input (p. ej. un resto de otra prueba), no hay orden que conservar: orden de la ruta.
      if (merged.lines.length - merged.added > 0) { final = merged.lines; added = merged.added; removed = merged.removed; }
    }
    p.lines = final; p.organizedAt = new Date().toISOString();
    p.snapshot = BV.data.membersOf(route).map(m => ({ stop_id: m.stop_id, position: m.position }));
    render(); save(route);
    toast(added || removed
      ? `Orden del día conservado · ${added} nueva${added === 1 ? '' : 's'} ubicada${added === 1 ? '' : 's'}` + (removed ? ` · ${removed} quitada${removed === 1 ? '' : 's'}` : '') + (dup ? ` · ${dup} repetidas omitidas` : '')
      : `Organizadas ${final.length} paradas` + (dup ? ` · ${dup} repetidas omitidas` : ''));
  }

  const milesBetween = (a, b) => {
    const R = 3958.8, rad = x => x * Math.PI / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  // prev = Output actual (con el orden del día); fresh = líneas del Input ya resueltas y ordenadas por la ruta.
  function mergeIntoOutput(prev, fresh) {
    const byStop = new Map(), byRaw = new Map();
    fresh.forEach(l => { if (l.stop_id) byStop.set(l.stop_id, l); else byRaw.set(l.raw, l); });
    const used = new Set(), out = []; let removed = 0;
    prev.forEach(l => {
      const f = l.stop_id ? byStop.get(l.stop_id) : byRaw.get(l.raw);
      if (f && !used.has(f)) { used.add(f); out.push({ ...l, raw: f.raw, status: f.status }); } else removed++;
    });
    let added = 0;
    fresh.filter(f => !used.has(f)).forEach(f => {            // las nuevas, en el orden natural de la ruta
      added++;
      place(out, f);
    });
    return { lines: out, added, removed };
  }
  // Inserta la línea f en out justo después de la parada más cercana ya puesta (sin resolver: al final; sin coordenadas: antes de las sin resolver).
  // Una línea que YA pertenece a la ruta (ruta con orden) se coloca según su posición en la ruta, mirando el Output tal como está (que puede
  // seguir un orden del día distinto al de la ruta): va donde menos paradas queden en desorden respecto a la ruta (si empata, lo más temprano).
  // Las que no están en la ruta se colocan por cercanía (placeNear).
  function place(out, f) {
    const pos = (isOrdered() && f.stop_id && f.status === 'route') ? posOf(f.stop_id) : null;
    if (pos != null) {
      const q = out.map(o => (o.stop_id && o.status === 'route') ? posOf(o.stop_id) : null);
      if (q.some(v => v != null)) {
        let best = Infinity, at = out.length;
        for (let k = 0; k <= out.length; k++) {
          let cost = 0;
          for (let i = 0; i < k; i++) if (q[i] != null && q[i] > pos) cost++;
          for (let i = k; i < out.length; i++) if (q[i] != null && q[i] < pos) cost++;
          if (cost < best) { best = cost; at = k; }
        }
        out.splice(at, 0, f); return;
      }
    }
    placeNear(out, f);
  }
  function placeNear(out, f) {
    if (!f.stop_id) { out.push(f); return; }
    const st = BV.state.stops.get(f.stop_id);
    let at = -1;
    if (st && st.lat != null) {
      let best = Infinity;
      out.forEach((o, i) => {
        const os = o.stop_id && BV.state.stops.get(o.stop_id);
        if (!os || os.lat == null) return;
        const d = milesBetween(st, os); if (d < best) { best = d; at = i; }
      });
    }
    if (at >= 0) out.splice(at + 1, 0, f);
    else { const firstUnk = out.findIndex(o => !o.stop_id); out.splice(firstUnk < 0 ? out.length : firstUnk, 0, f); }
  }
  // Una línea que acaba de quedar resuelta o agregada a la ruta deja el final y va a su lugar (junto a la más cercana).
  function relocate(i) {
    const lines = cur().lines, l = lines[i]; if (!l || !l.stop_id) return;
    lines.splice(i, 1); place(lines, l);
  }

  /* ---------- pantalla ---------- */
  const rname = id => id === '9' ? 'Ruta 9 · West Palm' : 'Ruta ' + id;
  function renderSide() {
    $('pp-routes').innerHTML = BV.state.routes.map(r => {
      const p = plans.get(r.id), n = p ? (p.lines.length || p.input.split('\n').filter(x => x.trim()).length) : 0;
      return `<button class="pp-r${r.id === route ? ' on' : ''}" data-r="${r.id}" style="--c:${C.ROUTE_COLORS[r.id] || '#888'}"><i></i>Ruta ${esc(r.id)}${r.id === '9' ? ' <small>West Palm</small>' : ''}${r.ordered ? '' : ' <small>sin orden</small>'}${n ? `<em>${n}</em>` : ''}</button>`;
    }).join('');
  }
  const tagCol = r => `--c:${C.ROUTE_COLORS[r] || '#888'};--t:${C.textOn(C.ROUTE_COLORS[r] || '#888888')}`;

  function render() {
    const p = cur();
    $('pp-title').innerHTML = `Ruta <span>${esc(route)}</span>` + (route === '9' ? ' <small class="muted">West Palm Beach</small>' : '');
    $('pp-input').value = p.input;
    const unk = p.lines.filter(l => l.status === 'unk').length, oth = p.lines.filter(l => l.status === 'other').length;
    const pill = $('pp-pill');
    if (!p.lines.length) { pill.textContent = ''; pill.className = 'pill'; }
    else if (unk || oth) { pill.textContent = [unk ? unk + ' sin reconocer' : '', oth ? oth + ' de otra ruta' : ''].filter(Boolean).join(' · '); pill.className = 'pill warn'; }
    else { pill.textContent = 'OK · ' + p.lines.length; pill.className = 'pill ok'; }
    const otherIdx = p.lines.some(l => l.status === 'other') ? buildIndex() : null;
    $('pp-out').innerHTML = p.lines.map((l, i) => {
      const s = l.stop_id ? BV.state.stops.get(l.stop_id) : null;
      let meta = '', acts = '';
      const loose = s && !isExact(l.raw, s);
      const typed = loose ? `<span class="meta">escribiste «${esc(String(l.raw).split('/')[0].trim())}»</span>` : '';
      if (l.status === 'route') { const q = posOf(l.stop_id); meta = (q ? `<span class="meta">#${q} en la ruta</span>` : '') + typed; if (loose) acts = `<button type="button" class="btn-ghost sm" data-create="${i}">Crear parada nueva</button>`; }
      else if (l.status === 'other') {
        const rs = BV.data.routesOf(l.stop_id).map(m => `<b class="tag" style="${tagCol(m.route_id)}">R${esc(m.route_id)}</b>`).join(' ');
        const a = s && isOrdered() ? anchorOf(s) : null;
        meta = `${rs}${a ? `<span class="meta">cerca de ${esc(a.stop.name)} #${a.position}</span>` : ''}${typed}`;
        // Por si la reconocida es otra parada con nombre parecido (p. ej. "Pura Vida" de otra ruta): ofrecer las parecidas y crear una nueva.
        const alt = altsFor(l, otherIdx).map(x => `<button type="button" class="btn-ghost sm" data-is="${i}" data-sid="${x.id}">Es: ${esc(x.name)}</button>`).join('');
        acts = `<button type="button" class="btn-ghost sm" data-addroute="${i}">Agregar a R${esc(route)}</button>${alt}<button type="button" class="btn-ghost sm" data-create="${i}">Crear parada nueva</button>`;
      } else {
        const sg = (p.sug.get(l.raw) || []).map(x => `<button type="button" class="btn-ghost sm" data-is="${i}" data-sid="${x.id}">Es: ${esc(x.name)}</button>`).join('');
        meta = `<span class="meta">sin reconocer</span>`;
        acts = `<span class="sug">${sg}</span><button type="button" class="btn-ghost sm" data-create="${i}">Crear parada</button>`;
      }
      return `<li class="st-${l.status}" data-i="${i}"><b class="grip" title="Arrastra para cambiar el orden de hoy">⠿</b><span class="n">${i + 1}</span>
        <div class="nm"><b>${esc((s ? s.name : l.raw).toUpperCase())}</b>${s && tailOf(l.raw) ? `<span class="tail">/ ${esc(tailOf(l.raw))}</span>` : ''}${meta}</div>
        <div class="acts">${acts}<button type="button" class="x" data-del="${i}" title="Quitar del plan">✕</button></div></li>`;
    }).join('');
    renderSide();
  }

  /* ---------- guardar / cargar ---------- */
  function setStatus(t, kind) { const e = $('pp-status'); e.textContent = t; e.dataset.kind = kind || ''; }
  function save(r) {
    clearTimeout(timers.get(r)); setStatus('Guardando…'); busy.add(r);
    const p = plan(r), d = date;
    const row = { plan_date: d, route_id: r, input_text: p.input,
      lines: p.lines.map(l => ({ raw: l.raw, stop_id: l.stop_id, name: l.stop_id ? (BV.state.stops.get(l.stop_id) || {}).name : null, status: l.status })),
      route_snapshot: p.snapshot, organized_at: p.organizedAt };
    timers.set(r, setTimeout(async () => {
      try { await BV.data.savePlan(row); setStatus('Guardado ✓', 'ok'); }
      catch (e) { setStatus('Error al guardar', 'err'); toast('No se guardó el plan: ' + (e.message || e), 'err'); }
      finally { if (timers.get(r) === tid) busy.delete(r); }
    }, 600)); const tid = timers.get(r);
  }

  // Pasa una fila de la base (day_plans) al plan en memoria de esa ruta.
  function applyRow(row) {
    const p = plan(row.route_id), keep = route;
    route = row.route_id;          // statusOf / buildIndex miran la ruta "actual": para esta fila debe ser la de la fila, no la que se está mostrando
    try {
      p.input = row.input_text || ''; p.snapshot = row.route_snapshot; p.organizedAt = row.organized_at;
      p.lines = (row.lines || []).map(l => ({ raw: l.raw, stop_id: l.stop_id && BV.state.stops.get(l.stop_id) ? l.stop_id : null, status: 'unk' }));
      p.lines.forEach(l => { l.status = statusOf(l.stop_id); });
      const idx = buildIndex(); p.lines.filter(l => l.status === 'unk').forEach(l => { const m = matchLine(l.raw, idx); p.sug.set(l.raw, m ? m.suggestions : []); });
    } finally { route = keep; }
  }
  const sigOf = ls_ => (ls_ || []).map(l => (l.stop_id || '') + '\u0001' + l.raw).join('\n');

  // Si el día cambió en la base desde otra pestaña (p. ej. arrastraste en el Mapa del día), trae ese cambio.
  // No toca nada mientras haya algo sin guardar, un arrastre en curso o un diálogo abierto.
  async function refreshFromDb() {
    if (refreshing || dragging || busy.size || document.hidden || $('dlg-new').open) return;
    refreshing = true; const d = date;
    try {
      const rows = await BV.data.loadPlansForDate(d);
      if (d !== date || dragging || busy.size) return;                       // cambió algo mientras se leía: otra vuelta
      let changedCur = false;
      rows.forEach(row => {
        const p = plan(row.route_id); const dbLines = (row.lines || []).map(l => ({ raw: l.raw, stop_id: l.stop_id && BV.state.stops.get(l.stop_id) ? l.stop_id : null }));
        const sameLines = sigOf(p.lines) === sigOf(dbLines), sameInput = (p.input || '') === (row.input_text || '');
        if (sameLines && sameInput) return;
        if (row.route_id === route && !sameInput && document.activeElement === $('pp-input')) return;   // escribiendo aquí: no pisar el texto
        applyRow(row); if (row.route_id === route) changedCur = true;
      });
      if (changedCur) { render(); toast('Plan actualizado: se cambió en otra pestaña'); }
    } catch (e) { /* sin red: se reintenta en la próxima vuelta */ }
    finally { refreshing = false; }
  }

  async function loadDate() {
    plans.clear(); timers.forEach(t => clearTimeout(t)); timers.clear();
    try {
      const rows = await BV.data.loadPlansForDate(date);
      rows.forEach(row => { route = row.route_id; applyRow(row); });
      route = BV.state.routes.find(r => r.id === (ls.get('bv_plan_route', null)))?.id || BV.state.routes[0].id;
      setStatus(rows.length ? `${rows.length} plan(es) cargados` : '');
    } catch (e) { setStatus('No se pudo cargar', 'err'); toast('No se cargaron los planes: ' + (e.message || e), 'err'); route = route || BV.state.routes[0].id; }
    render();
  }


  /* ---------- autocompletado al escribir (2 letras, tolera errores de tipeo) ---------- */
  let acList = [], acSel = -1;
  const acLine = ta => {
    const v = ta.value, pos = ta.selectionStart, start = v.lastIndexOf('\n', pos - 1) + 1; let end = v.indexOf('\n', pos); if (end === -1) end = v.length;
    return { text: v.substring(start, end).trim(), start, end, index: v.substring(0, start).split('\n').length - 1 };
  };
  // Solo sugiere paradas de la ruta que se está armando. Las de otros camiones aparecen únicamente si se piden (acAll).
  let acAll = false, acLast = '';
  // Distancia de edición (con letras cambiadas de lugar) entre lo escrito y el comienzo del nombre, o de cualquiera de sus palabras.
  function osa(a, b) {
    const m = a.length, n = b.length, d = [];
    for (let i = 0; i <= m; i++) { d[i] = [i]; }
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[m][n];
  }
  function typoDist(x, k) {
    const tol = x.length < 3 ? 0 : x.length <= 5 ? 1 : x.length <= 8 ? 2 : 3;
    if (!tol) return 9;
    const starts = [0]; for (let i = 0; i < k.length; i++) if (k[i] === ' ') starts.push(i + 1);
    let best = 9;
    starts.forEach(st => { const v = k.slice(st); [x.length - 1, x.length, x.length + 1].forEach(n => { if (n >= 2 && n <= v.length) best = Math.min(best, osa(x, v.slice(0, n))); }); });
    return best <= tol ? best : 9;
  }
  function acCore(idx, x, taken) {
    const out = [];
    idx.forEach(e => {
      if (e.keys.includes(x) || e.keys.some(k => taken.has(k))) return;         // ya escrita o es justo lo que escribió
      let sc = 9;
      e.keys.forEach(k => { if (k.startsWith(x)) sc = Math.min(sc, 0); else if (k.includes(x)) sc = Math.min(sc, 1); });
      if (sc < 9) out.push({ stop: e.stop, inRoute: e.inRoute, sc });
    });
    out.sort((a, b) => a.sc - b.sc || a.stop.name.localeCompare(b.stop.name));
    let res = out.slice(0, 8);
    if (res.length < 6 && x.length >= 3) {                                        // errores de tipeo (también con el nombre a medias)
      const have = new Set(res.map(r => r.stop.id)), fz = [];
      idx.forEach(e => {
        if (have.has(e.stop.id) || e.keys.includes(x) || e.keys.some(k => taken.has(k))) return;
        let d = 9, dc = 0; e.keys.forEach(k => { d = Math.min(d, typoDist(x, k)); dc = Math.max(dc, dice(x, k)); });
        if (d < 9) fz.push({ stop: e.stop, inRoute: e.inRoute, sc: 2, d });
        else if (dc >= 0.55) fz.push({ stop: e.stop, inRoute: e.inRoute, sc: 2, d: 5 - dc });
      });
      fz.sort((a, b) => a.d - b.d || a.stop.name.localeCompare(b.stop.name));
      res = res.concat(fz.slice(0, 8 - res.length));
    }
    return res;
  }
  function acSuggest(query) {
    const x = norm(query); if (x.length < 2) return [];
    if (x !== acLast) { acAll = false; acLast = x; }
    const taken = new Set($('pp-input').value.split('\n').map(norm).filter(Boolean)); taken.delete(x);
    const idx = buildIndex();
    const mine = acCore(idx.filter(e => e.inRoute), x, taken), others = acCore(idx.filter(e => !e.inRoute), x, taken);
    const ex = idx.find(e => e.inRoute && e.keys.includes(x));                      // ya escribió una parada de esta ruta tal cual
    if (ex) mine.unshift({ exact: true, stop: ex.stop, inRoute: true, pos: posOf(ex.stop.id) });
    if (acAll) return mine.concat(others).slice(0, 10);
    return others.length ? mine.concat([{ more: others.length }]) : mine;
  }
  function acClose() { $('pp-ac').hidden = true; acList = []; acSel = -1; }
  function acOpen() {
    const ta = $('pp-input'), ln = acLine(ta), box = $('pp-ac');
    acList = acSuggest(ln.text); acSel = -1;
    if (!acList.length) { acClose(); return; }
    const q = ln.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    box.innerHTML = acList.map((r, i) => {
      if (r.exact) return `<div class="ac-i ac-ok" data-i="${i}">✓ ${esc(r.stop.name)} <span class="ac-r">en la ruta ${esc(route)}${r.pos ? ' · #' + r.pos : ''}</span></div>`;
      if (r.more) return `<div class="ac-i ac-more" data-i="${i}">${acList.length === 1 ? `Nada en la ruta ${esc(route)}. ` : ''}Ver ${r.more} de otras rutas ▸</div>`;
      const nm = esc(r.stop.name).replace(new RegExp('(' + esc(q) + ')', 'ig'), '<mark>$1</mark>');
      const rs = r.inRoute ? '' : BV.data.routesOf(r.stop.id).map(m => `<b class="tag" style="${tagCol(m.route_id)}">R${esc(m.route_id)}</b>`).join(' ');
      return `<div class="ac-i" data-i="${i}"><span class="ac-n">${nm}</span>${rs ? ` <span class="ac-r">${rs}</span>` : ''}</div>`;
    }).join('');
    const cs = getComputedStyle(ta), lh = parseFloat(cs.lineHeight) || 22, pt = parseFloat(cs.paddingTop) || 14;
    box.style.top = Math.min(pt + (ln.index + 1) * lh - ta.scrollTop, ta.clientHeight - 30) + 'px';
    box.hidden = false;
  }
  function acPick(i) {
    if (acList[i].exact) { acClose(); return; }
    if (acList[i].more) { acAll = true; acOpen(); $('pp-input').focus(); return; }
    const ta = $('pp-input'), ln = acLine(ta), name = acList[i].stop.name;
    ta.value = ta.value.substring(0, ln.start) + name + ta.value.substring(ln.end);
    const np = ln.start + name.length; ta.setSelectionRange(np, np); ta.focus();
    cur().input = ta.value; renderSide(); save(route); acClose();
  }
  function acMark() { $('pp-ac').querySelectorAll('.ac-i').forEach((el, i) => el.classList.toggle('sel', i === acSel)); }
  function acKey(e) {
    if ($('pp-ac').hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); acSel = Math.min(acSel + 1, acList.length - 1); acMark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); acSel = Math.max(acSel - 1, -1); acMark(); }
    else if (e.key === 'Tab') { e.preventDefault(); acPick(acSel >= 0 ? acSel : 0); }
    else if (e.key === 'Enter') {            // como la app vieja: Enter completa con la primera sugerencia solo si lo escrito NO es ya una parada exacta
      if (acSel >= 0) { e.preventDefault(); acPick(acSel); return; }
      if (acList[0] && acList[0].more) { acClose(); return; }
      const x = norm(acLine($('pp-input')).text);
      if (buildIndex().some(en => en.keys.includes(x))) acClose(); else { e.preventDefault(); acPick(0); }
    }
    else if (e.key === 'Escape') acClose();
  }

  /* ---------- acciones por línea ---------- */
  async function addToRoute(i) {
    const p = cur(), l = p.lines[i], s = BV.state.stops.get(l.stop_id);
    const a = isOrdered() ? anchorOf(s) : null;
    try {
      await BV.data.addToRoute(s.id, route, a ? a.position + 1 : null);
      p.lines.forEach(x => { x.status = statusOf(x.stop_id); });
      relocate(i);
      toast(`${s.name} agregada a R${route}` + (a ? ` después de ${a.stop.name}` : '')); render(); save(route);
    } catch (e) { toast('No se agregó: ' + (e.message || e), 'err'); }
  }
  const parseCoords = t => BV.map.parseCoords(t);
  let creating = null;
  function create(i) {
    creating = i; const l = cur().lines[i];
    $('nw-name').value = l.raw; $('nw-addr').value = ''; $('nw-coords').value = ''; $('nw-hint').textContent = 'Sin coordenadas la parada no aparece en el mapa.';
    $('dlg-new').showModal(); $('nw-coords').focus();
  }
  function previewCoords() {
    const c = parseCoords($('nw-coords').value), h = $('nw-hint');
    if (!$('nw-coords').value.trim()) { h.textContent = 'Sin coordenadas la parada no aparece en el mapa.'; return; }
    if (!c) { h.textContent = 'No entiendo esas coordenadas. Formato: lat, lng'; return; }
    const a = isOrdered() ? BV.data.nearest(route, c.lat, c.lng, null, 1)[0] : null;
    h.textContent = a ? `Quedaría después de ${a.stop.name} #${a.position} (a ${a.miles.toFixed(1)} mi).` : 'Coordenadas válidas.';
  }
  async function confirmCreate(e) {
    e.preventDefault();
    const p = cur(), l = p.lines[creating], name = $('nw-name').value.trim();
    if (!name) return;
    const raw = $('nw-coords').value.trim(), c = parseCoords(raw);
    if (raw && !c) { toast('Coordenadas no válidas', 'err'); return; }
    try {
      const s = await BV.data.createStop(name, [], c ? c.lat : null, c ? c.lng : null);
      const a = await BV.data.addAfterNearest(s.id, route, c ? c.lat : null, c ? c.lng : null);
      l.stop_id = s.id; l.status = statusOf(s.id); l.raw = l.raw;
      relocate(creating);
      $('dlg-new').close();
      toast(`${name} creada` + (a ? ` en R${route}, después de ${a.stop.name}` : ` en R${route}` + (c ? '' : ' (sin ubicación)')));
      render(); save(route);
    } catch (err) { toast('No se creó: ' + (err.message || err), 'err'); }
  }

  function resolveAs(i, sid) {
    const p = cur(), l = p.lines[i];
    if (p.lines.some((x, j) => j !== i && x.stop_id === sid)) { toast('Esa parada ya está en el plan', 'err'); return; }
    l.stop_id = sid; l.status = statusOf(sid); relocate(i); render(); save(route);
  }

  /* ---------- arrastrar para reordenar el día (solo desde el asa) ---------- */
  function enableDrag() {
    const ol = $('pp-out'); let drag = null;
    const clear = () => ol.querySelectorAll('.dragging,.drop-before,.drop-after').forEach(l => l.classList.remove('dragging', 'drop-before', 'drop-after'));
    const mark = () => {
      clear(); drag.li.classList.add('dragging'); let t = null, after = false;
      for (const l of ol.querySelectorAll('li')) { if (l === drag.li) continue; const r = l.getBoundingClientRect(); t = l; if (drag.y < r.top + r.height / 2) { after = false; break; } after = true; }
      drag.t = t; drag.after = after; if (t) t.classList.add(after ? 'drop-after' : 'drop-before');
    };
    let raf = 0;
    const loop = () => { if (!drag) return; const r = ol.getBoundingClientRect(); if (drag.y < r.top + 40) ol.scrollTop -= Math.ceil((r.top + 40 - drag.y) / 4); else if (drag.y > r.bottom - 40) ol.scrollTop += Math.ceil((drag.y - (r.bottom - 40)) / 4); mark(); raf = requestAnimationFrame(loop); };
    ol.addEventListener('pointerdown', e => {
      const g = e.target.closest('.grip'); if (!g || e.button > 0) return; e.preventDefault();
      try { g.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
      dragging = true; drag = { li: g.closest('li'), pid: e.pointerId, y: e.clientY, t: null, after: false }; drag.from = Number(drag.li.dataset.i); mark(); raf = requestAnimationFrame(loop);
    });
    ol.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.pid) drag.y = e.clientY; });
    ol.addEventListener('pointercancel', () => { cancelAnimationFrame(raf); clear(); drag = null; dragging = false; });
    ol.addEventListener('pointerup', e => {
      if (!drag || e.pointerId !== drag.pid) return; cancelAnimationFrame(raf); const d = drag; clear(); drag = null; dragging = false;
      if (!d.t) return;
      const p = cur(); let slot = Number(d.t.dataset.i) + (d.after ? 1 : 0); const from = d.from;
      const [moved] = p.lines.splice(from, 1); if (slot > from) slot--; p.lines.splice(slot, 0, moved);
      render(); save(route);
    });
  }

  /* ---------- mapa (modal) ---------- */
  async function openMap() {
    const p = cur();
    const items = p.lines.map((l, i) => ({ stop: l.stop_id ? BV.state.stops.get(l.stop_id) : null, label: i + 1 })).filter(x => x.stop && x.stop.lat != null)
      .map(x => ({ stop: x.stop, label: x.label, routeIds: (BV.data.routesOf(x.stop.id).map(m => m.route_id).length ? BV.data.routesOf(x.stop.id).map(m => m.route_id) : [route]) }));
    if (!items.length) { toast('Organiza primero: no hay paradas con ubicación', 'err'); return; }
    $('pm-title').textContent = `Ruta ${route} · ${items.length} paradas, en el orden del día`;
    $('dlg-map').showModal();
    const msg = $('pm-msg'); msg.hidden = true;
    const key = ls.get('bvMapsApiKey', null);
    if (!key) { msg.hidden = false; msg.textContent = 'Falta la llave de Google Maps. Ábrela primero en la app de Rutas (te la pide ahí) y vuelve aquí.'; return; }
    try {
      if (!mapReady) { await BV.map.init(key, $('pmap')); mapReady = true; }
      BV.map.render(items);
      BV.map.setLine($('pm-line').checked ? items : null, C.ROUTE_COLORS[route] || '#555');
      BV.map.fit(items);
      BV.map._items = items;
    } catch (e) { msg.hidden = false; msg.textContent = 'El mapa no cargó: ' + (e.message || e); }
  }

  /* ---------- arranque ---------- */
  function wire() {
    $('pp-date').value = date;
    $('pp-date').addEventListener('change', async e => { if (!e.target.value) return; date = e.target.value; await loadDate(); });
    $('pp-routes').addEventListener('click', e => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      cur().input = $('pp-input').value; route = b.dataset.r; ls.set('bv_plan_route', route);
      document.body.classList.remove('pp-side-open'); render();
    });
    $('pp-menu').onclick = () => document.body.classList.toggle('pp-side-open');
    $('pp-go').onclick = organize;
    $('pp-day-clear').onclick = () => {
      const n = [...plans.values()].filter(p => p.input || p.lines.length).length;
      if (!n) { toast('El día ya está vacío'); return; }
      if (!confirm(`¿Limpiar TODO el día ${date}? Se vacían ${n} ruta(s). Las versiones anteriores quedan en el historial.`)) return;
      plans.forEach((p, r) => { p.input = ''; p.lines = []; p.snapshot = null; p.organizedAt = null; p.sug = new Map(); save(r); });
      render(); toast('Día limpiado');
    };
    $('pp-clear').onclick = () => { const p = cur(); p.input = ''; p.lines = []; p.snapshot = null; p.organizedAt = null; p.sug = new Map(); render(); save(route); };
    $('pp-copy').onclick = async () => { try { await navigator.clipboard.writeText(cur().lines.map(l => { const s = l.stop_id && BV.state.stops.get(l.stop_id); return s ? s.name.toUpperCase() + (tailOf(l.raw) ? ' / ' + tailOf(l.raw) : '') : l.raw; }).join('\n')); toast('Copiado'); } catch (e) { toast('No se pudo copiar', 'err'); } };
    $('pp-input').addEventListener('input', e => { cur().input = e.target.value; renderSide(); save(route); acOpen(); });
    $('pp-input').addEventListener('keydown', acKey);
    let acT = null;
    $('pp-input').addEventListener('blur', () => { acT = setTimeout(acClose, 150); });
    $('pp-input').addEventListener('focus', () => clearTimeout(acT));
    $('pp-input').addEventListener('scroll', () => { if (!$('pp-ac').hidden) acOpen(); });
    $('pp-ac').addEventListener('mousedown', e => { const el = e.target.closest('.ac-i'); if (el) { e.preventDefault(); acPick(Number(el.dataset.i)); } });
    $('pp-map').onclick = openMap;
    $('pp-all').onclick = () => { const w = window.open('mapa.html?date=' + date, 'bvLiveMap'); if (!w) toast('El navegador bloqueó la ventana. Permite pop-ups para este sitio.', 'err'); else w.focus(); };
    $('pp-board').addEventListener('click', () => { $('pp-board').href = 'tablero.html?date=' + date; });   // enlace normal: no lo frena el bloqueador de ventanas
    $('pm-close').onclick = () => $('dlg-map').close();
    $('pm-line').addEventListener('change', () => { if (mapReady && BV.map._items) BV.map.setLine($('pm-line').checked ? BV.map._items : null, C.ROUTE_COLORS[route] || '#555'); });
    $('pp-out').addEventListener('click', e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.addroute != null) addToRoute(Number(t.dataset.addroute));
      else if (t.dataset.create != null) create(Number(t.dataset.create));
      else if (t.dataset.is != null) resolveAs(Number(t.dataset.is), t.dataset.sid);
      else if (t.dataset.del != null) { cur().lines.splice(Number(t.dataset.del), 1); render(); save(route); }
    });
    $('nw-coords').addEventListener('input', previewCoords);
    $('nw-find').onclick = async () => {
      const q = $('nw-addr').value.trim(); if (!q) return;
      const key = ls.get('bvMapsApiKey', null); if (!key) { $('nw-hint').textContent = 'Falta la llave de Google Maps (se pide en la app de Rutas).'; return; }
      $('nw-hint').textContent = 'Buscando…';
      try { const r = await BV.map.geocode(q, key); $('nw-coords').value = r.lat.toFixed(6) + ', ' + r.lng.toFixed(6); previewCoords(); $('nw-hint').textContent = 'Encontré: ' + r.text + '. ' + $('nw-hint').textContent; }
      catch (e) { $('nw-hint').textContent = e.message; }
    };
    $('nw-addr').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('nw-find').click(); } });
    $('form-new').addEventListener('submit', confirmCreate);
    $('nw-cancel').onclick = () => $('dlg-new').close();
    enableDrag();
  }

  async function start() {
    if (!(await BV.auth.session())) { location.href = 'index.html'; return; }   // el inicio de sesión vive en la app principal
    try { await BV.data.load(); } catch (e) { toast('No cargaron los datos: ' + (e.message || e), 'err'); return; }
    $('pp').hidden = false; wire(); await loadDate();
    setInterval(refreshFromDb, 10000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshFromDb(); });
  }
  document.addEventListener('DOMContentLoaded', start);
})();
