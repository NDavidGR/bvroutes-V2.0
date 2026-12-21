/* Cliente de Supabase + inicio de sesión */
(function () {
  const C = window.BV_CONFIG;
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
  window.BV = window.BV || {};
  BV.sb = sb;
  BV.auth = {
    async session() { const { data } = await sb.auth.getSession(); return data.session; },
    async login(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async logout() { await sb.auth.signOut(); },
    // Sin sesión, las demás páginas mandan al inicio de sesión (index.html) y, al entrar, se vuelve a la página que se abrió.
    toLogin() { const page = location.pathname.split('/').pop() || 'index.html'; location.href = 'index.html?next=' + encodeURIComponent(page + location.search); },
    // Página a la que volver tras iniciar sesión; solo páginas .html de este mismo sitio.
    next() { const n = new URLSearchParams(location.search).get('next'); return n && /^[a-z]+\.html(\?[A-Za-z0-9=&%._-]*)?$/.test(n) && !/^index\.html/.test(n) ? n : null; }
  };
})();
