// Service worker: instalação do app, uso em campo sem sinal e notificações push.
// As APIs nunca são armazenadas aqui; os últimos dados ficam no aparelho pela própria tela.
const CACHE = 'visitas-v4';
const PAGES = 'visitas-pages';
const STATIC = ['/offline', '/icons/icon-192.png', '/icons/icon-512.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(STATIC)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Telas que o funcionário usa em campo e que devem abrir mesmo sem sinal
const FIELD_PAGE = /^\/(minha-agenda|visitas(\/[^/]+)?|agenda|notificacoes)\/?$/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Arquivos estáticos do Next: cache primeiro (nomes com hash, nunca mudam)
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })));
    return;
  }
  // Páginas: rede primeiro; sem sinal, a última versão salva ou a página offline
  if (req.mode === 'navigate') {
    const field = FIELD_PAGE.test(url.pathname);
    e.respondWith(
      fetch(req).then((res) => {
        if (field && res.ok && !res.redirected) { const copy = res.clone(); caches.open(PAGES).then((c) => c.put(url.pathname, copy)); }
        return res;
      }).catch(async () => {
        const c = await caches.open(PAGES);
        return (await c.match(url.pathname)) || (url.pathname.startsWith('/visitas/') && (await c.match('/visitas'))) || (await c.match('/minha-agenda')) || caches.match('/offline');
      }),
    );
  }
});

// ---- Notificações push ----
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Agenda de Visitas', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Agenda de Visitas', {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: d.tag,
    data: { url: d.url || '/notificacoes' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '/notificacoes', location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(location.origin) && 'focus' in c) { c.navigate(target); return c.focus(); }
    return self.clients.openWindow(target);
  }));
});
