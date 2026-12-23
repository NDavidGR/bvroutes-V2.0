/* Horarios de apertura: página de los vendedores. Cada vendedor entra con su usuario, elige una ruta y escribe a qué hora abre cada tienda.
   Al guardar, la hora queda cerrada: solo un editor puede cambiarla después (SQL 17: vendor_routes, vendor_stops, vendor_set_hour). */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (msg, kind) => { const t = $('toast'); t.textContent = msg; t.dataset.kind = kind || ''; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), kind === 'err' ? 5200 : 2600); };
  const colorOf = id => C.ROUTE_COLORS[id] || '#888888';
  const chip = id => `<b class="tag" style="--c:${colorOf(id)};--t:${C.textOn(colorOf(id))}">R${esc(id)}</b>`;

  // '07:30' → '7:30 AM'
  const fmt12 = h => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ''); if (!m) return ''; const H = +m[1]; return ((H % 12) || 12) + ':' + m[2] + ' ' + (H < 12 ? 'AM' : 'PM'); };
  const fmtDay = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };

  let routes = [];              // [{ id, destination, total, pending }]
  let route = null;             // id de la ruta abierta
  let stops = [];               // tiendas de esa ruta
  const draft = new Map();      // id de tienda -> hora escrita pero sin guardar (sobrevive a filtrar y a refrescar)
  const confirming = new Set(); // tiendas que esperan el «sí, guardar»
  const saving = new Set();
  let lastLoad = 0;

  // ── Mensajes de error entendibles ──
  function failText(e) {
    const m = String((e && (e.message || e.details)) || e || '');
    if (/sin_acceso/.test(m)) return 'noaccess';
    if (/ya_tiene_hora/.test(m)) return 'This store already has a time. Someone saved it first.';
    if (/parada_no_existe/.test(m)) return 'This store is no longer on the list.';
    if (/hora_vacia/.test(m)) return 'Pick a time first.';
    if (/vendor_(routes|stops|set_hour)/.test(m) && /(not find|does not exist|schema cache)/i.test(m)) return 'SQL 17 (store opening times) has not been run in Supabase.';
    if (/fetch|network|load failed|failed to/i.test(m)) return 'No connection. Nothing was saved.';
    return 'Something went wrong: ' + m;
  }

  // ── Pantallas ──
  function show(view) {
    $('hz-routes-view').hidden = view !== 'routes';
    $('hz-stops-view').hidden = view !== 'stops';
    $('hz-msg').hidden = view !== 'msg';
  }
  function showMsg(title, text, retry) {
    $('hz-msg-title').textContent = title; $('hz-msg-text').textContent = text; $('hz-msg-retry').hidden = !retry; $('hz-msg-retry').onclick = retry || null;
    show('msg');
  }
  function showFail(e, retry) {
    const t = failText(e);
    if (t === 'noaccess') showMsg('No access', 'Your user is not set up for this page. Ask David to add you, then sign in again.', null);
    else showMsg('Could not load', t, retry);
  }

  // ── Rutas ──
  async function loadRoutes() {
    try { routes = await BV.data.vendorRoutes(); } catch (e) { return showFail(e, loadRoutes); }
    renderRoutes();
    if (route && routes.some(r => r.id === route)) openRoute(route, true); else { route = null; show('routes'); }
  }
  function renderRoutes() {
    const tot = routes.reduce((a, r) => a + r.total, 0), pend = routes.reduce((a, r) => a + r.pending, 0);
    $('hz-total').textContent = tot ? `${tot - pend} of ${tot} stores have a time` : '';
    $('hz-routes').innerHTML = routes.map(r => {
      const done = r.total - r.pending, pct = r.total ? Math.round(done / r.total * 100) : 0;
      return `<button class="hz-route${r.pending === 0 ? ' full' : ''}" data-r="${esc(r.id)}" style="--c:${colorOf(r.id)}">
        <span class="rh">${chip(r.id)}<span class="rd">${esc(r.destination || '')}</span></span>
        <span class="rn"><b>${done}</b> of ${r.total} have a time${r.pending === 0 ? ' ✓' : ''}</span>
        <span class="hz-prog" aria-hidden="true"><i style="width:${pct}%"></i></span></button>`;
    }).join('') || '<p class="muted">No routes with stores yet.</p>';
  }
  $('hz-routes').addEventListener('click', e => { const b = e.target.closest('.hz-route'); if (b) openRoute(b.dataset.r, false); });

  // ── Tiendas de una ruta ──
  async function openRoute(id, keepFilters) {
    route = id;
    history.replaceState(null, '', '?route=' + encodeURIComponent(id));
    if (!keepFilters) { $('hz-q').value = ''; $('hz-only').checked = false; confirming.clear(); }
    $('hz-title').innerHTML = chip(id) + `<span>${esc((routes.find(r => r.id === id) || {}).destination || '')}</span>`;
    $('hz-stops-view').style.setProperty('--c', colorOf(id));
    show('stops');
    $('hz-list').innerHTML = '<li class="muted">Loading…</li>';
    try { stops = await BV.data.vendorStops(id); } catch (e) { return showFail(e, () => openRoute(id, true)); }
    lastLoad = Date.now();
    renderStops();
  }
  function rowHtml(s) {
    if (s.opens_at) {
      const by = s.set_by ? `set by ${esc(s.set_by)}${s.set_at ? ' · ' + esc(fmtDay(s.set_at)) : ''}` : 'loaded before this page existed';
      return `<li class="hz-it done" data-id="${esc(s.id)}" style="--c:${colorOf(route)}"><div class="row1"><span class="nm">${esc(s.name)}</span><span class="lock" title="Locked">🔒 ${esc(fmt12(s.opens_at))}</span></div><div class="by">${by}</div></li>`;
    }
    const v = draft.get(s.id) || '';
    if (saving.has(s.id)) return `<li class="hz-it" data-id="${esc(s.id)}" style="--c:${colorOf(route)}"><div class="row1"><span class="nm">${esc(s.name)}</span><span class="saving">Saving ${esc(fmt12(v))}…</span></div></li>`;
    if (confirming.has(s.id)) return `<li class="hz-it" data-id="${esc(s.id)}" style="--c:${colorOf(route)}"><div class="row1"><span class="nm">${esc(s.name)}</span></div>
      <div class="conf"><p>Save <b>${esc(fmt12(v))}</b> as the opening time of <b>${esc(s.name)}</b>? You won’t be able to change it afterwards.</p>
      <div class="acts"><button type="button" class="btn-ghost no" autofocus>Cancel</button><button type="button" class="btn yes">Yes, save</button></div></div></li>`;
    return `<li class="hz-it" data-id="${esc(s.id)}" style="--c:${colorOf(route)}"><div class="row1"><span class="nm">${esc(s.name)}</span>
      <input class="time" type="time" value="${esc(v)}" aria-label="Opening time of ${esc(s.name)}"><button type="button" class="btn go"${v ? '' : ' disabled'}>Save</button></div></li>`;
  }
  function renderStops() {
    const q = $('hz-q').value.trim().toLowerCase(), only = $('hz-only').checked;
    const done = stops.filter(s => s.opens_at).length;
    $('hz-count').textContent = `${done} of ${stops.length} have a time`;
    const list = stops.filter(s => (!q || s.name.toLowerCase().includes(q)) && (!only || !s.opens_at || confirming.has(s.id) || saving.has(s.id) || justSaved.has(s.id)));
    $('hz-list').innerHTML = list.map(rowHtml).join('');
    const none = !list.length;
    $('hz-none').hidden = !none;
    $('hz-none').textContent = !stops.length ? 'This route has no stores.' : only && !q && done === stops.length ? 'Every store on this route already has a time. ✓' : 'No stores match.';
  }
  const justSaved = new Set();   // tiendas guardadas en esta visita: se quedan visibles aunque esté marcado «solo sin hora»
  function rowOf(id) { return $('hz-list').querySelector(`.hz-it[data-id="${CSS.escape(id)}"]`); }
  function redrawRow(id) {
    const s = stops.find(x => x.id === id), el = rowOf(id);
    if (!s || !el) return renderStops();
    el.outerHTML = rowHtml(s);
    const n = rowOf(id);
    if (n && confirming.has(id)) { const b = n.querySelector('.no'); if (b) b.focus(); }
    const done = stops.filter(x => x.opens_at).length;
    $('hz-count').textContent = `${done} of ${stops.length} have a time`;
  }

  $('hz-list').addEventListener('input', e => {
    const li = e.target.closest('.hz-it'); if (!li || !e.target.classList.contains('time')) return;
    draft.set(li.dataset.id, e.target.value);
    li.querySelector('.go').disabled = !e.target.value;
  });
  $('hz-list').addEventListener('click', async e => {
    const li = e.target.closest('.hz-it'); if (!li) return;
    const id = li.dataset.id, s = stops.find(x => x.id === id); if (!s) return;
    if (e.target.closest('.go')) { if (!draft.get(id)) return toast('Pick a time first.', 'err'); confirming.add(id); redrawRow(id); }
    else if (e.target.closest('.no')) { confirming.delete(id); redrawRow(id); }
    else if (e.target.closest('.yes')) await save(s);
  });

  async function save(s) {
    const id = s.id, time = draft.get(id);
    if (!time || saving.has(id)) return;
    confirming.delete(id); saving.add(id); redrawRow(id);
    try {
      const r = await BV.data.vendorSetHour(id, time);
      s.opens_at = r.opens_at || time; s.set_by = r.set_by || null; s.set_at = r.set_at || new Date().toISOString();
      draft.delete(id); justSaved.add(id);
      const rt = routes.find(x => x.id === route); if (rt && rt.pending > 0) { rt.pending--; }
      toast(`${s.name}: opens ${fmt12(s.opens_at)} (locked)`);
    } catch (e) {
      const t = failText(e);
      if (t === 'noaccess') { saving.delete(id); return showFail(e); }
      toast(t, 'err');
      if (/already has|no longer/.test(t)) { draft.delete(id); saving.delete(id); try { stops = await BV.data.vendorStops(route); } catch (_) {} return renderStops(); }
    }
    saving.delete(id); redrawRow(id);
    renderRoutes();
  }

  $('hz-q').addEventListener('input', renderStops);
  $('hz-only').addEventListener('change', () => { justSaved.clear(); renderStops(); });
  $('hz-back').addEventListener('click', () => { route = null; history.replaceState(null, '', location.pathname); loadRoutes(); });
  $('hz-refresh').addEventListener('click', async () => { if (route) { await openRoute(route, true); toast('Updated'); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && route && !saving.size && Date.now() - lastLoad > 20000 && !$('hz').hidden) openRoute(route, true); });

  // ── Sesión ──
  async function enter() {
    const s = await BV.auth.session();
    if (!s) { $('hz').hidden = true; $('hz-login').hidden = false; return; }
    $('hz-login').hidden = true; $('hz').hidden = false;
    $('hz-who').textContent = (s.user && s.user.email) || '';
    const want = new URLSearchParams(location.search).get('route');
    if (want) route = want;
    await loadRoutes();
  }
  $('hz-login-form').addEventListener('submit', async e => {
    e.preventDefault(); $('hz-login-err').textContent = '';
    try { await BV.auth.login($('hz-email').value.trim(), $('hz-password').value); $('hz-password').value = ''; await enter(); }
    catch (err) { $('hz-login-err').textContent = /invalid/i.test(String(err.message)) ? 'Wrong email or password.' : 'Could not sign in. Check your connection and try again.'; }
  });
  $('hz-out').addEventListener('click', async () => { await BV.auth.logout(); route = null; draft.clear(); confirming.clear(); justSaved.clear(); history.replaceState(null, '', location.pathname); enter(); });

  enter();
})();
