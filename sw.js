/* Guarda os arquivos do app no celular para ele abrir rápido e até sem internet.
   Os dados do estoque NÃO passam por aqui: sempre vêm do Google. */
const VERSAO = 'estoque-v3';
const ARQUIVOS = ['./', 'index.html', 'style.css', 'app.js', 'demo.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Primeiro tenta a internet (para pegar atualizações do app); se não der, usa a cópia guardada.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mesmoSite = url.origin === self.location.origin;
  const gerador = url.hostname === 'cdnjs.cloudflare.com';
  if (!mesmoSite && !gerador) return;
  e.respondWith(
    fetch(req).then((resp) => {
      if (resp.ok) { const copia = resp.clone(); caches.open(VERSAO).then((c) => c.put(req, copia)); }
      return resp;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
