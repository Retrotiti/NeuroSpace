// Sons rétro (coupés par défaut) : de petits bips de vieux PC, fabriqués à la volée, sans fichier audio.
let ctx: AudioContext | null = null;
export const actifs = () => { try { return localStorage.getItem("ns.sons") === "1"; } catch { return false; } };
function audio() {
  if (!ctx) { const A = window.AudioContext || (window as any).webkitAudioContext; if (!A) return null; ctx = new A(); }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
export function bip(freq = 880, duree = 0.06, type: OscillatorType = "square", volume = 0.03, decal = 0) {
  if (!actifs()) return;
  const a = audio(); if (!a) return;
  const t = a.currentTime + decal, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(volume, t); g.gain.exponentialRampToValueAtTime(0.0001, t + duree);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + duree + 0.02);
}
let dernier = 0;
const pasTropSouvent = (f: () => void) => { const t = performance.now(); if (t - dernier > 250) { dernier = t; f(); } };
export const touche = () => bip(1800 + Math.random() * 400, 0.015, "square", 0.012);
export const valider = () => pasTropSouvent(() => { bip(660, 0.07); bip(990, 0.09, "square", 0.03, 0.08); });
export const erreur = () => pasTropSouvent(() => bip(140, 0.18, "sawtooth", 0.035));
export const ligneBoot = () => bip(1200, 0.02, "square", 0.012);
export const demarrage = () => [440, 660, 880].forEach((f, k) => bip(f, 0.08, "square", 0.025, k * 0.1));
export const naissance = () => { bip(520, 0.08, "sine", 0.05); bip(1040, 0.12, "sine", 0.04, 0.06); };
export const synapse = () => { bip(880, 0.05, "triangle", 0.04); bip(1320, 0.08, "triangle", 0.035, 0.05); };
