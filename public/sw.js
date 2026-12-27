/* Service Worker de Espacio de Paz
 * - Lectura bíblica offline respetuosa con datos móviles: cachea cada libro bajo demanda
 *   y precarga los 66 libros solo cuando el usuario entra a "Leer la Biblia" sin ahorro de datos.
 * - Cachea archivos de /audio/* bajo demanda cuando el usuario los reproduce (sin precarga inicial).
 * - NUNCA intercepta ni cachea rutas /api/*.
 * - Versionado limpio de caché para reemplazar archivos obsoletos en futuras actualizaciones.
 */

const SHELL_CACHE = 'edp-shell-v7';
const BIBLE_CACHE = 'edp-bible-spaonbv-v1';
const AUDIO_CACHE = 'edp-audio-v1';
const ACTIVE_CACHES = new Set([SHELL_CACHE, BIBLE_CACHE, AUDIO_CACHE]);

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/favicon-dark.png',
  '/icons/favicon-light.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/dove-mark.png',
  '/icons/dove-light-mark.png',
  '/fonts/lora-latin-400-normal.woff2',
  '/fonts/lora-latin-400-italic.woff2',
  '/fonts/lora-latin-500-normal.woff2',
  '/data/bible/books-index.json',
];

let precacheInFlight = false;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !ACTIVE_CACHES.has(key))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

async function notifyClientsBibleStatus(cachedCount, totalCount) {
  const clients = await self.clients.matchAll({ type: 'window' });
  const ready = totalCount > 0 && cachedCount >= totalCount;
  for (const client of clients) {
    client.postMessage({
      type: 'BIBLE_OFFLINE_STATUS',
      ready,
      cachedCount,
      totalCount,
    });
  }
}

async function checkBibleOfflineStatus() {
  const indexRes = await caches.match('/data/bible/books-index.json');
  if (!indexRes || !indexRes.ok) {
    await notifyClientsBibleStatus(0, 66);
    return;
  }
  const data = await indexRes.clone().json();
  if (!data || !Array.isArray(data.books)) return;

  const bibleCache = await caches.open(BIBLE_CACHE);
  let cachedCount = 0;
  for (const b of data.books) {
    const match = await bibleCache.match(`/data/bible/books/${b.id}.json`);
    if (match) cachedCount++;
  }
  await notifyClientsBibleStatus(cachedCount, data.books.length);
}

async function precacheAllBibleBooks() {
  if (precacheInFlight) return;
  precacheInFlight = true;

  try {
    const indexRes =
      (await caches.match('/data/bible/books-index.json')) ||
      (await fetch('/data/bible/books-index.json'));
    if (!indexRes || !indexRes.ok) return;

    const data = await indexRes.clone().json();
    if (!data || !Array.isArray(data.books)) return;

    const bibleCache = await caches.open(BIBLE_CACHE);
    await bibleCache.put('/data/bible/books-index.json', indexRes.clone());

    const urls = data.books.map((b) => `/data/bible/books/${b.id}.json`);
    const BATCH_SIZE = 4;
    let cachedCount = 0;

    for (let i = 0; i < urls.length; i += BATCH_SIZE) {
      const batch = urls.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (url) => {
          const existing = await bibleCache.match(url);
          if (existing) {
            cachedCount++;
            return;
          }
          try {
            const res = await fetch(url);
            if (res.ok) {
              await bibleCache.put(url, res);
              cachedCount++;
            }
          } catch {
            // Ignorar fallos individuales si el usuario pierde red
          }
        })
      );
    }

    await notifyClientsBibleStatus(cachedCount, urls.length);
  } finally {
    precacheInFlight = false;
  }
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'PRECACHE_BIBLE') {
    event.waitUntil(precacheAllBibleBooks());
  }
  if (event.data && event.data.type === 'CHECK_BIBLE_OFFLINE_STATUS') {
    event.waitUntil(checkBibleOfflineStatus());
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // BLINDAJE CRÍTICO: nunca interceptar ni cachear endpoints del backend (/api/*)
  if (url.pathname.startsWith('/api/')) return;

  // 1. Archivos JSON de la Biblia: Cache-First (texto bíblico auditado inmutable)
  if (url.pathname.startsWith('/data/bible/')) {
    event.respondWith(
      caches.open(BIBLE_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) {
          cache.put(req, fresh.clone());
        }
        return fresh;
      })
    );
    return;
  }

  // 2. Audios estáticos (/audio/*): caché bajo demanda (sin precarga inicial para cuidar datos móviles)
  if (url.pathname.startsWith('/audio/')) {
    if (url.pathname.endsWith('/manifest.json')) {
      event.respondWith(
        fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(AUDIO_CACHE).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => caches.match(req))
      );
      return;
    }

    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        // Solo cachear respuestas completas (status 200; evitar 206 Partial Content)
        if (fresh.ok && fresh.status === 200) {
          cache.put(req, fresh.clone());
        }
        return fresh;
      })
    );
    return;
  }

  // 3. Navegación HTML: Network-First con respaldo offline a index.html en caché
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return res;
        })
        .catch(async () => {
          return (
            (await caches.match('/index.html')) ||
            (await caches.match('/')) ||
            new Response('Sin conexión. Recarga cuando recuperes señal.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        })
    );
    return;
  }

  // 4. Recursos estáticos de la app (JS, CSS, íconos, manifiesto): Stale-While-Revalidate
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res.ok) {
            cache.put(req, res.clone());
          }
          return res;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
