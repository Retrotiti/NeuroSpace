/// <reference lib="webworker" />
// Service worker de NeuroSpace : appli disponible hors ligne + réception des partages (texte et images).
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: any };

self.skipWaiting();
clientsClaim();
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL("index.html")));
registerRoute(
  ({ url }) => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url.href),
  new CacheFirst({ cacheName: "fonts", plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 31536000 })] })
);

// Rappels de révision : Chrome réveille le service worker de temps en temps (synchro périodique).
// L'appli lui laisse l'heure de la prochaine révision dans le cache « revision ».
self.addEventListener("periodicsync", (e: any) => {
  if (e.tag === "revision") e.waitUntil(rappelRevision());
});
async function rappelRevision() {
  const r = await (await caches.open("revision")).match("prochaine");
  if (!r) return;
  const { prochaine, n } = await r.json();
  if (!n || Date.now() < prochaine) return;
  if ((await self.registration.getNotifications({ tag: "revision" })).length) return;
  await self.registration.showNotification("NeuroSpace", {
    body: n > 1 ? `${n} souvenirs à revoir. Tu te souviens ?` : "1 souvenir à revoir. Tu te souviens ?",
    tag: "revision", icon: "icon-192.png", badge: "icon-192.png", data: { url: "./?action=revision" },
  });
}
self.addEventListener("notificationclick", (e: NotificationEvent) => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL(e.notification.data?.url || "./", self.registration.scope).href;
    const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const f of fenetres) if ("navigate" in f) { await (f as WindowClient).navigate(url); return (f as WindowClient).focus(); }
    return self.clients.openWindow(url);
  })());
});

// « Partager → NeuroSpace » : Android envoie un formulaire (titre, texte, lien, images).
// On le range dans le cache « partage », puis on ouvre l'appli qui le récupère.
self.addEventListener("fetch", (e: FetchEvent) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname.endsWith("/partage")) e.respondWith(recevoir(e.request));
});
async function recevoir(req: Request): Promise<Response> {
  const suite = new URL("./?action=partage", self.registration.scope).href;
  try {
    const f = await req.formData();
    const c = await caches.open("partage");
    for (const k of await c.keys()) await c.delete(k);
    const fichiers = f.getAll("images").filter((x): x is File => typeof x !== "string" && x.size > 0).slice(0, 10);
    const texte = (k: string) => { const v = f.get(k); return typeof v === "string" ? v : ""; };
    await c.put("meta", new Response(JSON.stringify({ titre: texte("titre"), texte: texte("texte"), lien: texte("lien"), n: fichiers.length, t: Date.now() })));
    await Promise.all(fichiers.map((x, k) => c.put(`f${k}`, new Response(x, { headers: { "Content-Type": x.type || "image/jpeg" } }))));
  } catch { /* partage illisible : on ouvre quand même l'appli */ }
  return Response.redirect(suite, 303);
}
