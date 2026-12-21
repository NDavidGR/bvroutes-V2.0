/* Panel de edición de una parada. Autoguardado: cada cambio se envía solo. */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TYPES = [['', 'Not set'], ['customer', 'Customer'], ['vendor', 'Vendor'], ['freight', 'Freight / forwarder'], ['warehouse', 'Warehouse']];
  let current = null, timers = {}, onChange = () => {};
  let pick = null; // { mode:'add'|'move', from, to, q, ref }
  let ctxKey = '';

  function status(txt, kind) { const e = $('save-status'); if (!e) return; e.textContent = txt; e.dataset.kind = kind || ''; }

  function save(patch, { immediate = false } = {}) {
    const id = current;
    const run = () => {
      status('Saving…');
      BV.data.updateStop(id, patch).then(() => { status('Saved ✓', 'ok'); onChange(id); })
        .catch(e => { status('Save error', 'err'); BV.toast('Not saved: ' + (e.message || e), 'err'); BV.panel.open(id); onChange(id); });
    };
    if (immediate) return run();
    const key = Object.keys(patch).join(',');
    clearTimeout(timers[key]); timers[key] = setTimeout(run, 500);
  }

  function seg(name, opts, value) {
    return '<div class="seg" data-seg="' + name + '">' + opts.map(([v, l]) =>
      `<button type="button" data-v="${esc(v)}" class="${String(value ?? '') === v ? 'on' : ''}">${esc(l)}</button>`).join('') + '</div>';
  }

  function render() {
    const s = BV.state.stops.get(current);
    if (!s) return;
    const ms = BV.data.routesOf(s.id);
    const opens = s.opens_at ? s.opens_at.slice(0, 5) : '';
    const openOpt = opens && opens !== '06:00' && opens !== '10:00';
    const chipCol = id => { const col = C.ROUTE_COLORS[id] || '#888'; return `--c:${col};--t:${C.textOn(col)}`; };
    const inRows = ms.sort((x, y) => Number(x.route_id) - Number(y.route_id)).map(m => `
      <div class="inrow" style="${chipCol(m.route_id)}">
        <b class="tag">R${m.route_id}</b>
        <span class="muted">${m.position ? 'position ' + m.position : (m.zone || 'no order')}</span>
        <span class="spacer"></span>
        <button type="button" class="btn-ghost sm" data-move="${m.route_id}">Move…</button>
        <button type="button" class="btn-ghost sm" data-remove="${m.route_id}">Remove</button>
      </div>`).join('') || '<div class="muted">Not in any route.</div>';
    const addChips = BV.state.routes.filter(r => !ms.some(m => m.route_id === r.id)).map(r =>
      `<button type="button" class="rchip" data-add="${r.id}" style="${chipCol(r.id)}">+ R${r.id}</button>`).join('');
    const pickerHtml = pick ? pickerMarkup(s) : '';
    syncCtx(s);
    const zoneRows = ms.filter(m => !BV.data.route(m.route_id).ordered).map(m =>
      `<label class="fld"><span>Zone in R${m.route_id}</span><input data-zone="${m.route_id}" value="${esc(m.zone || '')}" placeholder="Downtown, Brickell, Kendall…"></label>`).join('');
    const lat = s.lat != null ? s.lat.toFixed(6) : '—', lng = s.lng != null ? s.lng.toFixed(6) : '—';

    $('drawer-body').innerHTML = `
      <label class="fld"><span>Name</span><input id="f-name" value="${esc(s.name)}"></label>

      <div class="fld"><span>Opens at</span>
        ${seg('opens', [['', 'Not set'], ['06:00', '6 am'], ['10:00', '10 am']], openOpt ? '__' : opens)}
        <input id="f-opens-other" type="time" value="${openOpt ? opens : ''}" title="Otra hora">
      </div>

      <div class="fld"><span>Tipo de cliente</span>
        ${seg('tier', [['', 'Not set'], ['large', 'Large'], ['regular', 'Regular']], s.tier)}
      </div>

      <label class="switch"><input type="checkbox" id="f-fixed" ${s.fixed_position ? 'checked' : ''}><span>Fixed position in route</span></label>

      <label class="fld"><span>Note</span><input id="f-note" value="${esc(s.note)}" placeholder="No early, from 6, 1st stop…"></label>

      <div class="fld"><span>In routes</span>${inRows}</div>
      ${pickerHtml}
      ${addChips ? `<div class="fld"><span>Also add to</span><div class="rchips">${addChips}</div></div>` : ''}
      ${zoneRows}

      <div class="fld"><span>Coordinates <em>${lat}, ${lng}</em></span>
        <input id="f-coords" placeholder="Paste here: 25.92616, -80.15595 or Google Maps link">
        <div class="row nw"><input id="f-addr" placeholder="Or search by address: street, number, city" autocomplete="off"><button type="button" id="f-find" class="btn-ghost">Search</button></div>
        <small class="hint" id="f-chint">Or drag the pin on the map.</small>
      </div>

      <details class="more"><summary>More details</summary>
        <label class="fld"><span>Tipo de punto</span>
          <select id="f-type">${TYPES.map(([v, l]) => `<option value="${v}" ${(s.type || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="fld"><span>Plaza (para agrupar paradas)</span><input id="f-plaza" value="${esc(s.plaza_key)}"></label>
        ${(s.legacy_names || []).length ? `<div class="fld"><span>Nombres anteriores</span><div class="muted">${esc(s.legacy_names.join(' · '))}</div></div>` : ''}
      </details>

      <div class="danger">
        ${s.active ? `<button type="button" id="b-deact" class="btn-ghost">Deactivate stop</button>
          <div id="deact-form" hidden><input id="deact-reason" placeholder="Reason (closed, moved, …)"><button type="button" id="b-deact-ok" class="btn-danger">Confirm</button></div>`
        : `<div class="muted">Inactive${s.deactivated_reason ? ': ' + esc(s.deactivated_reason) : ''}</div><button type="button" id="b-react" class="btn-ghost">Reactivate</button>`}
      </div>`;
    $('drawer-title').textContent = s.name;
    bind(s);
  }

  function syncCtx(s) {
    const key = pick && pick.to ? s.id + '>' + pick.to : '';
    if (key === ctxKey) return;
    ctxKey = key;
    BV.ui.setPick(key ? { stopId: s.id, to: pick.to, ordered: !!BV.data.route(pick.to).ordered } : null);
  }

  function posBtns(stopRow, label) {
    return `<div class="prow" data-sid="${stopRow.stop.id}"><span class="pname">${esc(stopRow.stop.name)} <small class="muted">#${stopRow.position}${stopRow.miles != null ? ' · ' + stopRow.miles.toFixed(1) + ' mi' : ''}</small></span>
      <button type="button" class="btn-ghost sm" data-at="${stopRow.position}" title="Before this stop">↑ before</button>
      <button type="button" class="btn-ghost sm" data-at="${stopRow.position + 1}" title="After this stop">↓ after</button></div>`;
  }

  function pickerMarkup(s) {
    const verb = pick.mode === 'move' ? 'Move' : 'Add';
    if (!pick.to) {
      const opts = BV.state.routes.filter(r => r.id !== pick.from && !BV.data.routesOf(s.id).some(m => m.route_id === r.id));
      return `<div class="picker"><div class="picker-h"><b>${verb} to which route</b><button type="button" class="lnk" data-cancel>Cancel</button></div>
        <div class="rchips">${opts.map(r => `<button type="button" class="rchip" data-to="${r.id}" style="--c:${C.ROUTE_COLORS[r.id] || '#888'};--t:${C.textOn(C.ROUTE_COLORS[r.id] || '#888888')}">R${r.id}</button>`).join('')}</div></div>`;
    }
    const r = BV.data.route(pick.to);
    const head = `<div class="picker-h"><b>${verb} ${pick.mode === 'move' ? 'from R' + pick.from + ' ' : ''}to R${pick.to}</b><button type="button" class="lnk" data-cancel>Cancel</button></div>`;
    if (!r.ordered) {
      return `<div class="picker">${head}<div class="hint">R${pick.to} has no order: it is only added.</div>
        <input id="pk-zone" placeholder="Zone (optional): Downtown, Brickell…"><button type="button" class="btn" data-at="">Confirm</button></div>`;
    }
    const refBox = pick.ref
      ? `<div class="refbox"><span class="pname">Referencia: <b>${esc(pick.ref.name)}</b> <small class="muted">#${pick.ref.position}</small></span>
          <button type="button" class="btn-ghost sm" data-at="${pick.ref.position}">↑ before</button>
          <button type="button" class="btn-ghost sm" data-at="${pick.ref.position + 1}">↓ after</button>
          <button type="button" class="lnk" data-clearref>quitar</button></div>`
      : '<div class="hint">Hover over the rows to see them on the map, or click a pin on the map to use it as a reference.</div>';
    const q = (pick.q || '').trim().toUpperCase();
    const near = BV.data.nearest(pick.to, s.lat, s.lng, s.id, 4);
    const found = q ? BV.data.membersOf(pick.to).map(m => ({ stop: BV.state.stops.get(m.stop_id), position: m.position }))
      .filter(x => x.stop && x.stop.name.toUpperCase().includes(q)).slice(0, 6) : [];
    return `<div class="picker">${head}
      ${refBox}
      <div class="row"><button type="button" class="btn-ghost sm" data-at="1">Al inicio</button><button type="button" class="btn-ghost sm" data-at="">Al final</button></div>
      <input id="pk-q" value="${esc(pick.q || '')}" placeholder="Before / after… (search a stop in R${pick.to})" autocomplete="off">
      ${found.map(x => posBtns(x)).join('') || (q ? '<div class="hint">No results.</div>' : '')}
      ${near.length ? `<div class="hint">Closest to this stop in R${pick.to}:</div>${near.map(x => posBtns(x)).join('')}` : (s.lat == null ? '<div class="hint">This stop has no coordinates, so proximity can’t be suggested.</div>' : '')}
    </div>`;
  }

  async function runPick(s, pos) {
    const to = pick.to, from = pick.from, mode = pick.mode;
    const zoneEl = $('pk-zone'), zone = zoneEl ? (zoneEl.value.trim() || null) : null;
    try {
      status('Saving…');
      if (mode === 'move') await BV.data.moveStop(s.id, from, to, pos);
      else await BV.data.addToRoute(s.id, to, pos, zone);
      const m = BV.data.routesOf(s.id).find(x => x.route_id === to);
      BV.toast(mode === 'move' ? `Moved to R${to}${m && m.position ? ' · position ' + m.position : ''}` : `Added to R${to}${m && m.position ? ' · position ' + m.position : ''}`);
      status('Saved ✓', 'ok'); pick = null; render(); onChange(s.id);
    } catch (e) { status('Save error', 'err'); BV.toast('Not saved: ' + (e.message || e), 'err'); }
  }

  function bind(s) {
    const b = $('drawer-body');
    $('f-name').addEventListener('input', e => { if (e.target.value.trim()) save({ name: e.target.value.trim() }); });
    $('f-note').addEventListener('input', e => save({ note: e.target.value.trim() || null }));
    $('f-plaza').addEventListener('input', e => save({ plaza_key: e.target.value.trim() || null }));
    $('f-type').addEventListener('change', e => save({ type: e.target.value || null }, { immediate: true }));
    $('f-fixed').addEventListener('change', e => save({ fixed_position: e.target.checked }, { immediate: true }));
    $('f-opens-other').addEventListener('change', e => { save({ opens_at: e.target.value || null }, { immediate: true }); setTimeout(render, 0); });
    b.querySelectorAll('[data-seg] button').forEach(btn => btn.addEventListener('click', () => {
      const kind = btn.parentElement.dataset.seg, v = btn.dataset.v || null;
      save(kind === 'opens' ? { opens_at: v } : { tier: v }, { immediate: true });
      setTimeout(render, 0);
    }));
    const applyCoords = (lat, lng) => {
      save({ lat, lng, coord_source: 'manual' }, { immediate: true });
      BV.map.setPosition(s.id, lat, lng); BV.map.panTo({ lat, lng }); setTimeout(render, 300);
    };
    $('f-coords').addEventListener('change', e => {
      const c = BV.map.parseCoords(e.target.value);
      if (!c) { BV.toast('Formato: lat, lng', 'err'); return; }
      applyCoords(c.lat, c.lng);
    });
    const find = async () => {
      const q = $('f-addr').value.trim(); if (!q) return;
      let key = null; try { key = JSON.parse(localStorage.getItem('bvMapsApiKey')); } catch (e) {}
      const h = $('f-chint');
      if (!key) { h.textContent = 'Google Maps key missing.'; return; }
      h.textContent = 'Searching…';
      try { const r = await BV.map.geocode(q, key); applyCoords(r.lat, r.lng); }
      catch (e) { h.textContent = e.message; }
    };
    $('f-find').addEventListener('click', find);
    $('f-addr').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
    b.querySelectorAll('[data-add]').forEach(btn => btn.addEventListener('click', () => { pick = { mode: 'add', from: null, to: btn.dataset.add, q: '' }; render(); }));
    b.querySelectorAll('[data-move]').forEach(btn => btn.addEventListener('click', () => { pick = { mode: 'move', from: btn.dataset.move, to: null, q: '' }; render(); }));
    b.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', async () => {
      const r = btn.dataset.remove;
      try { status('Saving…'); await BV.data.removeFromRoute(s.id, r); BV.toast(`Removed from route ${r}`); status('Saved ✓', 'ok'); pick = null; render(); onChange(s.id); }
      catch (e) { status('Save error', 'err'); BV.toast('Not saved: ' + (e.message || e), 'err'); }
    }));
    b.querySelectorAll('[data-to]').forEach(btn => btn.addEventListener('click', () => { pick.to = btn.dataset.to; render(); }));
    b.querySelectorAll('[data-cancel]').forEach(btn => btn.addEventListener('click', () => { pick = null; render(); }));
    b.querySelectorAll('.picker [data-at]').forEach(btn => btn.addEventListener('click', () => runPick(s, btn.dataset.at === '' ? null : Number(btn.dataset.at))));
    b.querySelectorAll('[data-clearref]').forEach(btn => btn.addEventListener('click', () => { pick.ref = null; render(); }));
    b.querySelectorAll('.prow[data-sid]').forEach(row => {
      row.addEventListener('mouseenter', () => BV.map.highlight(row.dataset.sid));
      row.addEventListener('mouseleave', () => BV.map.highlight(null));
    });
    const pq = $('pk-q');
    if (pq) pq.addEventListener('input', e => { pick.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('pk-q'); n.focus(); n.setSelectionRange(pos, pos); });
    b.querySelectorAll('[data-zone]').forEach(inp => inp.addEventListener('input', () => {
      const r = inp.dataset.zone, z = inp.value.trim() || null;
      clearTimeout(timers['z' + r]);
      timers['z' + r] = setTimeout(() => BV.data.setZone(s.id, r, z).then(() => status('Saved ✓', 'ok')).catch(e => BV.toast(e.message, 'err')), 500);
    }));
    const d = $('b-deact');
    if (d) {
      d.addEventListener('click', () => { $('deact-form').hidden = false; $('deact-reason').focus(); });
      $('b-deact-ok').addEventListener('click', () => {
        save({ active: false, deactivated_at: new Date().toISOString(), deactivated_reason: $('deact-reason').value.trim() || null }, { immediate: true });
        setTimeout(render, 400);
      });
    }
    const r = $('b-react');
    if (r) r.addEventListener('click', () => { save({ active: true, deactivated_at: null, deactivated_reason: null }, { immediate: true }); setTimeout(render, 400); });
  }

  BV.panel = {
    onChange(fn) { onChange = fn; },
    current() { return current; },
    open(id) {
      if (current !== id) pick = null;
      current = id; $('drawer').hidden = false; document.body.classList.add('drawer-open');
      status(''); render();
    },
    // Clic en un pin del mapa mientras se elige posición: ese pin pasa a ser la referencia.
    pickRef(id) {
      if (!pick || !pick.to || !current) return;
      if (id === current) { BV.toast('That is the stop you are moving'); return; }
      const m = BV.data.membersOf(pick.to).find(x => x.stop_id === id);
      const st = BV.state.stops.get(id);
      if (!m || !st) { BV.toast('That stop is not in R' + pick.to); return; }
      pick.ref = { id, name: st.name, position: m.position };
      render();
    },
    // Pasar el mouse por un pin resalta su fila en el selector.
    hoverRow(id) {
      document.querySelectorAll('.prow.hl').forEach(r => r.classList.remove('hl'));
      if (id) document.querySelectorAll('.prow[data-sid="' + id + '"]').forEach(r => r.classList.add('hl'));
    },
    close() { pick = null; ctxKey = ''; BV.ui.setPick(null); current = null; $('drawer').hidden = true; document.body.classList.remove('drawer-open'); }
  };
})();
