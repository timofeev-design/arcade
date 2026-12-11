// Кэш аркады: картинки, шрифты и спрайты хранятся в браузере и при следующих заходах берутся сразу, без сети.
// Какой файл свежий, знает assets.json — список «путь → отпечаток содержимого», он собирается при каждой выкладке.
// Файл поменялся — отпечаток другой, браузер скачает новый. HTML, видео и музыка идут мимо этого кэша (обычный кэш браузера).
const CACHE = "arcade-v1";
const BASE = new URL(self.registration.scope).pathname;          // /arcade/ на GitHub, / на локальном сервере
const WEEK = 7 * 864e5;
let man = null, manAt = 0, manP = null, sweepT = 0;

const keyOf = (path, h) => BASE + path + "?h=" + h;
const pathOf = url => { const u = new URL(url); return u.pathname.startsWith(BASE) ? decodeURIComponent(u.pathname.slice(BASE.length)) : null; };

function loadMan(force) {
  if (manP) return manP;
  if (man && !force && Date.now() - manAt < 6e4) return Promise.resolve(man);
  manP = (async () => {
    try {
      const r = await fetch(BASE + "assets.json", { cache: "no-store" });
      if (r.ok) { man = await r.json(); manAt = Date.now(); (await caches.open(CACHE)).put(BASE + "__assets", new Response(JSON.stringify(man))); sweep(); return man; }
    } catch (e) {}
    if (!man) { try { const c = await (await caches.open(CACHE)).match(BASE + "__assets"); if (c) man = await c.json(); } catch (e) {} }   // без сети — последний известный список
    return man;
  })().finally(() => { manP = null; });
  return manP;
}

// убираем из кэша старые версии файлов, которых больше нет в списке
function sweep() {
  clearTimeout(sweepT);
  sweepT = setTimeout(async () => {
    if (!man) return; const c = await caches.open(CACHE);
    for (const req of await c.keys()) {
      const u = new URL(req.url), p = pathOf(req.url); if (!p || p === "__assets") continue;
      if (!man.f || man.f[p] !== u.searchParams.get("h")) c.delete(req);
    }
  }, 4000);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE && k.startsWith("arcade-")) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;                     // чужие сайты (Тильда во встроенном сайте KTK) — мимо
  if (req.mode === "navigate") { if (req.destination === "document") e.waitUntil(loadMan(true)); return; }   // новая страница — сразу свежий список
  if (req.headers.has("range") || /\.(mp4|mp3|html|json|js)$/i.test(url.pathname)) return;
  const path = pathOf(req.url); if (!path) return;
  e.respondWith((async () => {
    const m = await loadMan(false), h = m && m.f && m.f[path];
    if (!h) return fetch(req);                                     // файла нет в списке — как обычно
    const c = await caches.open(CACHE), key = keyOf(path, h);
    const hit = await c.match(key);
    if (hit) {
      const at = +hit.headers.get("x-arc-at") || 0;
      if (Date.now() - at > WEEK) store(c, key, req).catch(() => {});   // раз в неделю всё равно сверяемся с сайтом
      return hit;
    }
    try { return await store(c, key, req); } catch (err) { return fetch(req); }
  })());
});

async function store(c, key, req) {
  const r = await fetch(req.url, { credentials: "same-origin" });
  if (r.status !== 200 || r.type !== "basic") return r;
  const body = await r.clone().blob(), hd = new Headers(r.headers); hd.set("x-arc-at", Date.now());
  c.put(key, new Response(body, { status: 200, headers: hd })).catch(() => {});
  return r;
}
