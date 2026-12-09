// Le cerveau : chaque info est un point, chaque sujet un amas relié à son noyau (comme un neurone et ses dendrites).
// Les positions sont calculées, pas simulées : un point reste toujours au même endroit (mémoire spatiale).
import type { Info, Sujet } from "./store";

type V3 = [number, number, number];
type N = { id: string; info: boolean; titre: string; c: string; r: number; fav: boolean; img?: boolean; suj: string | null; a: V3; b: V3; sx: number; sy: number; sz: number; k: number };
type E = { u: N; v: N; lien: boolean };

const OR = 2.399963229728653; // angle d'or : répartit les points sans chevauchement
const ESP2 = 16, ESP3 = 22;
const hasard = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const spirale = (k: number, decal = 0): V3 => { // direction n° k sur une sphère
  const y = 1 - 2 * (((k + 0.5) * 0.6180339887 + decal) % 1), r = Math.sqrt(1 - y * y), t = k * OR + decal * 6.283;
  return [Math.cos(t) * r, y, Math.sin(t) * r];
};
const rayon2 = (n: number) => ESP2 * Math.sqrt(n + 2.5) + 8;
const rayon3 = (n: number) => ESP3 * Math.cbrt(n + 2.5) + 8;

export function creerCerveau(canvas: HTMLCanvasElement, surTouche: (t: { id: string; info: boolean } | null) => void) {
  const ctx = canvas.getContext("2d")!;
  const calme = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = 0, h = 0, noeuds: N[] = [], aretes: E[] = [], nbInfos = 0, nbLiens = 0, r2 = 1, r3 = 1;
  let m = 0, cible = 0, yaw = 0.5, pitch = 0.25, zoomU = 1, ox = 0, oy = 0, Z = 1;
  let actif = false, enCours = false, sel: string | null = null, proches = new Set<string>(), filtre: Set<string> | null = null;
  let dernierGeste = 0, police = "sans-serif", image = 0;
  const impulsions: { e: E; t: number }[] = [];
  // Petits plus visuels : naissance d'une info, nouvelle synapse, respiration pendant la synchro, vol vers un point.
  let premier = true, idsAvant = new Set<string>(), liensAvant = new Set<string>(), parIdNoeud = new Map<string, N>();
  const naissances = new Map<string, number>(); // id → début de l'animation
  const eclairs: { u: string; v: string; t0: number }[] = [];
  let souffle = 0, souffleCible = 0;
  let vol: { ox: number; oy: number; zoom: number; yaw?: number; pitch?: number } | null = null;
  let dernierTap = { t: 0, id: "" };
  const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

  // ---------- Disposition ----------
  function donnees(infos: Info[], sujets: Sujet[]) {
    const ids = new Set(sujets.map((s) => s.id));
    const parentDe = (s: Sujet) => (s.parentId && s.parentId !== s.id && ids.has(s.parentId) ? s.parentId : null);
    const ordre = <T extends { creeLe: number; id: string }>(l: T[]) => l.sort((x, y) => x.creeLe - y.creeLe || (x.id < y.id ? -1 : 1));
    const parSujet = new Map<string | null, Info[]>();
    for (const i of ordre([...infos])) {
      const k = i.sujetId && ids.has(i.sujetId) ? i.sujetId : null;
      if (!parSujet.has(k)) parSujet.set(k, []);
      parSujet.get(k)!.push(i);
    }
    const nb = (id: string | null) => parSujet.get(id)?.length ?? 0;
    let max2 = rayon2(nb(null)), max3 = rayon3(nb(null));
    for (const s of sujets) { max2 = Math.max(max2, rayon2(nb(s.id))); max3 = Math.max(max3, rayon3(nb(s.id))); }

    const centres = new Map<string, { a: V3; b: V3 }>();
    const racines = ordre(sujets.filter((s) => !parentDe(s)));
    let cases = 8; while (cases < racines.length) cases *= 2; // les amas ne bougent que si on dépasse 8, 16, 32… sujets
    const c2 = max2 * 1.3 + 36, R3 = Math.max(130, max3 * 2.2 + 24 * Math.sqrt(cases));
    racines.forEach((s, k) => {
      const rr = c2 * Math.sqrt(k + 1.3), t = k * OR;
      const y = 1 - (2 * (k + 0.5)) / cases, rad = Math.sqrt(1 - y * y);
      centres.set(s.id, { a: [rr * Math.cos(t) * 1.12, rr * Math.sin(t) * 0.92, 0], b: [Math.cos(t) * rad * R3 * 1.25, y * R3 * 0.85, Math.sin(t) * rad * R3] });
    });
    const placerEnfants = (p: Sujet, niveau: number) => {
      if (niveau > 6) return;
      const cp = centres.get(p.id)!, base = hasard(p.id);
      ordre(sujets.filter((s) => parentDe(s) === p.id && !centres.has(s.id))).forEach((s, j) => {
        const t = base * 6.283 + j * OR, d2 = rayon2(nb(p.id)) + rayon2(nb(s.id)) + 10, d3 = rayon3(nb(p.id)) + rayon3(nb(s.id)) + 10, dir = spirale(j, base);
        centres.set(s.id, { a: [cp.a[0] + Math.cos(t) * d2, cp.a[1] + Math.sin(t) * d2, 0], b: [cp.b[0] + dir[0] * d3, cp.b[1] + dir[1] * d3, cp.b[2] + dir[2] * d3] });
        placerEnfants(s, niveau + 1);
      });
    };
    racines.forEach((s) => placerEnfants(s, 0));
    for (const s of sujets) if (!centres.has(s.id)) centres.set(s.id, { a: [0, 0, 0], b: [0, 0, 0] }); // boucle éventuelle

    const parId = new Map<string, N>();
    const creer = (id: string, info: boolean, titre: string, c: string, r: number, fav: boolean, suj: string | null, a: V3, b: V3): N => {
      const n = { id, info, titre, c, r, fav, suj, a, b, sx: 0, sy: 0, sz: 0, k: 1 };
      parId.set(id, n); return n;
    };
    noeuds = []; aretes = [];
    for (const s of sujets) { const c = centres.get(s.id)!; noeuds.push(creer(s.id, false, s.nom, s.couleur, 7, false, s.id, c.a, c.b)); }
    for (const s of sujets) { const p = parentDe(s); if (p) aretes.push({ u: parId.get(s.id)!, v: parId.get(p)!, lien: false }); }
    for (const [sid, liste] of parSujet) {
      const c = sid ? centres.get(sid)! : { a: [0, 0, 0] as V3, b: [0, 0, 0] as V3 }, noyau = sid ? parId.get(sid)! : null, dec = hasard(sid || "libre");
      liste.forEach((i, k) => {
        const rr = ESP2 * Math.sqrt(k + 2.5), t = k * OR + dec * 6.283, d = ESP3 * Math.cbrt(k + 2.5), dir = spirale(k, dec);
        const n = creer(i.id, true, i.titre, noyau ? noyau.c : "#6b7078", 2.6 + i.importance * 0.85, i.favori, sid,
          [c.a[0] + Math.cos(t) * rr, c.a[1] + Math.sin(t) * rr, 0], [c.b[0] + dir[0] * d, c.b[1] + dir[1] * d, c.b[2] + dir[2] * d]);
        n.img = i.images.length > 0;
        noeuds.push(n);
        if (noyau) aretes.push({ u: n, v: noyau, lien: false });
      });
    }
    const vus = new Set<string>();
    for (const i of infos) for (const l of i.liens) {
      const u = parId.get(i.id), v = parId.get(l), cle = i.id < l ? i.id + l : l + i.id;
      if (u && v && v.info && u !== v && !vus.has(cle)) { vus.add(cle); aretes.push({ u, v, lien: true }); }
    }
    // Ce qui vient d'apparaître (pas au premier affichage, ni lors d'une restauration en masse).
    const t0 = performance.now(), nouveaux = infos.filter((i) => !idsAvant.has(i.id)), nouveauxLiens = [...vus].filter((k) => !liensAvant.has(k));
    if (!premier && !calme && nouveaux.length <= 5) for (const i of nouveaux) naissances.set(i.id, t0);
    if (!premier && !calme && nouveauxLiens.length <= 5) for (const e of aretes) if (e.lien) {
      const k = e.u.id < e.v.id ? e.u.id + e.v.id : e.v.id + e.u.id;
      if (nouveauxLiens.includes(k)) eclairs.push({ u: e.u.id, v: e.v.id, t0 });
    }
    if (infos.length) premier = false;
    idsAvant = new Set(infos.map((i) => i.id)); liensAvant = vus; parIdNoeud = parId;
    nbInfos = infos.length; nbLiens = vus.size; r2 = 1; r3 = 1;
    for (const n of noeuds) { r2 = Math.max(r2, Math.hypot(n.a[0], n.a[1])); r3 = Math.max(r3, Math.hypot(n.b[0], n.b[1], n.b[2])); }
    impulsions.length = 0;
    selection(sel);
    majGardes();
  }

  function selection(id: string | null) {
    sel = id; proches = new Set();
    const n = id ? noeuds.find((x) => x.id === id) : null;
    if (!n) { sel = null; return; }
    if (n.suj) proches.add(n.suj);
    for (const e of aretes) if (e.lien) { if (e.u === n) proches.add(e.v.id); if (e.v === n) proches.add(e.u.id); }
  }
  // garder : infos trouvées par la recherche ou les filtres (null = toutes)
  let garder: Set<string> | null = null, sujetsGardes = new Set<string>();
  const majGardes = () => { sujetsGardes = new Set(); if (garder) for (const n of noeuds) if (n.info && n.suj && garder.has(n.id)) sujetsGardes.add(n.suj); };
  const vis = (n: N) => {
    if (sel) return n.id === sel || proches.has(n.id) ? 1 : 0.14;
    let ok = true;
    if (filtre) ok = n.info ? n.suj !== null && filtre.has(n.suj) : filtre.has(n.id);
    if (ok && garder) ok = n.info ? garder.has(n.id) : sujetsGardes.has(n.id);
    return ok ? 1 : 0.12;
  };

  // ---------- Dessin ----------
  // Une petite sphère en relief par couleur, dessinée une fois puis recopiée (rapide même avec des milliers de points).
  const lutins = new Map<string, HTMLCanvasElement>();
  function lutin(c: string) {
    let s = lutins.get(c); if (s) return s;
    s = document.createElement("canvas"); s.width = s.height = 64;
    const g = s.getContext("2d")!, hex = /^#[0-9a-f]{6}$/i.test(c) ? c : "#e0322b";
    let d = g.createRadialGradient(32, 32, 11, 32, 32, 32); d.addColorStop(0, hex + "3c"); d.addColorStop(1, hex + "00");
    g.fillStyle = d; g.fillRect(0, 0, 64, 64); // halo
    g.fillStyle = hex; g.beginPath(); g.arc(32, 32, 13, 0, 6.2832); g.fill();
    d = g.createRadialGradient(32, 32, 5, 32, 32, 13); d.addColorStop(0, "rgba(0,0,0,0)"); d.addColorStop(1, "rgba(0,0,0,.55)");
    g.fillStyle = d; g.beginPath(); g.arc(32, 32, 13, 0, 6.2832); g.fill(); // ombre du bord
    d = g.createRadialGradient(27, 26, 0, 27, 26, 9); d.addColorStop(0, "rgba(255,255,255,.9)"); d.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = d; g.beginPath(); g.arc(32, 32, 13, 0, 6.2832); g.fill(); // reflet
    lutins.set(c, s); return s;
  }
  function taille() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const rond = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); };

  function dessiner() {
    if (image++ % 90 === 0) police = getComputedStyle(document.body).fontFamily;
    m += (cible - m) * 0.09; if (Math.abs(cible - m) < 0.001) m = cible;
    if (vol) { // vol en douceur vers la cible choisie
      const k = 0.14;
      ox += (vol.ox - ox) * k; oy += (vol.oy - oy) * k; zoomU += (vol.zoom - zoomU) * k;
      if (vol.yaw !== undefined) { yaw += (vol.yaw - yaw) * k; pitch += (vol.pitch! - pitch) * k; }
      dernierGeste = performance.now();
      if (Math.abs(vol.zoom - zoomU) < 0.005 && Math.abs(vol.ox - ox) < 0.5 && Math.abs(vol.oy - oy) < 0.5) vol = null;
    }
    souffle += (souffleCible - souffle) * 0.05;
    if (m > 0.5 && !calme && !sel && performance.now() - dernierGeste > 2500) yaw += 0.0018;
    Z = Math.min(3, Math.min(w, h * 0.8) / 2 / (r2 + (r3 - r2) * m + 30)) * zoomU * (1 + souffle * Math.sin(performance.now() / 420));
    const cx = w / 2, cy = h * 0.54, cy_ = Math.cos(yaw * m), sy_ = Math.sin(yaw * m), cp = Math.cos(pitch * m), sp = Math.sin(pitch * m);
    for (const n of noeuds) {
      const x = n.a[0] + (n.b[0] - n.a[0]) * m - ox * (1 - m), y = n.a[1] + (n.b[1] - n.a[1]) * m - oy * (1 - m), z = n.b[2] * m;
      const x1 = x * cy_ + z * sy_, z1 = -x * sy_ + z * cy_, y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      const k = Z / Math.max(0.25, 1 + (m * z2) / 700);
      n.sx = cx + x1 * k; n.sy = cy + y1 * k; n.k = k; n.sz = z2;
    }
    ctx.clearRect(0, 0, w, h);

    const alphaLien = Math.max(0.2, Math.min(0.75, 45 / (nbLiens + 1))); // beaucoup de liens : plus discrets
    const rayon = (n: N) => n.r * Math.min(2.2, Math.max(0.3, n.k * 0.9));
    for (const e of aretes) {
      ctx.globalAlpha = Math.min(vis(e.u), vis(e.v)) * (e.lien ? (sel ? 0.8 : alphaLien) : 0.22);
      ctx.strokeStyle = e.lien ? "#9cc4ff" : e.v.c; ctx.lineWidth = e.lien ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(e.u.sx, e.u.sy); ctx.lineTo(e.v.sx, e.v.sy); ctx.stroke();
    }
    // Influx nerveux : de petits points lumineux qui voyagent le long des liens
    if (!calme && aretes.length) {
      if (impulsions.length < Math.min(12, aretes.length / 3 + 1) && Math.random() < 0.08) impulsions.push({ e: aretes[Math.floor(Math.random() * aretes.length)], t: 0 });
      ctx.fillStyle = "#fff";
      for (let i = impulsions.length - 1; i >= 0; i--) {
        const p = impulsions[i]; p.t += 0.014;
        if (p.t >= 1) { impulsions.splice(i, 1); continue; }
        ctx.globalAlpha = Math.sin(p.t * Math.PI) * 0.9 * Math.min(vis(p.e.u), vis(p.e.v));
        rond(p.e.u.sx + (p.e.v.sx - p.e.u.sx) * p.t, p.e.u.sy + (p.e.v.sy - p.e.u.sy) * p.t, 2); ctx.fill();
      }
    }

    noeuds.sort((x, y) => y.sz - x.sz); // les plus lointains d'abord
    for (const n of noeuds) {
      const rr = rayon(n), a = vis(n) * Math.max(0.35, 1 - (m * Math.max(0, n.sz)) / (r3 * 1.5)); // les points lointains s'estompent
      ctx.fillStyle = ctx.strokeStyle = n.c;
      if (n.info) {
        const nait = naissances.get(n.id);
        let p = 1;
        if (nait !== undefined) { // naissance : un éclair part du noyau du sujet, puis le point grandit
          p = (performance.now() - nait) / 1100;
          if (p >= 1) naissances.delete(n.id);
          const noyau = n.suj ? parIdNoeud.get(n.suj) : undefined, q = ease(p * 1.6);
          if (noyau) { ctx.globalAlpha = (1 - p) * 0.9; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(noyau.sx, noyau.sy); ctx.lineTo(noyau.sx + (n.sx - noyau.sx) * q, noyau.sy + (n.sy - noyau.sy) * q); ctx.stroke(); }
          ctx.globalAlpha = (1 - p) * 0.7; ctx.strokeStyle = n.c; ctx.lineWidth = 2; rond(n.sx, n.sy, rr + 30 * ease(p)); ctx.stroke();
          ctx.strokeStyle = n.c;
        }
        const t = rr * 4.92 * (nait !== undefined ? 0.2 + 0.8 * ease((p - 0.35) / 0.65) * (1 + 0.25 * Math.sin(Math.min(1, p) * Math.PI)) : 1);
        ctx.globalAlpha = a; ctx.drawImage(lutin(n.c), n.sx - t / 2, n.sy - t / 2, t, t);
        if (n.fav && rr > 3) { ctx.globalAlpha = a * 0.8; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; rond(n.sx, n.sy, rr + 3); ctx.stroke(); }
        if (n.img && rr > 3) { ctx.globalAlpha = a * 0.7; ctx.strokeStyle = "#7fb0ff"; ctx.lineWidth = 1; ctx.setLineDash([2, 3]); rond(n.sx, n.sy, rr + (n.fav ? 7 : 4)); ctx.stroke(); ctx.setLineDash([]); }
      } else {
        ctx.globalAlpha = a; ctx.lineWidth = 2; rond(n.sx, n.sy, rr); ctx.stroke();
        rond(n.sx, n.sy, rr * 0.35); ctx.fill();
      }
      if (n.id === sel) { ctx.globalAlpha = 1; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; rond(n.sx, n.sy, rr + 6); ctx.stroke(); }
    }
    // Nouvelle synapse : un influx blanc court le long du lien, les deux points pulsent.
    for (let k = eclairs.length - 1; k >= 0; k--) {
      const e = eclairs[k], p = (performance.now() - e.t0) / 1300, u = parIdNoeud.get(e.u), v = parIdNoeud.get(e.v);
      if (p >= 1 || !u || !v) { eclairs.splice(k, 1); continue; }
      ctx.globalAlpha = 1 - p; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(u.sx, u.sy); ctx.lineTo(v.sx, v.sy); ctx.stroke();
      for (const q of [ease(p), ease(Math.max(0, p - 0.15))]) { ctx.fillStyle = "#fff"; rond(u.sx + (v.sx - u.sx) * q, u.sy + (v.sy - u.sy) * q, 3.5); ctx.fill(); }
      for (const n of [u, v]) { ctx.strokeStyle = n.c; ctx.lineWidth = 2; rond(n.sx, n.sy, rayon(n) + 4 + 18 * p); ctx.stroke(); }
    }

    // Noms : les plus importants d'abord (choisi, ses voisins, sujets, grosses infos, les plus proches) ;
    // un nom qui en recouvrirait un déjà écrit n'est pas affiché (il revient en zoomant).
    ctx.textAlign = "center";
    const candidats: { n: N; p: number }[] = [];
    for (let i = noeuds.length - 1; i >= 0; i--) {
      const n = noeuds[i];
      if (vis(n) < 0.5 || n.sx < -60 || n.sx > w + 60 || n.sy < 0 || n.sy > h) continue;
      if (n.info && !(n.id === sel || proches.has(n.id) || nbInfos <= 30 || n.k > 1.7 || (garder && garder.size <= 30 && garder.has(n.id)))) continue;
      candidats.push({ n, p: (n.id === sel ? 1e6 : 0) + (proches.has(n.id) ? 1e5 : 0) + (n.info ? 0 : 1e4) + n.r * 100 - i * 0.01 });
    }
    candidats.sort((x, y) => y.p - x.p);
    const places: number[][] = []; let reste = 90;
    for (const { n } of candidats) {
      if (reste <= 0) break;
      const rr = rayon(n), txt = n.titre.length > 22 ? n.titre.slice(0, 21) + "…" : n.titre;
      ctx.font = `${n.info ? 400 : 600} ${n.info ? 11 : 12}px ${police}`;
      const lg = ctx.measureText(txt).width / 2 + 3, y = n.info ? n.sy + rr + 14 : n.sy - rr - 8;
      const boite = [n.sx - lg, y - 11, n.sx + lg, y + 3];
      if (places.some((b) => boite[0] < b[2] && boite[2] > b[0] && boite[1] < b[3] && boite[3] > b[1])) continue;
      places.push(boite); reste--;
      ctx.globalAlpha = n.info ? 0.85 : 1;
      ctx.fillStyle = n.info ? "#c9c6c2" : n.c;
      ctx.fillText(txt, n.sx, y);
    }
    ctx.globalAlpha = 1;
  }
  const boucle = () => {
    if (!actif || document.hidden) { enCours = false; return; }
    dessiner(); requestAnimationFrame(boucle);
  };
  const lancer = () => { if (actif && !enCours) { enCours = true; requestAnimationFrame(boucle); } };
  window.addEventListener("resize", () => { if (actif) taille(); });
  document.addEventListener("visibilitychange", lancer);

  // ---------- Gestes : glisser (déplacer en 2D, tourner en 3D), pincer (zoom), toucher (choisir) ----------
  const doigts = new Map<number, { x: number; y: number }>();
  let bouge = 0, debut = 0, ecart = 0;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.size === 1) { bouge = 0; debut = performance.now(); }
    vol = null;
    ecart = 0; dernierGeste = performance.now();
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = doigts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; dernierGeste = performance.now();
    if (doigts.size === 1) {
      bouge += Math.abs(dx) + Math.abs(dy);
      if (cible > 0.5) { yaw += dx * 0.006; pitch = Math.max(-1.4, Math.min(1.4, pitch - dy * 0.006)); }
      else { ox -= dx / Z; oy -= dy / Z; }
    } else if (doigts.size === 2) {
      const [a, b] = [...doigts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (ecart) zoomU = Math.max(0.3, Math.min(10, (zoomU * d) / ecart));
      ecart = d; bouge += 20;
    }
  });
  const lever = (e: PointerEvent) => {
    if (!doigts.delete(e.pointerId)) return;
    ecart = 0;
    if (e.type === "pointerup" && doigts.size === 0 && bouge < 10 && performance.now() - debut < 500) {
      const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      let mieux: N | null = null, dMin = 1e9;
      for (const n of noeuds) {
        const d = Math.hypot(n.sx - x, n.sy - y) - (n.info ? 4 : 0); // à distance égale, l'info passe avant le noyau
        if (d < Math.max(24, n.r + 14) && d < dMin) { dMin = d; mieux = n; }
      }
      const t = performance.now();
      if (mieux && !mieux.info && dernierTap.id === mieux.id && t - dernierTap.t < 380) { plonger(mieux); dernierTap = { t: 0, id: "" }; return; }
      dernierTap = { t, id: mieux?.id ?? "" };
      surTouche(mieux ? { id: mieux.id, info: mieux.info } : null);
    }
  };
  // Plongée dans un sujet : on vole vers son noyau et on zoome sur sa galaxie.
  function plonger(n: N) {
    const membres = noeuds.filter((x) => x.suj === n.id || x.id === n.id);
    const r2l = Math.max(30, ...membres.map((x) => Math.hypot(x.a[0] - n.a[0], x.a[1] - n.a[1])));
    const base = Math.min(3, Math.min(w, h * 0.8) / 2 / (r2 + 30));
    if (cible > 0.5) {
      const r = Math.hypot(n.b[0], n.b[2]);
      vol = { ox, oy, zoom: Math.min(6, 1.9), yaw: Math.atan2(n.b[0], -n.b[2]), pitch: Math.max(-1.4, Math.min(1.4, Math.atan2(-n.b[1], r || 1))) };
    } else vol = { ox: n.a[0], oy: n.a[1], zoom: Math.min(8, Math.max(1.2, (Math.min(w, h) * 0.38) / (r2l * base))) };
    if (navigator.vibrate) navigator.vibrate(12);
  }
  canvas.addEventListener("pointerup", lever);
  canvas.addEventListener("pointercancel", lever);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoomU = Math.max(0.3, Math.min(10, zoomU * Math.exp(-e.deltaY * 0.0015))); dernierGeste = performance.now(); }, { passive: false });

  if (import.meta.env.DEV) (window as any).__noeuds = () => noeuds.map((n) => ({ id: n.id, x: n.sx, y: n.sy }));

  return {
    donnees,
    selection,
    filtre(f: Set<string> | null) { filtre = f; },
    garder(g: Set<string> | null) { garder = g; majGardes(); },
    mode(troisD: boolean) { cible = troisD ? 1 : 0; dernierGeste = performance.now(); },
    viser(id: string) { // vole vers un point
      const n = noeuds.find((x) => x.id === id); if (!n) return;
      if (cible > 0.5) { const r = Math.hypot(n.b[0], n.b[2]); vol = { ox, oy, zoom: 1.6, yaw: Math.atan2(n.b[0], -n.b[2]), pitch: Math.max(-1.4, Math.min(1.4, Math.atan2(-n.b[1], r || 1))) }; }
      else vol = { ox: n.a[0], oy: n.a[1], zoom: 2.4 };
    },
    recentrer() { vol = { ox: 0, oy: 0, zoom: 1, ...(cible > 0.5 ? { yaw: 0.5, pitch: 0.25 } : {}) }; },
    respirer(oui: boolean) { souffleCible = oui && !calme ? 0.018 : 0; },
    activer(oui: boolean) {
      if (oui === actif) return;
      actif = oui; canvas.style.display = oui ? "block" : "none";
      if (oui) { taille(); lancer(); }
    },
  };
}
