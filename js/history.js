/* Pantalla de historial: lee la tabla `changes` (solo lectura). */
(function () {
  const C = window.BV_CONFIG;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LABEL = { edit: 'Edit', move: 'Moved', add: 'Added', remove: 'Removed', reorder: 'Reordered', set_order: 'Order saved', deactivate: 'Deactivated', reactivate: 'Reactivated' };
  const FIELD = { name: 'Name', note: 'Note', opens_at: 'Opens', tier: 'Size', fixed_position: 'Fixed pos.', lat: 'Lat', lng: 'Lng', coord_source: 'Coords source',
                  type: 'Type', plaza_key: 'Plaza', active: 'Active', deactivated_reason: 'Reason', deactivated_at: 'Deactivated on', name_key: 'Key' };
  const TIER = { large: 'Large', regular: 'Regular' };
  let rows = [], done = false, loading = false, editors = new Map();

  const chip = r => r ? `<b class="tag" style="--c:${C.ROUTE_COLORS[r] || '#888'};--t:${C.textOn(C.ROUTE_COLORS[r] || '#888888')}">R${esc(r)}</b>` : '';
  const val = (k, v) => v == null || v === '' ? '—' : k === 'opens_at' ? String(v).slice(0, 5) : k === 'tier' ? (TIER[v] || v) : k === 'fixed_position' || k === 'active' ? (v ? 'yes' : 'no') : (typeof v === 'number' ? v.toFixed(6).replace(/0+$/, '') : esc(v));

  function detail(c) {
    const pos = n => n == null ? '' : ' #' + n;
    switch (c.type) {
      case 'move': return `${chip(c.from_route)}${pos(c.from_pos)} → ${chip(c.to_route)}${pos(c.to_pos)}`;
      case 'add': return `to ${chip(c.to_route || c.route_id)}${pos(c.to_pos)}`;
      case 'remove': return `from ${chip(c.from_route || c.route_id)}${pos(c.from_pos)}`;
      case 'set_order': { const a = c.after || [], b = c.before || [], n = a.filter((id, i) => b[i] !== id).length; return `${chip(c.route_id)} ${a.length} stops, ${n} changed place${c.note ? ' · ' + esc(c.note) : ''}`; }
      case 'reorder': return `${chip(c.route_id)} position ${c.from_pos} → ${c.to_pos}`;
      default: {
        const a = c.after || {}, b = c.before || {};
        return Object.keys(a).filter(k => !['deactivated_at'].includes(k)).map(k => `<span class="diff">${esc(FIELD[k] || k)}: <s>${val(k, b[k])}</s> → <b>${val(k, a[k])}</b></span>`).join(' ');
      }
    }
  }

  function render() {
    const q = $('hist-q').value.trim().toLowerCase(), t = $('hist-type').value;
    const list = rows.filter(c => (!t || c.type === t) && (!q || ((BV.state.stops.get(c.stop_id) || {}).name || '').toLowerCase().includes(q)));
    $('hist-body').innerHTML = (list.map(c => {
      const st = BV.state.stops.get(c.stop_id), d = new Date(c.at);
      return `<div class="hrow"><time title="${esc(c.at)}">${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}<small>${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></time>
        <span class="hty hty-${esc(c.type)}">${esc(LABEL[c.type] || c.type)}</span>
        ${c.stop_id ? `<button class="lnk hstop" data-id="${esc(c.stop_id)}">${esc(st ? st.name : '(stop deleted)')}</button>` : '<span class="muted">Whole route</span>'}
        <span class="hdet">${detail(c)}${c.by ? `<span class="hby">· by ${esc(editors.get(c.by) || 'User')}</span>` : ''}</span></div>`;
    }).join('') || '<p class="muted">No changes for this filter.</p>')
      + (done ? '' : '<button id="hist-more" class="btn-ghost">Load more</button>');
    const m = $('hist-more'); if (m) m.onclick = load;
  }

  async function load() {
    if (loading) return; loading = true;
    try {
      const data = await BV.data.history({ before: rows.length ? rows[rows.length - 1].at : null });
      rows = rows.concat(data); if (data.length < 200) done = true;
      render();
    } catch (e) { $('hist-body').innerHTML = `<p class="err">Could not load the history: ${esc(e.message || e)}</p>`; }
    loading = false;
  }

  BV.history = {
    wire() {
      $('btn-hist').onclick = async () => { rows = []; done = false; $('hist-body').innerHTML = '<p class="muted">Loading…</p>'; $('dlg-hist').showModal(); editors = await BV.data.editors(); load(); };
      $('hist-close').onclick = () => $('dlg-hist').close();
      $('hist-q').addEventListener('input', render);
      $('hist-type').addEventListener('change', render);
      $('hist-body').addEventListener('click', e => {
        const b = e.target.closest('.hstop'); if (!b || !BV.state.stops.get(b.dataset.id)) return;
        $('dlg-hist').close(); BV.ui.selectStop(b.dataset.id);
      });
    }
  };
})();
