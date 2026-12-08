// Images : réduction sur l'appareil (WebP, 1600 px au plus) et visionneuse plein écran.

export type Compressee = { blob: Blob; largeur: number; hauteur: number; miniature: string };

const versBlob = (c: HTMLCanvasElement, type: string, q: number) =>
  new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("image"))), type, q));

export async function compresser(f: Blob): Promise<Compressee> {
  const bmp = await createImageBitmap(f, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const rendu = async (max: number, q: number) => {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext("2d")!;
    g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height); // fond pour les images transparentes
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return { blob: await versBlob(c, "image/webp", q), largeur: c.width, hauteur: c.height };
  };
  // Un document Firestore fait 1 Mo au plus : on vise moins de 650 Ko.
  let r = await rendu(1600, 0.8);
  if (r.blob.size > 650_000) r = await rendu(1280, 0.7);
  if (r.blob.size > 650_000) r = await rendu(1024, 0.6);
  if (r.blob.size > 650_000) throw new Error("trop-grosse");
  const mini = await rendu(160, 0.6);
  bmp.close();
  return { blob: r.blob, largeur: r.largeur, hauteur: r.hauteur, miniature: await enDataUrl(mini.blob) };
}

export const enDataUrl = (b: Blob) => new Promise<string>((ok, ko) => {
  const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(r.error); r.readAsDataURL(b);
});
export const enBase64 = async (b: Blob) => (await enDataUrl(b)).split(",")[1] ?? "";
export const octets = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
export const deBase64 = (s: string, type: string) => new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type });

// Vignette (pour la liste) à partir d'une image déjà chargée.
export async function vignette(b: Blob): Promise<string> {
  const bmp = await createImageBitmap(b);
  const k = Math.min(1, 160 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return enDataUrl(await versBlob(c, "image/webp", 0.6));
}

// ---------- Visionneuse : glisser pour changer d'image, pincer ou toucher deux fois pour zoomer ----------
export function visionneuse(urls: string[], depart: number, surFermer: () => void) {
  const v = document.createElement("div");
  v.id = "visionneuse"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "Image en plein écran");
  v.innerHTML = `<img alt="">
    <button class="rond v-fermer" aria-label="Fermer">✕</button>
    ${urls.length > 1 ? `<button class="rond v-prec" aria-label="Image précédente">‹</button><button class="rond v-suiv" aria-label="Image suivante">›</button>` : ""}
    <p class="v-compte"></p>`;
  document.body.append(v);
  const img = v.querySelector("img")!, compte = v.querySelector<HTMLElement>(".v-compte")!;
  let i = depart, z = 1, tx = 0, ty = 0;
  const appliquer = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`; };
  const montrer = (n: number) => {
    i = (n + urls.length) % urls.length; z = 1; tx = ty = 0; appliquer();
    img.src = urls[i]; compte.textContent = urls.length > 1 ? `${i + 1} / ${urls.length}` : "";
  };
  montrer(i);
  v.querySelector(".v-fermer")!.addEventListener("click", surFermer);
  v.querySelector(".v-prec")?.addEventListener("click", () => montrer(i - 1));
  v.querySelector(".v-suiv")?.addEventListener("click", () => montrer(i + 1));
  const touches = new Map<number, { x: number; y: number }>();
  let ecart = 0, debutX = 0, debutY = 0, dernierTap = 0;
  img.addEventListener("pointerdown", (e) => {
    img.setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) { debutX = e.clientX; debutY = e.clientY; }
    ecart = 0;
  });
  img.addEventListener("pointermove", (e) => {
    const p = touches.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (touches.size === 2) {
      const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (ecart) z = Math.min(6, Math.max(1, (z * d) / ecart));
      ecart = d; if (z === 1) tx = ty = 0; appliquer();
    } else if (z > 1) { tx += dx; ty += dy; appliquer(); }
  });
  const lever = (e: PointerEvent) => {
    if (!touches.delete(e.pointerId)) return;
    ecart = 0;
    if (touches.size || e.type !== "pointerup") return;
    const dx = e.clientX - debutX, dy = e.clientY - debutY;
    if (z === 1 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && urls.length > 1) { montrer(dx < 0 ? i + 1 : i - 1); return; }
    if (Math.abs(dx) + Math.abs(dy) < 10) {
      const t = performance.now();
      if (t - dernierTap < 300) { z = z > 1 ? 1 : 2.5; tx = ty = 0; appliquer(); dernierTap = 0; } else dernierTap = t;
    }
  };
  img.addEventListener("pointerup", lever); img.addEventListener("pointercancel", lever);
  const clavier = (e: KeyboardEvent) => { if (e.key === "ArrowRight") montrer(i + 1); if (e.key === "ArrowLeft") montrer(i - 1); };
  document.addEventListener("keydown", clavier);
  return () => { document.removeEventListener("keydown", clavier); v.remove(); };
}
