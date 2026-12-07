// Fond animé : quelques points qui dérivent lentement, en attendant le vrai cerveau.
export function startBackground(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const colors = ["#e0322b", "#e0322b", "#7a1410", "#3b82f6", "#5a5f68"];
  let w = 0, h = 0, dpr = 1;
  type P = { x: number; y: number; vx: number; vy: number; r: number; c: string };
  let pts: P[] = [];

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(70, (w * h) / 9000));
    pts = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.15, vy: (Math.random() - 0.5) * 0.15,
      r: 1 + Math.random() * 2.2, c: colors[Math.floor(Math.random() * colors.length)],
    }));
  };

  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i], b = pts[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 90) {
          ctx.strokeStyle = `rgba(122,20,16,${(1 - d / 90) * 0.35})`;
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
    for (const p of pts) {
      ctx.fillStyle = p.c;
      ctx.globalAlpha = 0.75;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const step = () => {
    for (const p of pts) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > w) p.vx *= -1;
      if (p.y < 0 || p.y > h) p.vy *= -1;
    }
    draw();
    if (!document.hidden) requestAnimationFrame(step);
  };

  resize();
  window.addEventListener("resize", resize);
  if (reduce) { draw(); return; }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) requestAnimationFrame(step); });
  requestAnimationFrame(step);
}
