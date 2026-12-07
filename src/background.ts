// Fond animé de l'écran de connexion : quelques points qui dérivent lentement.
export function fond(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  const calme = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const couleurs = ["#e0322b", "#e0322b", "#7a1410", "#3b82f6", "#5a5f68"];
  type P = { x: number; y: number; vx: number; vy: number; r: number; c: string };
  let w = 0, h = 0, pts: P[] = [], actif = false, enCours = false;

  const taille = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pts = Array.from({ length: Math.round(Math.min(70, (w * h) / 9000)) }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.15, vy: (Math.random() - 0.5) * 0.15,
      r: 1 + Math.random() * 2.2, c: couleurs[Math.floor(Math.random() * couleurs.length)],
    }));
  };
  const dessiner = () => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < 90) {
        ctx.strokeStyle = `rgba(122,20,16,${(1 - d / 90) * 0.35})`;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 0.75;
    for (const p of pts) { ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
  };
  const pas = () => {
    if (!actif || document.hidden) { enCours = false; return; }
    for (const p of pts) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > w) p.vx *= -1;
      if (p.y < 0 || p.y > h) p.vy *= -1;
    }
    dessiner();
    requestAnimationFrame(pas);
  };
  const lancer = () => {
    if (!actif) return;
    if (calme) { dessiner(); return; }
    if (!enCours) { enCours = true; requestAnimationFrame(pas); }
  };
  window.addEventListener("resize", () => { if (actif) taille(); });
  document.addEventListener("visibilitychange", lancer);
  return {
    activer(oui: boolean) {
      if (oui === actif) return;
      actif = oui;
      canvas.style.display = oui ? "" : "none";
      if (oui) { taille(); lancer(); }
    },
  };
}
