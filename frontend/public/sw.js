// Only the public offline page is cached. Authenticated pages and APIs stay on the network.
const CACHE = "catppuccindock-offline-v7";
const offline = new URL("offline.html", self.registration.scope).href;
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(offline))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("catppuccindock-offline-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("CatppuccinDock", {
      body: "새 운영 알림이 있습니다.",
      tag: "dock-alert",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(self.registration.scope));
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "POST" && url.href === new URL("receive", self.registration.scope).href) {
    event.respondWith(receive(event.request));
    return;
  }
  if (
    event.request.mode !== "navigate" ||
    url.origin !== self.location.origin ||
    !url.href.startsWith(self.registration.scope) ||
    url.pathname.includes("/api/")
  )
    return;
  event.respondWith(
    fetch(event.request).catch(() => {
      // Keep vault keys and relative API URLs rooted in the service worker scope.
      if (url.pathname !== new URL(offline).pathname)
        return Response.redirect(offline + (url.searchParams.has("receiving") ? url.search : ""));
      return caches.match(offline);
    }),
  );
});

const incomingQueue = async (action, owner, id, payload) => {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("dock-share-" + self.registration.scope, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("incoming", { keyPath: "id" });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("incoming", "readwrite"),
        store = tx.objectStore("incoming"),
        r = store.getAll();
      let result;
      r.onsuccess = () => {
        const now = Date.now(),
          state = r.result.find((v) => v.id === "enabled");
        const rows = r.result.filter((v) => {
          if (v.id === "enabled") return false;
          if (now - v.at > 7 * 86400000) {
            store.delete(v.id);
            return false;
          }
          return true;
        });
        if (action === "receive") {
          if (!state) {
            result = "disabled";
            return;
          }
          if (rows.length >= 40 || rows.reduce((n, v) => n + v.bytes, 0) + payload.bytes > 64 * 1024 ** 2) {
            result = "full";
            return;
          }
          store.add({ ...payload, id: crypto.randomUUID(), owner: state.owner, at: now });
          result = "ok";
          return;
        }
        if (!owner) return;
        let enabled = state?.owner === owner;
        if (action === "enable") {
          store.put({ id: "enabled", owner });
          enabled = true;
        }
        if (action === "disable" && enabled) {
          store.delete("enabled");
          enabled = false;
        }
        const mine = rows.filter((v) => v.owner === owner);
        if (action === "remove" && mine.some((v) => v.id === id)) store.delete(id);
        result = {
          enabled,
          rows: mine.filter((v) => action !== "remove" || v.id !== id).sort((a, b) => b.at - a.at),
        };
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
};
async function receive(request) {
  const redirect = (reason) =>
    Response.redirect(new URL("?receiving=" + reason, self.registration.scope), 303);
  try {
    if (request.mode !== "navigate" || Number(request.headers.get("content-length")) > 25 * 1024 ** 2)
      return redirect("invalid");
    const form = await request.formData(),
      files = form.getAll("files").filter((f) => f instanceof Blob && f.size);
    const bytes = files.reduce((n, f) => n + f.size, 0);
    const input = (k, n) => (typeof form.get(k) === "string" ? form.get(k).trim().slice(0, n) : "");
    const title = input("title", 120),
      text = input("text", 20000),
      url = input("url", 2048);
    if ((!files.length && !url && !text && !title) || files.length > 10 || bytes > 24 * 1024 ** 2)
      return redirect("invalid");
    return redirect(await incomingQueue("receive", null, null, { url, title, text, files, bytes }));
  } catch {
    return redirect("invalid");
  }
}
self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin) return;
  const data = event.data;
  if (
    data?.channel !== "dock-incoming" ||
    !event.source?.url?.startsWith(self.registration.scope) ||
    !event.ports[0]
  )
    return;
  if (!["list", "remove", "enable", "disable"].includes(data.action)) return;
  event.waitUntil(
    incomingQueue(data.action, data.owner, data.id)
      .then((result) => event.ports[0].postMessage(result))
      .catch(() => event.ports[0].postMessage(null)),
  );
});
