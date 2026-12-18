/* Puzzle Gym: keeps a copy of the app on the device so it opens without the internet.
   Covers this folder only. The page itself is always fetched fresh when there is a connection. */
const V = 'puzzlegym-1';
const SHELL = V + '-shell', FONTS = V + '-fonts';
const SCOPE = self.registration.scope;
const TURNS = SCOPE + 'turns/';
/* address asked for -> the address its saved copy is kept under */
const PAGES = { [SCOPE]: SCOPE, [SCOPE + 'index.html']: SCOPE, [TURNS]: TURNS, [TURNS + 'index.html']: TURNS };
const ASSETS = ['icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'manifest.webmanifest'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Grandstander:wght@700;800&display=swap';
const CSS_HOST = 'fonts.googleapis.com', FILE_HOST = 'fonts.gstatic.com';

async function keepFonts() {
  if (!FONT_CSS) return;
  const c = await caches.open(FONTS);
  const res = await fetch(FONT_CSS, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) return;
  await c.put(FONT_CSS, res.clone());
  const urls = [...new Set(((await res.text()).match(/url\((https?:[^)]+)\)/g) || []).map(m => m.slice(4, -1)))];
  await Promise.all(urls.map(async u => { try { const f = await fetch(u, { mode: 'cors', credentials: 'omit' }); if (f.ok) await c.put(u, f); } catch (e) { } }));
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await c.add(new Request(SCOPE, { cache: 'reload' }));
    await c.add(new Request(TURNS, { cache: 'reload' })).catch(() => { });
    await Promise.all(ASSETS.map(a => c.add(new Request(SCOPE + a, { cache: 'reload' })).catch(() => { })));
    try { await keepFonts(); } catch (err) { }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('puzzlegym-') && k !== SHELL && k !== FONTS) await caches.delete(k);
    await self.clients.claim();
  })());
});

/* the page: fresh copy when online, saved copy when offline or the network is slow */
function page(e, key) {
  const fresh = (async () => {
    const res = await fetch(e.request);
    if (res.ok && !res.redirected) { const c = await caches.open(SHELL); await c.put(key, res.clone()); }
    return res;
  })();
  e.waitUntil(fresh.catch(() => { }));
  return (async () => {
    const saved = await (await caches.open(SHELL)).match(key);
    if (!saved) return fresh;
    return Promise.race([fresh.catch(() => saved), new Promise(done => setTimeout(() => done(saved), 4000))]);
  })();
}

/* icons and the manifest: saved copy first */
async function asset(req) {
  const c = await caches.open(SHELL), hit = await c.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

/* fonts: the files never change, so saved copy first; the style sheet is refreshed in the background */
function font(e, url, isCss) {
  const get = async () => { const res = await fetch(url, { mode: 'cors', credentials: 'omit' }); if (res.ok) { const c = await caches.open(FONTS); await c.put(url, res.clone()); } return res; };
  return (async () => {
    const hit = await (await caches.open(FONTS)).match(url, { ignoreVary: true });
    if (!hit) return get();
    if (isCss) e.waitUntil(get().catch(() => { }));
    return hit;
  })();
}

self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.host === CSS_HOST || u.host === FILE_HOST) { e.respondWith(font(e, r.url, u.host === CSS_HOST)); return; }
  if (!r.url.startsWith(SCOPE)) return;
  if (r.mode === 'navigate') { const key = PAGES[u.origin + u.pathname]; if (key) e.respondWith(page(e, key)); return; }
  e.respondWith(asset(r));
});
