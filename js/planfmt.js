/* Texto de las paradas del día tal como se copia al Excel. Lo usan el Mapa del día y el Tablero.
   Una parada por línea: NOMBRE EN MAYÚSCULAS (+ " / COLA" si la línea la trae); si no está reconocida, el texto tal como se escribió.
   Es el mismo formato del botón «Copiar» del Output del Plan del día. */
(function () {
  const tailOf = raw => { const i = String(raw || '').indexOf('/'); return i < 0 ? '' : String(raw).slice(i + 1).trim().toUpperCase(); };
  const keyOf = l => l.stop_id ? 's:' + l.stop_id : 'r:' + l.raw;
  const lineText = l => {
    const s = l.stop_id && BV.state.stops.get(l.stop_id);
    return s ? s.name.toUpperCase() + (tailOf(l.raw) ? ' / ' + tailOf(l.raw) : '') : String(l.raw ?? '');
  };
  // Una ruta = una columna de texto (pega directo en la hoja de esa ruta).
  const column = lines => (lines || []).map(lineText).join('\n');
  // Varias rutas = una columna por ruta, separadas por tabulador (pega directo como la hoja ROUTE). Sin encabezados.
  const cell = t => /["\t\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  const grid = cols => {
    const n = Math.max(0, ...cols.map(c => c.length));
    const rows = [];
    for (let i = 0; i < n; i++) rows.push(cols.map(c => c[i] ? cell(lineText(c[i])) : '').join('\t'));
    return rows.join('\n');
  };
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      try {
        const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
        document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
      } catch (e2) { return false; }
    }
  }
  window.BV = window.BV || {};
  BV.fmt = { tailOf, keyOf, lineText, column, grid, copy };
})();
