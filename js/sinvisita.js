/* Tiendas sin visita: lista de las tiendas activas que no entraron en ningún plan del día en los últimos N días (SQL 18: stops_not_visited).
   Mide qué tiendas entraron en el plan, no qué tiendas se entregaron. Solo editores. */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (msg, kind) => { const t = $('toast'); t.textContent = msg; t.dataset.kind = kind || ''; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), kind === 'err' ? 5200 : 2600); };
  const colorOf = id => C.ROUTE_COLORS[id] || '#888888';
  const chip = id => `<b class="tag" style="--c:${colorOf(id)};--t:${C.textOn(colorOf(id))}">R${esc(id)}</b>`;
  const fmtDay = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); if (!m) return ''; return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const daysBetween = (a, b) => { const p = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return Date.UTC(+m[1], +m[2] - 1, +m[3]); }; return Math.round((p(b) - p(a)) / 86400000); };
  const HIDE_TYPES = new Set(['vendor', 'freight', 'warehouse']);

  let data = null;          // { meta, rows } de la última consulta
  let days = 60;            // los días con los que se hizo esa consulta
  let shown = [];           // filas que se ven ahora (para copiar)
  let busy = false;

  function failText(e) {
    const m = String((e && (e.message || e.details)) || e || '');
    if (/sin_acceso/.test(m)) return 'noaccess';
    if (/dias_invalidos/.test(m)) return 'Enter a number of days between 1 and 365.';
    if (/stops_not_visited/.test(m) && /(not find|does not exist|schema cache)/i.test(m)) return 'SQL 18 (stores not visited) has not been run in Supabase.';
    if (/fetch|network|load failed|failed to/i.test(m)) return 'No connection.';
    return 'Something went wrong: ' + m;
  }
  function showMsg(title, text, retry) {
    $('sv-msg-title').textContent = title; $('sv-msg-text').textContent = text; $('sv-msg-retry').hidden = !retry; $('sv-msg-retry').onclick = retry || null;
    $('sv-msg').hidden = false; document.querySelector('.sv-main').hidden = true;
  }
  function hideMsg() { $('sv-msg').hidden = true; document.querySelector('.sv-main').hidden = false; }

  async function load() {
    const n = Math.floor(+$('sv-n').value);
    if (!(n >= 1 && n <= 365)) { toast('Enter a number of days between 1 and 365.', 'err'); $('sv-n').value = days; return; }
    if (busy) return; busy = true; $('sv-refresh').disabled = true;
    try {
      data = await BV.data.stopsNotVisited(n); days = n; hideMsg();
      $('sv-n').value = n;
      const now = new Date(); $('sv-upd').textContent = 'Updated ' + now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      fillRoutes(); render();
    } catch (e) {
      const t = failText(e);
      if (t === 'noaccess') showMsg('No access', 'Only editors can see this page.', null);
      else if (data) toast(t, 'err');       // ya había una lista: se queda a la vista
      else showMsg('Could not load', t, load);
    } finally { busy = false; $('sv-refresh').disabled = false; }
  }

  // Rutas que aparecen en la lista, para el filtro
  function fillRoutes() {
    const sel = $('sv-route'), prev = sel.value || 'all';
    const ids = [...new Set(data.rows.flatMap(r => r.routes))].sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    sel.innerHTML = '<option value="all">All routes</option>' + ids.map(i => `<option value="${esc(i)}">R${esc(i)}</option>`).join('') + '<option value="none">No route</option>';
    sel.value = [...sel.options].some(o => o.value === prev) ? prev : 'all';
  }

  function render() {
    if (!data) return;
    const q = $('sv-q').value.trim().toLowerCase(), rt = $('sv-route').value, all = $('sv-all').checked;
    shown = data.rows.filter(r =>
      (all || !HIDE_TYPES.has(r.type)) &&
      (!q || r.name.toLowerCase().includes(q)) &&
      (rt === 'all' || (rt === 'none' ? r.routes.length === 0 : r.routes.includes(rt))));
    const never = shown.filter(r => !r.last_plan).length;
    $('sv-sum').innerHTML = `${shown.length} ${shown.length === 1 ? 'store' : 'stores'} not in any plan for ${days}+ days${never ? ` <small>· ${never} never in the saved plans</small>` : ''}`;

    // Avisos sobre qué tan confiable es la lista
    const m = data.meta, warn = [];
    if (m.first_plan) {
      const hist = daysBetween(m.first_plan, m.today);
      warn.push(`Saved plans go from ${fmtDay(m.first_plan)} to ${fmtDay(m.last_plan)}: ${m.plan_days} ${m.plan_days === 1 ? 'day' : 'days'} with a plan.`);
      if (days > hist) warn.push(`The history is only ${hist} days long, shorter than the ${days} you asked for. A store marked “Never” may simply have been in no plan since ${fmtDay(m.first_plan)}.`);
    } else warn.push('There are no saved day plans yet, so every store shows as “Never”.');
    if (m.unrecognized > 0) warn.push(`${m.unrecognized} ${m.unrecognized === 1 ? 'line' : 'lines'} in plans of the last ${days} days could not be matched to any store, so they do not count for any store. Fix them on the Daily plan page.`);
    $('sv-warn').innerHTML = warn.map(w => `<p>${esc(w)}</p>`).join(''); $('sv-warn').hidden = !warn.length;

    $('sv-body').innerHTML = shown.map(r => `<tr>
      <td><span class="nm">${esc(r.name)}</span>${HIDE_TYPES.has(r.type) ? `<span class="ty">${esc(r.type)}</span>` : ''}<button type="button" class="sv-act" data-id="${esc(r.id)}" title="Take this store out of the active stops (asks first, nothing is deleted)">Deactivate</button></td>
      <td>${r.routes.length ? r.routes.map(chip).join('') : '<span class="noroute">no route</span>'}</td>
      <td>${r.last_plan ? esc(fmtDay(r.last_plan)) : '<span class="never">Never</span>'}</td>
      <td class="num">${r.days == null ? '—' : r.days}</td>
      <td class="num">${r.plan_days}</td></tr>`).join('');
    $('sv-tbl').hidden = !shown.length;
    $('sv-none').hidden = !!shown.length;
    $('sv-none').textContent = data.rows.length ? 'No stores match these filters.' : `Every active store was in a plan in the last ${days} days. ✓`;
  }

  // ── Dar de baja una tienda (pide confirmación; no borra nada) ──
  let offId = null;
  function askOff(id) {
    const r = data && data.rows.find(x => x.id === id); if (!r) return;
    offId = id;
    $('off-msg').innerHTML = `Deactivate <b>${esc(r.name)}</b>${r.routes.length ? ' (' + r.routes.map(x => 'R' + esc(x)).join(', ') + ')' : ''}? ` + (r.last_plan ? `Its last plan was ${esc(fmtDay(r.last_plan))}.` : 'It has never been in the saved plans.');
    $('off-reason').value = ''; $('off-ok').disabled = false; $('off-ok').textContent = 'Deactivate';
    $('dlg-off').showModal(); $('off-cancel').focus();
  }
  async function doOff() {
    const id = offId, r = data && data.rows.find(x => x.id === id); if (!r) return $('dlg-off').close();
    $('off-ok').disabled = true; $('off-ok').textContent = 'Deactivating…';
    try {
      const changed = await BV.data.deactivateStop(id, $('off-reason').value);
      $('dlg-off').close();
      if (!changed) { toast(`${r.name} was not changed: it is already inactive or your user cannot edit stores.`, 'err'); return; }
      data.rows = data.rows.filter(x => x.id !== id); fillRoutes(); render();
      toast(`${r.name} deactivated`);
    } catch (e) {
      $('off-ok').disabled = false; $('off-ok').textContent = 'Deactivate';
      toast(/fetch|network|load failed/i.test(String(e.message || e)) ? 'No connection. The store was not deactivated.' : 'The store was not deactivated: ' + (e.message || e), 'err');
    }
  }

  async function copyList() {
    if (!shown.length) return toast('Nothing to copy.', 'err');
    const cell = s => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
    const lines = [['Store', 'Routes', 'Last in a plan', 'Days ago', 'Days in plans'].join('\t')].concat(
      shown.map(r => [r.name, r.routes.map(x => 'R' + x).join(' '), r.last_plan ? fmtDay(r.last_plan) : 'Never', r.days == null ? '' : r.days, r.plan_days].map(cell).join('\t')));
    const ok = await BV.fmt.copy(lines.join('\n'));
    toast(ok ? `Copied ${shown.length} ${shown.length === 1 ? 'store' : 'stores'}` : 'Could not copy', ok ? '' : 'err');
  }

  function wire() {
    $('sv-n').addEventListener('change', load);
    $('sv-n').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); load(); } });
    $('sv-q').addEventListener('input', render);
    $('sv-route').addEventListener('change', render);
    $('sv-all').addEventListener('change', render);
    $('sv-copy').addEventListener('click', copyList);
    $('sv-refresh').addEventListener('click', load);
    $('sv-body').addEventListener('click', e => { const b = e.target.closest('.sv-act'); if (b) askOff(b.dataset.id); });
    $('off-cancel').addEventListener('click', () => $('dlg-off').close());
    $('off-ok').addEventListener('click', doOff);
    $('off-reason').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doOff(); } });
  }

  (async function start() {
    if (!(await BV.auth.session())) { BV.auth.toLogin(); return; }
    $('sv').hidden = false; wire(); await load();
  })();
})();
