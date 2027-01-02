// غيّر الرقم مع كل تحديث تنشره
const CACHE = "tillcrew-1.78";
const LOCAL = ["./","index.html","css/styles.css","css/app.css","js/safe.js","js/modules/staff-admin.js","js/modules/billing-ui.js","js/modules/support-legal.js","js/modules/ui-shell.js","js/modules/support.js","js/modules/branches.js","js/i18n.js","js/app.js","js/attendance.js","js/tasks-leave.js","js/firebase.js","js/inventory.js","js/net.js","js/permissions.js","js/push.js","js/paddle.js","js/apple.js","js/google.js","terms.html","privacy.html",];
const HOSTS = ["cdn.jsdelivr.net","www.gstatic.com","fonts.googleapis.com","fonts.gstatic.com"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(LOCAL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url), own = u.origin === location.origin;
  if (e.request.method !== "GET" || (own && u.pathname.startsWith("/api/")) || !(own || HOSTS.includes(u.hostname))) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: own }).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  })));
});
self.addEventListener("push", e => {
  let m = {};
  try { m = e.data.json(); } catch (_) {}
  e.waitUntil(self.registration.showNotification(m.title || "Tillcrew", { body: m.body || "", tag: m.tag, icon: "icons/192.png" }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => list.length ? list[0].focus() : self.clients.openWindow("./")));
});
