const CACHE = "musterangebot-v2";
const SHELL = ["./", "./index.html", "./manifest.json", "./core.js", "./lib/pdf-lib.min.js", "./icon-192.png", "./icon-512.png"];

self.addEventListener("message", (e) => { if (e.data === "skipWaiting") self.skipWaiting(); });
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("musterangebot-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Netz zuerst (Änderungen sofort sichtbar), Cache nur als Rückfall ohne Internet.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request, { cache: "no-store" })
      .then((r) => { if (r && r.ok) { const c = r.clone(); caches.open(CACHE).then((ca) => ca.put(e.request, c)); } return r; })
      .catch(() => caches.match(e.request))
  );
});
