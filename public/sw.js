// Offline support. Pages are fetched fresh when online (falling back to the saved copy offline);
// the site's own files and fonts are kept once fetched. Each deploy registers this worker with a
// new ?v=, which clears the previous deploy's saved files.
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = `sxs-${VERSION}`;
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("sxs-") && k !== CACHE && k !== READER_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The text reader's files live in their own cache, kept across deploys: each version has its own
// folder (/tesseract/<version>/), so a file at an address never changes.
const READER_CACHE = "sxs-reader";
const READER_PATH = /^\/tesseract\/([^/]+)\//;

const keep = (url) =>
  url.origin === self.location.origin || url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (!keep(url)) return;

  const reader = url.origin === self.location.origin && READER_PATH.exec(url.pathname);
  if (reader) {
    event.respondWith(
      caches.open(READER_CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) {
          await c.put(req, res.clone());
          // Drop other versions' files.
          for (const k of await c.keys()) if (READER_PATH.exec(new URL(k.url).pathname)?.[1] !== reader[1]) await c.delete(k);
        }
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    // Standalone pages (any .html file other than the app's own index.html) aren't the app: leave them
    // to the browser so they never replace the saved offline copy of the app.
    if (/\.html$/i.test(url.pathname) && url.pathname !== "/index.html") return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("/index.html", copy));
          return res;
        })
        .catch(() => caches.match("/index.html")),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && (res.type === "basic" || res.type === "cors")) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

// Alarms sent by the push service (push.lmthings.com): show each one as a notification.
self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(d.title || "Sundials & Seasons", {
      body: d.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: d.tag || "sxs",
      renotify: true,
      data: { url: d.url || "/" },
    }),
  );
});

// Tapping one opens its page: in the site's open window if there is one, else a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      for (const w of windows) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        await w.focus();
        if (w.url !== url && "navigate" in w) await w.navigate(url).catch(() => undefined);
        return;
      }
      await self.clients.openWindow(url);
    }),
  );
});
