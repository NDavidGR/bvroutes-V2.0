/* Capa de datos: carga paginada y operaciones. Todo el estado vive en BV.state. */
(function () {
  const sb = BV.sb;
  const PAGE = 1000; // PostgREST devuelve máx. 1000 filas por consulta: hay que paginar

  async function fetchAll(table, order) {
    let rows = [], from = 0;
    for (;;) {
      let q = sb.from(table).select('*').range(from, from + PAGE - 1);
      order.forEach(o => { q = q.order(o); });
      const { data, error } = await q;
      if (error) throw error;
      rows = rows.concat(data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    return rows;
  }

  const state = BV.state = { stops: new Map(), routes: [], members: [], depot: null };

  BV.data = {
    async load() {
      const [stops, routes, members, depot] = await Promise.all([
        fetchAll('stops', ['name', 'id']),
        fetchAll('routes', ['id']),
        fetchAll('route_stops', ['route_id', 'stop_id']),
        sb.from('depot').select('*').limit(1)
      ]);
      state.stops = new Map(stops.map(s => [s.id, s]));
      state.routes = routes.sort((a, b) => Number(a.id) - Number(b.id));
      state.members = members;
      state.depot = (depot.data && depot.data[0]) || null;
    },

    routesOf(stopId) { return state.members.filter(m => m.stop_id === stopId); },
    membersOf(routeId) {
      return state.members.filter(m => m.route_id === routeId)
        .sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9));
    },
    route(id) { return state.routes.find(r => r.id === id); },

    // Optimista: la pantalla cambia al instante; si el servidor falla, se restaura.
    async updateStop(id, patch) {
      const stop = state.stops.get(id);
      const prev = {};
      Object.keys(patch).forEach(k => { prev[k] = stop[k]; });
      Object.assign(stop, patch);
      const { error } = await sb.from('stops').update(patch).eq('id', id);
      if (error) { Object.assign(stop, prev); throw error; }
    },

    async createStop(name, routeIds, lat, lng) {
      name = name.trim().toUpperCase();
      const row = { name, name_key: name.toUpperCase().replace(/[^A-Z0-9\s]/g, '').replace(/\s+/g, ' ').trim(),
                    lat, lng, coord_source: lat == null ? null : 'manual' };
      const { data, error } = await sb.from('stops').insert(row).select().single();
      if (error) throw error;
      state.stops.set(data.id, data);
      for (const r of routeIds) await BV.data.addToRoute(data.id, r);
      return data;
    },

    // Recarga solo las membresías (las posiciones de otras paradas cambian al insertar/quitar).
    async reloadMembers() {
      state.members = await fetchAll('route_stops', ['route_id', 'stop_id']);
    },

    // pos = posición deseada (1 = al inicio); null = al final. En rutas sin orden se ignora.
    async addToRoute(stopId, routeId, pos = null, zone = null) {
      const { error } = await sb.rpc('add_stop_to_route', { p_stop: stopId, p_route: routeId, p_pos: pos, p_zone: zone });
      if (error) throw error;
      await BV.data.reloadMembers();
    },

    async removeFromRoute(stopId, routeId) {
      const { error } = await sb.rpc('remove_stop_from_route', { p_stop: stopId, p_route: routeId });
      if (error) throw error;
      await BV.data.reloadMembers();
    },

    async moveStop(stopId, fromRoute, toRoute, pos = null) {
      const { error } = await sb.rpc('move_stop', { p_stop: stopId, p_from: fromRoute, p_to: toRoute, p_pos: pos });
      if (error) throw error;
      await BV.data.reloadMembers();
    },

    async reorder(stopId, routeId, pos) {
      const { error } = await sb.rpc('reorder_stop', { p_route: routeId, p_stop: stopId, p_pos: pos });
      if (error) throw error;
      await BV.data.reloadMembers();
    },

    // Historial: los más recientes primero. before = fecha del último ya cargado, para paginar.
    async history({ before = null, limit = 200 } = {}) {
      let q = sb.from('changes').select('*').order('at', { ascending: false }).limit(limit);
      if (before) q = q.lt('at', before);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },

    async loadPlan(date, routeId) {
      const { data, error } = await sb.from('day_plans').select('*').eq('plan_date', date).eq('route_id', routeId).limit(1);
      if (error) throw error;
      return (data && data[0]) || null;
    },
    async loadPlansForDate(date) {
      const { data, error } = await sb.from('day_plans').select('*').eq('plan_date', date);
      if (error) throw error;
      return data || [];
    },
    async savePlan(row) {
      const { error } = await sb.from('day_plans').upsert(row, { onConflict: 'plan_date,route_id' });
      if (error) throw error;
    },

    // Mueve una parada del día a otra ruta (o dentro de la misma) en una sola operación (SQL 14).
    // key = 's:<stop_id>' o 'r:<texto>'; pos = posición final (1 = primera), null = al final.
    // Devuelve { event_id, routes: { <ruta>: [líneas nuevas] } } (o { noop: true, ... } si ya estaba ahí).
    async movePlanStop(date, fromRoute, toRoute, key, pos = null) {
      const { data, error } = await sb.rpc('move_plan_stop', { p_date: date, p_from: fromRoute, p_to: toRoute, p_key: key, p_pos: pos });
      if (error) throw error;
      return data;
    },

    // Quita una parada del plan del día de una ruta (SQL 16). La tienda sigue en el catálogo. Devuelve { event_id, routes: { <ruta>: [líneas que quedaron] } }.
    async removePlanStop(date, route, key) {
      const { data, error } = await sb.rpc('remove_plan_stop', { p_date: date, p_route: route, p_key: key });
      if (error) throw error;
      return data;
    },

    // Editores (id → nombre) para mostrar quién hizo cada cambio (SQL 15). Si falta ese SQL, devuelve vacío y se muestra «Usuario».
    async editors() {
      const { data, error } = await sb.from('editors').select('user_id,name');
      if (error) return new Map();
      const m = new Map((data || []).map(e => [e.user_id, e.name || '']));
      const v = await sb.from('vendors').select('user_id,name');     // vendedores (SQL 17); si falta ese SQL, se ignora
      if (!v.error) (v.data || []).forEach(e => m.set(e.user_id, e.name || ''));
      return m;
    },

    // Da de baja una parada (active = false, con motivo opcional), igual que «Deactivate stop» del panel pero sin necesitar BV.data.load().
    // La parada no se borra; queda en el Historial como «deactivate» con quién lo hizo. Devuelve true si cambió la fila (false: ya estaba inactiva o no tienes permiso).
    async deactivateStop(id, reason) {
      const { data, error } = await sb.from('stops')
        .update({ active: false, deactivated_at: new Date().toISOString(), deactivated_reason: (reason || '').trim() || null })
        .eq('id', id).eq('active', true).select('id');
      if (error) throw error;
      return (data || []).length === 1;
    },

    // Tiendas activas que no entraron en ningún plan del día en los últimos `days` días (SQL 18). Solo editores.
    // Devuelve { meta: { today, days, first_plan, last_plan, plan_days, unrecognized }, rows: [{ id, name, type, routes, last_plan, days, plan_days }] }.
    async stopsNotVisited(days) {
      const { data, error } = await sb.rpc('stops_not_visited', { p_days: days });
      if (error) throw error;
      return data;
    },

    // ── Horarios de apertura que ponen los vendedores (SQL 17) ──
    // Rutas con cuántas tiendas tienen y a cuántas les falta la hora: [{ id, name, destination, color, total, pending }]
    async vendorRoutes() {
      const { data, error } = await sb.rpc('vendor_routes');
      if (error) throw error;
      return data || [];
    },
    // Tiendas de una ruta: [{ id, name, opens_at: 'HH:MM' | null, set_by, set_at }]
    async vendorStops(route) {
      const { data, error } = await sb.rpc('vendor_stops', { p_route: route });
      if (error) throw error;
      return data || [];
    },
    // Pone la hora de apertura (formato 'HH:MM') si la tienda no tiene ninguna. Después queda cerrada para los vendedores.
    async vendorSetHour(stopId, time) {
      const { data, error } = await sb.rpc('vendor_set_hour', { p_stop: stopId, p_time: time });
      if (error) throw error;
      return data;
    },
    // Movimientos de paradas de un día (SQL 14), el más reciente primero.
    async movesForDate(date) {
      const { data, error } = await sb.from('day_plan_moves').select('*').eq('plan_date', date).order('at', { ascending: false });
      if (error) throw error;
      return data || [];
    },

    // Guarda el orden completo de una ruta (SQL 07). Lo que no venga en la lista queda al final.
    async setRouteOrder(routeId, ids, note = null) {
      const { error } = await sb.rpc('set_route_order', { p_route: routeId, p_order: ids, p_note: note });
      if (error) throw error;
      await BV.data.reloadMembers();
    },
    // Últimos guardados de orden de una ruta (para restaurar).
    async orderSaves(routeId, limit = 10) {
      const { data, error } = await sb.from('changes').select('id,at,before,after,note').eq('type', 'set_order').eq('route_id', routeId).order('at', { ascending: false }).limit(limit);
      if (error) throw error;
      return data || [];
    },

    // Agrega la parada a la ruta justo después de la parada más cercana. Devuelve esa vecina (o null).
    async addAfterNearest(stopId, routeId, lat, lng) {
      const a = (BV.data.route(routeId).ordered && lat != null) ? BV.data.nearest(routeId, lat, lng, stopId, 1)[0] || null : null;
      await BV.data.addToRoute(stopId, routeId, a ? a.position + 1 : null);
      return a;
    },

    // Paradas de una ruta ordenadas por cercanía a un punto (millas).
    nearest(routeId, lat, lng, excludeId, n = 4) {
      if (lat == null || lng == null) return [];
      const R = 3958.8, rad = x => x * Math.PI / 180;
      return BV.data.membersOf(routeId).filter(m => m.stop_id !== excludeId).map(m => {
        const st = state.stops.get(m.stop_id);
        if (!st || st.lat == null || !st.active) return null;
        const dLat = rad(st.lat - lat), dLng = rad(st.lng - lng);
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(st.lat)) * Math.sin(dLng / 2) ** 2;
        return { stop: st, position: m.position, miles: 2 * R * Math.asin(Math.sqrt(h)) };
      }).filter(Boolean).sort((a, b) => a.miles - b.miles).slice(0, n);
    },

    async setZone(stopId, routeId, zone) {
      const { error } = await sb.from('route_stops').update({ zone }).eq('stop_id', stopId).eq('route_id', routeId);
      if (error) throw error;
      const m = state.members.find(x => x.stop_id === stopId && x.route_id === routeId);
      if (m) m.zone = zone;
    }
  };
})();
