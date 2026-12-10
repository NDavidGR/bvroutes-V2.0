/* Capa "Cierres G20" del Mapa del día (cumbre en Trump National Doral, 14-15 dic 2026; cierres del 10 al 16).
   Temporal: los datos van aquí fijos (no en la base) y se borran después del 16. El trazado es APROXIMADO: cada tramo se ubica
   buscando sus intersecciones con el Geocoder de Google (se guardan en el navegador); si una no se encuentra, ese tramo no se dibuja.
   Fuente única: Miami-Dade (miamidade.gov/g20), texto pegado el 10 dic 2026. Los cierres cambian con poco aviso. */
(function () {
  const RED = '#e53935', GREY = '#8a8d93', NEAR_M = 350;
  const DOR = ', Doral, FL';
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
  const X = (st, av) => `NW ${ord(st)} St & NW ${ord(av)} Ave` + DOR;      // intersección "NW 41st St & NW 79th Ave, Doral, FL"

  // type: 'line' (cierre de calle) | 'area' (zona controlada) | 'pt' (punto). pts: direcciones a ubicar.
  const ITEMS = [
    // --- Doral: cierres iniciales (10 al 16 dic) ---
    { id: 'c36', type: 'line', name: 'NW 36 St', detail: 'Fully closed between NW 79 Ave and NW 97 Ave. Alternate routes: NW 12 St, NW 25 St, NW 74 St.', from: '2026-12-10', to: '2026-12-16', when: 'all day · Dec 10–16', pts: [X(36, 79), X(36, 97)] },
    { id: 'c41', type: 'line', name: 'NW 41 St', detail: 'Fully closed between NW 79 Ave and NW 97 Ave. Alternate routes: NW 12 St, NW 25 St, NW 74 St.', from: '2026-12-10', to: '2026-12-16', when: 'all day · Dec 10–16', pts: [X(41, 79), X(41, 97)] },
    { id: 'c87', type: 'line', name: 'NW 87 Ave', detail: 'Fully closed between NW 33 St and NW 58 St. Alternate routes: NW 72 Ave, NW 79 Ave.', from: '2026-12-10', to: '2026-12-16', when: 'all day · Dec 10–16', pts: [X(33, 87), X(58, 87)] },
    // --- Doral: cierres ampliados (14 y 15 dic) ---
    { id: 'm36', type: 'line', name: 'NW 36 St to the Turnpike', detail: 'Fully closed between NW 79 Ave and the Turnpike / NW 117 Ave. Alternate routes: NW 12 St, NW 25 St, NW 74 St.', from: '2026-12-14', to: '2026-12-15', when: 'Dec 14–15 · no hours published', pts: [X(36, 79), X(36, 117)] },
    { id: 'm41', type: 'line', name: 'NW 41 St to the Turnpike', detail: 'Fully closed between NW 79 Ave and the Turnpike / NW 117 Ave. Alternate routes: NW 12 St, NW 25 St, NW 74 St.', from: '2026-12-14', to: '2026-12-15', when: 'Dec 14–15 · no hours published', pts: [X(41, 79), X(41, 117)] },
    { id: 'pal', type: 'pt', tag: 'PAL', name: 'Palmetto Expressway (SR 826) exit ramps to NW 36 St', detail: 'Northbound and southbound exit ramps to NW 36 St closed from 6 AM to 10 PM. Alternate exits: NW 25 St and NW 58 St. Approximate location.', from: '2026-12-14', to: '2026-12-15', when: 'Dec 14–15 · 6 AM to 10 PM', pts: ['NW 36th St & Palmetto Expressway, Miami, FL'] },
    { id: 'demo', type: 'pt', tag: 'MANIF', name: 'Designated demonstration area', detail: '6200 NW 87 Ave, west side, between NW 58 St and NW 61 St. The county says "during the summit"; it gives no exact dates.', from: '2026-12-14', to: '2026-12-15', when: 'during the summit (Dec 14–15)', pts: ['6200 NW 87th Ave, Doral, FL'] },
    { id: 'tpk', type: 'path', noHit: true, name: "Florida's Turnpike (SR 836 to Southern Blvd, ~70 mi)", detail: 'Monday Dec 14: about 4 hours closed in each direction, northbound from ~3 PM and southbound from ~9 PM. No unauthorized vehicles allowed on until law enforcement clears it.', from: '2026-12-14', to: '2026-12-14', when: 'Mon Dec 14 · northbound from ~3 PM · southbound from ~9 PM',
      pts: ["Florida's Tpke, Sweetwater, FL", 'Southern Blvd & Jog Rd, West Palm Beach, FL'], exitRe: /\b97\b/ },    // origen: la Turnpike junto a la SR 836; destino: Southern Blvd; se corta el trazo en la salida 97
    { id: 'venue', type: 'pt', tag: '★', name: 'Trump National Doral (summit venue)', detail: 'Summit venue, Dec 14–15.', from: '2026-12-14', to: '2026-12-15', when: 'Dec 14–15', pts: ['Trump National Doral Miami, 4400 NW 87th Ave, Doral, FL'] },
    // --- Downtown Miami ---
    { id: 'i95', type: 'pt', tag: 'I-95', name: 'I-95 ramps toward Downtown / Miami Ave / Biscayne Blvd', detail: 'Temporary closure with intermittent ramp restrictions due to the SE 3rd Street closure; access resumes after each restriction is lifted. Approximate location.', from: '2026-12-08', to: '2026-12-15', when: 'Dec 8–15', pts: ['I-95 & SE 3rd St, Miami, FL'] },
    { id: 'se3s', type: 'line', name: 'SE 3 St', detail: 'Full closure from SE 2 Ave to Biscayne Blvd.', from: '2026-12-12', to: '2026-12-15', when: 'all day · Dec 12–15', pts: ['SE 3rd St & SE 2nd Ave, Miami, FL', 'SE 3rd St & Biscayne Blvd, Miami, FL'] },
    { id: 'se3a', type: 'line', name: 'SE 3 Ave', detail: 'Full closure from Biscayne Blvd Way to SE 2 St.', from: '2026-12-12', to: '2026-12-15', when: 'all day · Dec 12–15', pts: ['SE 3rd Ave & Biscayne Blvd Way, Miami, FL', 'SE 3rd Ave & SE 2nd St, Miami, FL'] },
    // --- Coconut Grove ---
    { id: 'cg', type: 'line', name: 'South Miami Ave (Coconut Grove)', detail: 'Reduced to one lane between SW 32 Rd and Mercy Way from 8 PM on Dec 13 until ~11:59 PM on Dec 14. Full closure Monday Dec 14, 10 AM to 3 PM.', from: '2026-12-13', to: '2026-12-14', when: 'one lane from 8 PM Dec 13 · full closure Mon Dec 14, 10 AM to 3 PM', pts: ['S Miami Ave & SW 32nd Rd, Miami, FL', 'S Miami Ave & Mercy Way, Miami, FL'] },
    // --- todo el condado ---
    { id: 'mor', type: 'info', name: 'County construction moratorium (DTPW)', detail: 'Bans construction work and staging in the right-of-way of county-maintained roads. The text adds that deliveries and concrete pours are also prohibited "within the moratorium area".', from: '2026-12-14', to: '2026-12-15', when: 'Mon Dec 14, 12:01 AM, to Tue Dec 15, 11:59 PM', pts: [] }
  ];
  const NOTE = 'Single source: the Miami-Dade County page (miamidade.gov/g20), which says its list is not exhaustive and may change with limited notice. Drawn approximately: each stretch is placed from the intersections the county gives. The Turnpike is traced by Google (driving route from SR 836 to the Southern Blvd exit 97) and is not used to flag stops. The county does not publish restricted-zone boundaries or hours for Dec 14–15 on NW 36/41 St; it recommends coordinating deliveries in advance and scheduling them outside the summit period, and warns that delivery vehicles may be redirected to alternate locations.';
  const CACHE_KEY = 'bvG20geo_v1';
  const BOX = { s: 25.70, n: 25.95, w: -80.48, e: -80.12 };   // Doral, Coconut Grove y Downtown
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
    if (it.type === 'line') { let d = Infinity; for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, distToSegM(p, pts[i], pts[i + 1])); return d <= NEAR_M ? `${Math.round(d / 10) * 10} m away` : null; }   // pts puede ser el trazo por calles (varios puntos)
    if (it.type === 'area') { if (inPoly(p, pts)) return 'inside'; let d = Infinity; for (let i = 0; i < pts.length; i++) d = Math.min(d, distToSegM(p, pts[i], pts[(i + 1) % pts.length])); return d <= NEAR_M ? `${Math.round(d / 10) * 10} m away` : null; }
    return null;
  }
  window.__BVG20_TEST = { ord, X, ITEMS, activeOn, distToSegM, inPoly, touches };

  // ---------- Google ----------
  let ctx = null, resolved = null, resolving = null, shapes = new Map(), info = null, failed = [];
  const ROAD_KEY = 'bvG20road_v3', roads = new Map(); let roadDenied = false, roadErr = '', routesLib = null;
  const cache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch (e) { return {}; } };
  const saveCache = c => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) { /* sin almacenamiento */ } };
  const inBox = (p, a) => { const b = PATHADDR.has(a) ? WIDE : BOX; return p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e; };

  const lenM = L => { let d = 0; for (let i = 0; i < L.length - 1; i++) { const a = metersXY(L[i + 1], L[i]); d += Math.hypot(a.x, a.y); } return d; };
  const roadCache = () => { try { return JSON.parse(localStorage.getItem(ROAD_KEY) || '{}'); } catch (e) { return {}; } };
  // Google a veces rechaza una consulta suelta mientras se aplica el cambio de permisos de la llave: se reintenta antes de rendirse.
  const pause = ms => new Promise(r => setTimeout(r, ms));
  async function retry(fn) {
    for (let n = 0; n < 3; n++) {
      roadErr = '';
      const r = await fn();
      if (r || !/permission|denied|403|not enabled|not authorized|api key/i.test(roadErr)) return r;
      if (n < 2) await pause(1500);
    }
    roadDenied = true; return null;       // rechazada las 3 veces: no se insiste con los demás
  }
  // Pega un tramo a la calle: pide a Google (Routes API) la ruta en auto entre sus dos extremos y usa ese trazo.
  // Si Google da un rodeo largo (se fue por otra calle) o falla, devuelve null: ese tramo NO se une con una recta si es de la Turnpike.
  async function drive(a, b) {
    try {
      if (!routesLib) routesLib = await google.maps.importLibrary('routes');
      const { routes } = await routesLib.Route.computeRoutes({ origin: a, destination: b, travelMode: 'DRIVING', fields: ['path'] });
      const r = routes && routes[0]; if (!r || !r.path || r.path.length < 2) return null;
      const num = v => +(typeof v === 'function' ? v() : v).toFixed(5);
      const path = r.path.map(p => ({ lat: num(p.lat), lng: num(p.lng) }));
      return lenM(path) <= lenM([a, b]) * 1.3 + 400 ? path : null;
    } catch (e) {
      roadErr = String((e && e.message) || e).slice(0, 200);
      return null;
    }
  }
  // La Turnpike: Google traza la ruta en auto desde la Turnpike (junto a la SR 836) hasta Southern Blvd y se corta en la salida 97.
  // Solo se acepta si casi todo el recorrido va por "Florida's Tpke" (según las instrucciones paso a paso de Google) y mide lo que debe (~113 km / 70 mi).
  async function driveTurnpike(a, b, exitRe) {
    try {
      if (!routesLib) routesLib = await google.maps.importLibrary('routes');
      const { routes } = await routesLib.Route.computeRoutes({ origin: a, destination: b, travelMode: 'DRIVING', fields: ['path', 'legs', 'distanceMeters'] });
      const rt = routes && routes[0]; if (!rt || !rt.path || !rt.legs || !rt.legs[0] || !rt.legs[0].steps) return null;
      let cum = 0, tpk = 0, cut = null;
      for (const st of rt.legs[0].steps) {
        const txt = String(st.instructions || ''), d = st.distanceMeters || 0;
        if (cut == null && cum > 0 && exitRe.test(txt)) { cut = cum; break; }
        cum += d; if (/Tpke|Turnpike/i.test(txt)) tpk += d;
      }
      if (cut == null || tpk < cut * 0.95 || cut < 105000 || cut > 120000) return null;
      const num = v => +(typeof v === 'function' ? v() : v).toFixed(5);
      const path = rt.path.map(p => ({ lat: num(p.lat), lng: num(p.lng) })), total = lenM(path), want = total * (cut / (rt.distanceMeters || cut));
      const out = [path[0]]; let acc = 0;
      for (let i = 1; i < path.length; i++) { const seg = lenM([path[i - 1], path[i]]); if (acc + seg >= want) { const t = seg ? (want - acc) / seg : 0; out.push({ lat: +(path[i - 1].lat + (path[i].lat - path[i - 1].lat) * t).toFixed(5), lng: +(path[i - 1].lng + (path[i].lng - path[i - 1].lng) * t).toFixed(5) }); break; } acc += seg; out.push(path[i]); }
      return out.length >= 2 ? out : null;
    } catch (e) {
      roadErr = String((e && e.message) || e).slice(0, 200);
      return null;
    }
  }
  async function resolveRoads() {
    const c = roadCache(); let dirty = false; roads.clear();
    for (const it of ITEMS) {
      if (it.type !== 'line' && it.type !== 'path') continue;
      const p = it.pts.map(a => resolved.get(a)).filter(Boolean), segs = [], want = it.type === 'path' ? 1 : it.pts.length - 1;
      if (p.length < 2) continue;
      if (it.type === 'path') {
        const k = 'tpk|' + p.map(q => q.lat.toFixed(4) + ',' + q.lng.toFixed(4)).join('|');
        let path = c[k];
        if (!path && !roadDenied) { path = await retry(() => driveTurnpike(p[0], p[1], it.exitRe)); if (path) { c[k] = path; dirty = true; } }
        if (path) segs.push(path);
      } else for (let i = 0; i < p.length - 1; i++) {
        const k = [p[i], p[i + 1]].map(q => q.lat.toFixed(4) + ',' + q.lng.toFixed(4)).join('|');
        let path = c[k];
        if (!path && !roadDenied) { path = await retry(() => drive(p[i], p[i + 1])); if (path) { c[k] = path; dirty = true; } }
        if (path) segs.push(path);
      }
      if (segs.length) roads.set(it.id, { segs, want });
    }
    if (dirty) { try { localStorage.setItem(ROAD_KEY, JSON.stringify(c)); } catch (e) { /* sin almacenamiento */ } }
  }
  const snapped = it => { const r = roads.get(it.id); return !!r && r.segs.length === r.want; };
  // grupo de trazos que se comporta como uno solo (la Turnpike son varios segmentos)
  const group = list => ({ setMap(m) { list.forEach(x => x.setMap(m)); }, setOptions(o) { list.forEach(x => x.setOptions(o)); }, addListener(ev, fn) { list.forEach(x => x.addListener(ev, fn)); } });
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
      resolved = out; await resolveRoads(); return out;
    })();
    return resolving;
  }
  const ptsOf = it => { if (!resolved) return null; const p = it.pts.map(a => resolved.get(a)); if (it.type === 'path') { const q = p.filter(Boolean); return q.length >= 2 ? q : null; } return p.every(Boolean) ? p : null; };

  function ensureShapes() {
    if (!ctx || !resolved || shapes.size) return;
    if (!info) info = new google.maps.InfoWindow();
    ITEMS.forEach(it => {
      if (it.type === 'info') return;
      const pts = it.type === 'path' ? (roads.has(it.id) ? [] : null) : ptsOf(it); if (!pts) return;
      let sh, anchor;
      const text = `<div class="iw"><small>${esc(it.when)}</small><b>${esc(it.name)}</b><div style="margin-top:4px;max-width:260px">${esc(it.detail)}</div></div>`;
      if (it.type === 'line' || it.type === 'path') {
        const segs = roads.has(it.id) ? roads.get(it.id).segs : [pts], weight = it.type === 'path' ? 5 : 6;
        sh = group(segs.map(path => new google.maps.Polyline({ path, strokeColor: RED, strokeOpacity: 0.9, strokeWeight: weight, zIndex: it.type === 'path' ? 4 : 5 })));
        const big = segs[Math.floor(segs.length / 2)]; anchor = big[Math.floor(big.length / 2)];
      }
      else if (it.type === 'area') { sh = new google.maps.Polygon({ paths: pts, strokeColor: RED, strokeOpacity: 0.9, strokeWeight: 2, fillColor: RED, fillOpacity: 0.12, zIndex: 2 }); anchor = pts[0]; }
      else {
        const el = document.createElement('div'); el.className = 'g20pt'; el.textContent = it.tag || '•'; el.title = it.name;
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
    ITEMS.forEach(it => { if (activeOn(it, date) && (it.type === 'path' || ptsOf(it))) active.push(it); });
    const guards = active.filter(i => i.type !== 'pt' && i.type !== 'info' && !i.noHit);
    Object.keys(routes || {}).forEach(r => {
      (routes[r].plotted || []).forEach(p => {
        const why = [];
        guards.forEach(it => { const t = touches(it, (it.type === 'line' && roads.has(it.id) ? roads.get(it.id).segs[0] : null) || ptsOf(it), { lat: p.stop.lat, lng: p.stop.lng }); if (t) why.push(`${it.name} (${t})`); });
        if (why.length) { if (!hits.has(r)) hits.set(r, new Set()); hits.get(r).add(p.key); rows.push({ r, name: p.stop.name, order: p.order, why }); }
      });
    });
    if (!active.some(i => i.type !== 'pt')) return { html: '', hits };       // ese día no hay cierres: no se ocupa espacio (los de otros días siguen en gris en el mapa)
    let h = `<div class="g20-h"><b>G20 closures</b> · ${esc(date)}</div>`;
    h += '<ul class="g20-l">' + active.filter(i => i.type !== 'pt').map(i => `<li><b>${esc(i.name)}</b> · ${esc(i.when)}</li>`).join('') + '</ul>';
    if (active.some(i => i.type !== 'pt')) {
      if (!rows.length) h += '<p class="small">No stop in the plan for that day is within 350 m of a closure.</p>';
      else {
        const by = new Map(); rows.forEach(x => { if (!by.has(x.r)) by.set(x.r, []); by.get(x.r).push(x); });
        h += `<p class="small"><b>${rows.length} planned stop${rows.length !== 1 ? 's' : ''} affected</b> (highlighted on the map):</p>`;
        [...by.keys()].sort((a, b) => Number(a) - Number(b)).forEach(r => {
          h += `<div class="g20-r"><b>${esc(label(r))}</b>` + by.get(r).sort((a, b) => a.order - b.order).map(x => `<div>#${x.order} ${esc(x.name)} <span class="muted">· ${esc(x.why.join('; '))}</span></div>`).join('') + '</div>';
        });
      }
    }
    const lines = active.filter(i => i.type === 'line' || i.type === 'path'), onRoad = lines.filter(snapped).length;
    if (lines.length) h += onRoad === lines.length ? `<p class="small muted">Snapped to roads: ${onRoad} of ${lines.length} stretches.</p>`
      : `<p class="small warn">Snapped to roads: ${onRoad} of ${lines.length} stretches. ${lines.filter(i => !snapped(i)).map(i => esc(i.name) + (roads.has(i.id) ? ` (${roads.get(i.id).segs.length} of ${roads.get(i.id).want} segments)` : ' (not traced)')).join('; ')}. Streets that could not be traced are drawn as straight lines between their corners; the Turnpike is only drawn where Google traced it.${roadErr ? ' Google replied: ' + esc(roadErr) : ''}</p>`;
    if (failed.length) h += `<p class="small warn">Could not locate: ${esc([...new Set(failed)].join('; '))}. Those stretches are not drawn.</p>`;
    h += `<details class="g20-n"><summary>Notes</summary><p class="muted small">${esc(NOTE)}</p></details>`;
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
