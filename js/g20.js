/* Capa "Cierres G20" del Mapa del día (cumbre en Trump National Doral, 14-15 dic 2026; cierres del 10 al 16).
   Temporal: los datos van aquí fijos (no en la base) y se borran después del 16. El trazado es APROXIMADO: cada tramo se ubica
   buscando sus intersecciones con el Geocoder de Google (se guardan en el navegador); si una no se encuentra, ese tramo no se dibuja.
   Fuentes: Miami-Dade (miamidade.gov/g20), FDOT, Ciudad de Doral, NBC6/WSVN/Telemundo 51 (9-10 dic 2026). Los cierres cambian con poco aviso. */
(function () {
  const RED = '#e53935', GREY = '#8a8d93', NEAR_M = 350;
  const DOR = ', Doral, FL';
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
  const X = (st, av) => `NW ${ord(st)} St & NW ${ord(av)} Ave` + DOR;      // intersección "NW 41st St & NW 79th Ave, Doral, FL"

  // Cruces de la Turnpike de sur a norte (SR 836 -> Southern Blvd). Se unen con rectas: es solo una guía, no el trazado real.
  const TPK = ["Florida's Turnpike & Dolphin Expressway, Miami", "Florida's Turnpike & NW 41st St, Doral", "Florida's Turnpike & Okeechobee Rd, Hialeah Gardens", 'Florida\'s Turnpike & Miami Gardens Dr, Miami Gardens', "Florida's Turnpike & Miramar Pkwy, Miramar", "Florida's Turnpike & Sunrise Blvd, Sunrise", "Florida's Turnpike & Sample Rd, Coral Springs", "Florida's Turnpike & Atlantic Blvd, Coconut Creek", "Florida's Turnpike & Glades Rd, Boca Raton", "Florida's Turnpike & Boynton Beach Blvd, Boynton Beach", "Florida's Turnpike & Lake Worth Rd, Lake Worth", "Florida's Turnpike & Southern Blvd, West Palm Beach"];
  // type: 'line' (cierre de calle) | 'area' (zona controlada) | 'pt' (punto). pts: direcciones a ubicar.
  const ITEMS = [
    { id: 'c36', type: 'line', name: 'NW 36 St', detail: 'Cerrada entre NW 79 Ave y NW 97 Ave', from: '2026-12-10', to: '2026-12-16', when: 'todo el día · 10 al 16 dic', pts: [X(36, 79), X(36, 97)] },
    { id: 'c41', type: 'line', name: 'NW 41 St', detail: 'Cerrada entre NW 79 Ave y NW 97 Ave', from: '2026-12-10', to: '2026-12-16', when: 'todo el día · 10 al 16 dic', pts: [X(41, 79), X(41, 97)] },
    { id: 'c87', type: 'line', name: 'NW 87 Ave', detail: 'Cerrada entre NW 33 St y NW 58 St', from: '2026-12-10', to: '2026-12-16', when: 'todo el día · 10 al 16 dic', pts: [X(33, 87), X(58, 87)] },
    { id: 'm36', type: 'line', name: 'NW 36 St hasta la Turnpike', detail: 'Cierre total entre NW 87 Ave y la Turnpike (aprox. NW 117 Ave)', from: '2026-12-14', to: '2026-12-14', when: 'lunes 14 · 3:00 a 6:30 PM', pts: [X(36, 87), X(36, 117)] },
    { id: 'm41', type: 'line', name: 'NW 41 St hasta la Turnpike', detail: 'Cierre total entre NW 87 Ave y la Turnpike (aprox. NW 117 Ave)', from: '2026-12-14', to: '2026-12-14', when: 'lunes 14 · 3:00 a 6:30 PM', pts: [X(41, 87), X(41, 117)] },
    { id: 'ring', type: 'area', name: 'Zona de control estricto (aprox.)', detail: 'Alrededor de NW 41 St (NW 84 a 94 Ave) y NW 87 Ave (NW 33 a 58 St). Solo entra quien vive o trabaja ahí o tiene necesidad autorizada; camiones comerciales: primero a inspección en Doral Central Park.', from: '2026-12-12', to: '2026-12-16', when: 'controles desde el sáb 12, 8 AM · hasta el 16',
      pts: [X(33, 84), X(33, 94), X(58, 94), X(58, 84)] },
    { id: 'tpk', type: 'path', noHit: true, name: "Florida's Turnpike (SR 836 a Southern Blvd, ~70 mi)", detail: 'Lunes 14, cierre por sentido de unas 4 horas: hacia el norte ~3 a 7 PM (también se bloquean sus entradas) y hacia el sur ~9 PM a 1 AM del martes 15. La SR 836 es el límite sur; no se anunció cerrada.', from: '2026-12-14', to: '2026-12-14', when: 'lunes 14 · norte 3 a 7 PM · sur 9 PM a 1 AM',
      pts: TPK.map(a => a + ', FL') },
    { id: 'insp', type: 'pt', name: 'Sitio de inspección (Doral Central Park)', detail: 'Los camiones comerciales que deban entrar a la zona se presentan aquí; los inspeccionan y los escoltan. La ciudad no publicó el horario.', from: '2026-12-11', to: '2026-12-16', when: '11 al 16 dic', pts: ['Doral Central Park, 3000 NW 87th Ave, Doral, FL'] },
    { id: 'venue', type: 'pt', name: 'Trump National Doral (cumbre)', detail: 'Sede de la cumbre, 14 y 15 dic.', from: '2026-12-14', to: '2026-12-15', when: '14 y 15 dic', pts: ['Trump National Doral Miami, 4400 NW 87th Ave, Doral, FL'] }
  ];
  const NOTE = 'Trazado aproximado. El anillo exterior (Policía de Doral) no tiene límites publicados y no se dibuja. La Turnpike (lunes 14, SR 836 a Southern Blvd) se muestra uniendo con rectas sus cruces principales: es solo una guía de dónde está el cierre, no el trazado exacto, y no se usa para marcar paradas.';
  const CACHE_KEY = 'bvG20geo_v1';
  const BOX = { s: 25.70, n: 25.95, w: -80.48, e: -80.20 };
  const WIDE = { s: 25.60, n: 26.80, w: -80.60, e: -79.95 };               // para la Turnpike (de Miami a West Palm Beach)
  const PATHADDR = new Set(ITEMS.filter(i => i.type === 'path').flatMap(i => i.pts));               // si Google devuelve algo fuera de aquí, no es Doral: se descarta

  // ---------- geometría (pura, se prueba aparte) ----------
  const activeOn = (it, date) => date >= it.from && date <= it.to;
  function metersXY(p, ref) { const k = Math.PI / 180, R = 6371000; return { x: (p.lng - ref.lng) * k * R * Math.cos(ref.lat * k), y: (p.lat - ref.lat) * k * R }; }
  function distToSegM(p, a, b) {
    const P = metersXY(p, a), B = metersXY(b, a), l2 = B.x * B.x + B.y * B.y;
    let t = l2 ? (P.x * B.x + P.y * B.y) / l2 : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(P.x - t * B.x, P.y - t * B.y);
  }
  function inPoly(p, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      if (((poly[i].lat > p.lat) !== (poly[j].lat > p.lat)) && (p.lng < (poly[j].lng - poly[i].lng) * (p.lat - poly[i].lat) / (poly[j].lat - poly[i].lat) + poly[i].lng)) c = !c;
    }
    return c;
  }
  // ¿Cómo toca esta parada al elemento? 'dentro' | 'a N m' | null
  function touches(it, pts, p) {
    if (it.type === 'line') { const d = distToSegM(p, pts[0], pts[1]); return d <= NEAR_M ? `a ${Math.round(d / 10) * 10} m` : null; }
    if (it.type === 'area') { if (inPoly(p, pts)) return 'dentro'; let d = Infinity; for (let i = 0; i < pts.length; i++) d = Math.min(d, distToSegM(p, pts[i], pts[(i + 1) % pts.length])); return d <= NEAR_M ? `a ${Math.round(d / 10) * 10} m` : null; }
    return null;
  }
  window.__BVG20_TEST = { ord, X, ITEMS, activeOn, distToSegM, inPoly, touches };

  // ---------- Google ----------
  let ctx = null, resolved = null, resolving = null, shapes = new Map(), info = null, failed = [];
  const cache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch (e) { return {}; } };
  const saveCache = c => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) { /* sin almacenamiento */ } };
  const inBox = (p, a) => { const b = PATHADDR.has(a) ? WIDE : BOX; return p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e; };

  async function resolveAll() {
    if (resolved) return resolved;
    if (resolving) return resolving;
    resolving = (async () => {
      const c = cache(), addrs = [...new Set(ITEMS.flatMap(i => i.pts))], out = new Map(); failed = []; let dirty = false;
      for (const a of addrs) {
        if (c[a] && inBox(c[a], a)) { out.set(a, c[a]); continue; }
        try { const r = await ctx.geocode(a); const p = { lat: r.lat, lng: r.lng }; if (!inBox(p, a)) throw new Error('fuera de la zona'); c[a] = p; out.set(a, p); dirty = true; }
        catch (e) { failed.push(a.replace(DOR, '')); }
      }
      if (dirty) saveCache(c);
      resolved = out; return out;
    })();
    return resolving;
  }
  const ptsOf = it => { if (!resolved) return null; const p = it.pts.map(a => resolved.get(a)); if (it.type === 'path') { const q = p.filter(Boolean); return q.length >= 2 ? q : null; } return p.every(Boolean) ? p : null; };

  function ensureShapes() {
    if (!ctx || !resolved || shapes.size) return;
    if (!info) info = new google.maps.InfoWindow();
    ITEMS.forEach(it => {
      const pts = ptsOf(it); if (!pts) return;
      let sh, anchor;
      const text = `<div class="iw"><small>${esc(it.when)}</small><b>${esc(it.name)}</b><div style="margin-top:4px;max-width:260px">${esc(it.detail)}</div></div>`;
      if (it.type === 'line' || it.type === 'path') { sh = new google.maps.Polyline({ path: pts, strokeColor: RED, strokeOpacity: 0.9, strokeWeight: it.type === 'path' ? 5 : 6, zIndex: it.type === 'path' ? 4 : 5 }); const mid = pts[Math.floor(pts.length / 2)]; anchor = it.type === 'path' ? mid : { lat: (pts[0].lat + pts[1].lat) / 2, lng: (pts[0].lng + pts[1].lng) / 2 }; }
      else if (it.type === 'area') { sh = new google.maps.Polygon({ paths: pts, strokeColor: RED, strokeOpacity: 0.9, strokeWeight: 2, fillColor: RED, fillOpacity: 0.12, zIndex: 2 }); anchor = pts[0]; }
      else {
        const el = document.createElement('div'); el.className = 'g20pt'; el.textContent = it.id === 'venue' ? '★' : 'INSP'; el.title = it.name;
        sh = new google.maps.marker.AdvancedMarkerElement({ position: pts[0], content: el, zIndex: 6 }); anchor = pts[0];
      }
      const open = e => { info.setContent(text); info.setPosition((e && e.latLng) || anchor); info.open({ map: ctx.map }); };
      if (it.type === 'pt') sh.content.addEventListener('click', e => { e.stopPropagation(); open(); }); else sh.addListener('click', open);
      shapes.set(it.id, { sh, it, pts });
    });
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function paint(date, visible) {
    shapes.forEach(({ sh, it }) => {
      const act = activeOn(it, date);
      if (it.type === 'pt') { sh.map = visible ? ctx.map : null; sh.content.classList.toggle('off', !act); return; }
      sh.setMap(visible ? ctx.map : null);
      if (it.type === 'line' || it.type === 'path') sh.setOptions({ strokeColor: act ? RED : GREY, strokeOpacity: act ? 0.9 : 0.5, strokeWeight: act ? (it.type === 'path' ? 5 : 6) : 3 });
      else sh.setOptions({ strokeColor: act ? RED : GREY, strokeOpacity: act ? 0.9 : 0.5, fillColor: act ? RED : GREY, fillOpacity: act ? 0.12 : 0.04 });
    });
    if (!visible && info) info.close();
  }

  // routes: { r: { plotted:[{stop,order,key}] } }. Devuelve { html, hits: Map(route -> Set(key)) }.
  function analyze(date, routes, label) {
    const hits = new Map(), rows = [], active = [];
    ITEMS.forEach(it => { if (activeOn(it, date) && ptsOf(it)) active.push(it); });
    const guards = active.filter(i => i.type !== 'pt' && !i.noHit);
    Object.keys(routes || {}).forEach(r => {
      (routes[r].plotted || []).forEach(p => {
        const why = [];
        guards.forEach(it => { const t = touches(it, ptsOf(it), { lat: p.stop.lat, lng: p.stop.lng }); if (t) why.push(`${it.name} (${t})`); });
        if (why.length) { if (!hits.has(r)) hits.set(r, new Set()); hits.get(r).add(p.key); rows.push({ r, name: p.stop.name, order: p.order, why }); }
      });
    });
    if (!active.some(i => i.type !== 'pt')) return { html: '', hits };       // ese día no hay cierres: no se ocupa espacio (los de otros días siguen en gris en el mapa)
    let h = `<div class="g20-h"><b>Cierres G20</b> · ${esc(date)}</div>`;
    h += '<ul class="g20-l">' + active.filter(i => i.type !== 'pt').map(i => `<li><b>${esc(i.name)}</b> · ${esc(i.when)}</li>`).join('') + '</ul>';
    if (active.some(i => i.type !== 'pt')) {
      if (!rows.length) h += '<p class="small">Ninguna parada del plan de ese día queda a menos de 350 m de un cierre ni dentro de la zona.</p>';
      else {
        const by = new Map(); rows.forEach(x => { if (!by.has(x.r)) by.set(x.r, []); by.get(x.r).push(x); });
        h += `<p class="small"><b>${rows.length} parada${rows.length !== 1 ? 's' : ''} del plan afectada${rows.length !== 1 ? 's' : ''}</b> (resaltadas en el mapa):</p>`;
        [...by.keys()].sort((a, b) => Number(a) - Number(b)).forEach(r => {
          h += `<div class="g20-r"><b>${esc(label(r))}</b>` + by.get(r).sort((a, b) => a.order - b.order).map(x => `<div>#${x.order} ${esc(x.name)} <span class="muted">· ${esc(x.why.join('; '))}</span></div>`).join('') + '</div>';
        });
      }
    }
    if (failed.length) h += `<p class="small warn">No pude ubicar: ${esc([...new Set(failed)].join('; '))}. Esos tramos no se dibujan.</p>`;
    h += `<details class="g20-n"><summary>Notas</summary><p class="muted small">${esc(NOTE)}</p></details>`;
    return { html: h, hits };
  }

  window.BV_G20 = {
    attach(c) { ctx = c; },            // { map, geocode(addr) -> {lat,lng}, label(r) }
    async render(date, visible, routes) {
      if (!ctx) return { html: '', hits: new Map() };
      if (!visible) { if (resolved) paint(date, false); return { html: '', hits: new Map() }; }
      await resolveAll(); ensureShapes(); paint(date, true);
      return analyze(date, routes, ctx.label);
    }
  };
})();
