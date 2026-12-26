/**
 * iPhone try 23 (26 Dec 2026): the web app opens from the phone's own copy when the line is weak or gone.
 *
 * Kept: the app's page and the page files it has used (assets/, whose names change with every version). Never kept: films, pictures, lists.
 * The page itself always comes from the internet when that answers within WAIT_MS, so a new version is never held back; the copy is
 * renewed only once every file the new page needs is here. The preview (next/) and the TV copy (tv/) are left alone.
 * To switch it off one day: publish a sw.js that only calls self.registration.unregister().
 */
const NAME = "streambert-page-1";
const WAIT_MS = 3000;
const base = new URL(self.registration.scope);

/** What a request is to us: "page", "file", or null = none of our business. */
function kindOf(request) {
  if (request.method !== "GET") return null;
  const u = new URL(request.url);
  if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return null;
  const rest = u.pathname.slice(base.pathname.length);
  if (request.mode === "navigate") return rest === "" || rest === "index.html" ? "page" : null;
  return /^assets\/[^/]+$/.test(rest) ? "file" : null;
}

/** The files a page names in its head. */
const filesIn = (html) => [...new Set([...String(html).matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => new URL(m[1], base).href))];

/** A new page: first its files, then the page, then the files of the version before go. */
async function keepPage(res) {
  const html = await res.clone().text();
  const files = filesIn(html);
  if (!files.length) return; // not our page (an error page, a Wi-Fi login page)
  const cache = await caches.open(NAME);
  const old = await cache.match(base.href);
  if (old && (await old.text()) === html) return;
  for (const f of files) {
    if (await cache.match(f)) continue;
    const r = await fetch(f);
    if (!r.ok) return;
    await cache.put(f, r);
  }
  await cache.put(base.href, res);
  if (old) for (const k of await cache.keys()) if (k.url !== base.href && !files.includes(k.url)) await cache.delete(k);
}

async function page(event) {
  const net = fetch(event.request);
  event.waitUntil(net.then((r) => (r.ok && r.type === "basic" ? keepPage(r.clone()) : null)).catch(() => {}));
  const late = new Promise((done) => setTimeout(done, WAIT_MS, null));
  const first = await Promise.race([net.catch(() => null), late]);
  if (first && first.status < 500) return first;
  return (await (await caches.open(NAME)).match(base.href)) || net;
}

async function file(event) {
  const cache = await caches.open(NAME);
  const have = await cache.match(event.request.url);
  if (have) return have;
  const res = await fetch(event.request);
  if (res.ok && res.type === "basic") event.waitUntil(cache.put(event.request.url, res.clone()).catch(() => {}));
  return res;
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const n of await caches.keys()) if (n.startsWith("streambert-page-") && n !== NAME) await caches.delete(n);
      await self.clients.claim();
      // The visit that brought us here was not seen: ask for the page once, so that the next start already has its copy.
      await fetch(base.href).then((r) => (r.ok ? keepPage(r) : null)).catch(() => {});
    })(),
  );
});
// The page tells which files it used before we were there (src/web/page-copy.js): the browser still has them, so this costs nothing.
self.addEventListener("message", (event) => {
  const files = (Array.isArray(event.data?.used) ? event.data.used : []).filter((u) => kindOf({ method: "GET", mode: "cors", url: String(u) }) === "file");
  event.waitUntil(
    (async () => {
      const cache = await caches.open(NAME);
      for (const f of files) {
        if (await cache.match(f)) continue;
        const r = await fetch(f).catch(() => null);
        if (r?.ok) await cache.put(f, r);
      }
    })().catch(() => {}),
  );
});
self.addEventListener("fetch", (event) => {
  const kind = kindOf(event.request);
  if (kind) event.respondWith(kind === "page" ? page(event) : file(event));
});
