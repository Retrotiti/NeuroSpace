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
