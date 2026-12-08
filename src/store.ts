// Données de NeuroSpace : infos et sujets, rangés dans users/{uid}/infos et users/{uid}/sujets.
// Les écritures ne sont jamais attendues : Firestore les garde en file hors ligne et synchronise au retour du réseau.
import { arrayUnion, collection, deleteDoc, doc, getDoc, onSnapshot, setDoc, updateDoc, writeBatch, type DocumentData } from "firebase/firestore";
import { db } from "./firebase";

export interface Info {
  id: string;
  titre: string;
  texte: string;
  sujetId: string | null;
  importance: number; // 1 à 5
  favori: boolean;
  liens: string[]; // ids d'autres infos
  images: string[]; // ids dans users/{uid}/images, dans l'ordre (10 au plus)
  miniature: string | null; // petite vignette de la 1re image (jamais pour une info cachée)
  cachee: boolean; // info chiffrée
  chiffre: string | null; // contenu chiffré quand cachee = true
  creeLe: number;
  consulteLe: number;
  modifieLe: number;
  majLe?: number; // dernière écriture, toutes modifications confondues (sert au robot Google)
  supprimeLe: number | null; // dans la corbeille depuis cette date (null = vivante)
  retenir?: boolean; // à faire revenir en révision même si l'importance est < 4
  rev?: Revision | null; // suivi des révisions « Tu te souviens ? »
}
export type Revision = { niveau: number; prochaine: number; derniere: number };
export interface Sujet {
  id: string;
  nom: string;
  couleur: string;
  parentId: string | null;
  creeLe: number;
}
export interface Etat {
  infos: Info[];
  sujets: Sujet[];
  pret: boolean; // premières données reçues (du cache ou du serveur)
  enAttente: boolean; // des écritures locales ne sont pas encore sur le serveur
  erreur: string;
}

export const vide = (): Etat => ({ infos: [], sujets: [], pret: false, enAttente: false, erreur: "" });

// Mode démo (développement seulement) : données en mémoire, sans compte ni réseau.
export const DEMO = import.meta.env.DEV && new URLSearchParams(location.search).has("demo");

let uid = "";
let etat = vide();
let prevenir: (e: Etat) => void = () => {};
let arrets: (() => void)[] = [];

type Collection = "infos" | "sujets" | "images" | "historique";
const col = (nom: Collection) => collection(db, "users", uid, nom);
const signaler = (e: any) => {
  if (e?.code === "not-found") return; // supprimée sur un autre appareil entre-temps
  etat.erreur = e?.code || "erreur";
  prevenir(etat);
};

const lireInfo = (id: string, d: DocumentData): Info => ({
  id,
  titre: String(d.titre ?? ""),
  texte: String(d.texte ?? ""),
  sujetId: d.sujetId ?? null,
  importance: Math.min(5, Math.max(1, Number(d.importance) || 3)),
  favori: !!d.favori,
  liens: Array.isArray(d.liens) ? d.liens : [],
  images: Array.isArray(d.images) ? d.images : [],
  miniature: typeof d.miniature === "string" ? d.miniature : null,
  cachee: !!d.cachee,
  chiffre: d.chiffre ?? null,
  creeLe: Number(d.creeLe) || 0,
  consulteLe: Number(d.consulteLe) || Number(d.creeLe) || 0,
  modifieLe: Number(d.modifieLe) || Number(d.creeLe) || 0,
  majLe: Number(d.majLe) || 0,
  supprimeLe: Number(d.supprimeLe) || null,
  retenir: !!d.retenir,
  rev: d.rev && typeof d.rev === "object" ? { niveau: Number(d.rev.niveau) || 0, prochaine: Number(d.rev.prochaine) || 0, derniere: Number(d.rev.derniere) || 0 } : null,
});
const lireSujet = (id: string, d: DocumentData): Sujet => ({
  id,
  nom: String(d.nom ?? ""),
  couleur: String(d.couleur ?? "#e0322b"),
  parentId: d.parentId ?? null,
  creeLe: Number(d.creeLe) || 0,
});

export function arreter() {
  arrets.forEach((f) => f());
  arrets = [];
}

export function ecouter(u: string, surChangement: (e: Etat) => void) {
  arreter();
  uid = u;
  etat = vide();
  prevenir = surChangement;
  if (DEMO) { semerDemo(); etat.pret = true; prevenir(etat); return; }
  let attI = false, attS = false, okI = false, okS = false;
  const maj = () => { etat.enAttente = attI || attS; etat.pret = okI && okS; prevenir(etat); };
  arrets.push(
    onSnapshot(col("infos"), { includeMetadataChanges: true }, (s) => {
      etat.infos = s.docs.map((d) => lireInfo(d.id, d.data()));
      attI = s.metadata.hasPendingWrites; okI = true; etat.erreur = ""; maj();
    }, signaler),
    onSnapshot(col("sujets"), { includeMetadataChanges: true }, (s) => {
      etat.sujets = s.docs.map((d) => lireSujet(d.id, d.data()));
      attS = s.metadata.hasPendingWrites; okS = true; maj();
    }, signaler)
  );
}

export const nouvelId = (nom: Collection) =>
  DEMO ? "d" + Math.random().toString(36).slice(2) : doc(col(nom)).id;

// « Quelque chose a changé » : le robot Google ne relit tout que si cette date bouge (économise le quota gratuit).
let minuterieEtat = 0, purgesEnAttente: string[] = [];
function toucher(purge?: string) {
  if (DEMO) return;
  if (purge) purgesEnAttente.push(purge);
  clearTimeout(minuterieEtat);
  minuterieEtat = window.setTimeout(() => {
    const p = purgesEnAttente; purgesEnAttente = [];
    setDoc(doc(db, "users", uid, "meta", "etat"), { modif: Date.now(), ...(p.length ? { purges: arrayUnion(...p) } : {}) }, { merge: true }).catch(signaler);
  }, 3000);
}

export function ecrireInfo(info: Info) {
  const { id, ...data } = { ...info, majLe: Date.now() };
  if (DEMO) { etat.infos = [...etat.infos.filter((i) => i.id !== id), { ...info }]; prevenir(etat); return; }
  setDoc(doc(col("infos"), id), data).catch(signaler);
  toucher();
}
export function majInfo(id: string, patch: Partial<Omit<Info, "id">>) {
  const seulementConsultee = Object.keys(patch).every((k) => k === "consulteLe");
  const p = seulementConsultee ? patch : { ...patch, majLe: Date.now() };
  if (DEMO) { etat.infos = etat.infos.map((i) => (i.id === id ? { ...i, ...p } : i)); prevenir(etat); return; }
  updateDoc(doc(col("infos"), id), p).catch(signaler);
  if (!seulementConsultee) toucher();
}
// Suppression définitive (la corbeille passe par majInfo({ supprimeLe })).
export function supprimerInfo(id: string) {
  if (DEMO) { etat.infos = etat.infos.filter((i) => i.id !== id); prevenir(etat); return; }
  deleteDoc(doc(col("infos"), id)).catch(signaler);
  deleteDoc(doc(col("historique"), id)).catch(() => {});
  toucher(id);
}

// ---------- Historique : les 10 dernières versions du titre et du texte de chaque info ----------
export type Version = { le: number; titre: string; texte: string; cachee: boolean; chiffre: string | null };
const historiqueDemo = new Map<string, Version[]>();
export async function lireHistorique(id: string): Promise<Version[]> {
  if (DEMO) return historiqueDemo.get(id) ?? [];
  try { const s = await getDoc(doc(col("historique"), id)); return (s.data()?.versions as Version[]) ?? []; } catch { return []; }
}
export async function ajouterVersion(id: string, v: Version) {
  const liste = [v, ...(await lireHistorique(id))].slice(0, 10);
  if (DEMO) { historiqueDemo.set(id, liste); return; }
  setDoc(doc(col("historique"), id), { versions: liste }).catch(signaler);
}
// ---------- Images : un document par image (WebP en base64, ou chiffré pour une info cachée) ----------
export type ImageDoc = { infoId: string; type: string; donnees?: string; chiffre?: string; largeur: number; hauteur: number; creeLe: number };
const imagesDemo = new Map<string, ImageDoc>();
export function ecrireImage(id: string, d: ImageDoc) {
  if (DEMO) { imagesDemo.set(id, d); return; }
  setDoc(doc(col("images"), id), d).catch(signaler);
  toucher();
}
export async function lireImage(id: string): Promise<ImageDoc | null> {
  if (DEMO) return imagesDemo.get(id) ?? null;
  try { const s = await getDoc(doc(col("images"), id)); return s.exists() ? (s.data() as ImageDoc) : null; } catch { return null; }
}
export function supprimerImage(id: string) {
  if (DEMO) { imagesDemo.delete(id); return; }
  deleteDoc(doc(col("images"), id)).catch(signaler);
}

export function ecrireSujet(sujet: Sujet) {
  const { id, ...data } = sujet;
  if (DEMO) { etat.sujets = [...etat.sujets.filter((s) => s.id !== id), sujet]; prevenir(etat); return; }
  setDoc(doc(col("sujets"), id), data).catch(signaler);
  toucher();
}
// Supprimer un sujet : ses infos passent dans « À organiser », ses sous-sujets remontent d'un niveau.
export function supprimerSujet(id: string) {
  const sujet = etat.sujets.find((s) => s.id === id);
  const infos = etat.infos.filter((i) => i.sujetId === id);
  const enfants = etat.sujets.filter((s) => s.parentId === id);
  const parent = sujet?.parentId ?? null;
  if (DEMO) {
    etat.infos = etat.infos.map((i) => (i.sujetId === id ? { ...i, sujetId: null } : i));
    etat.sujets = etat.sujets.filter((s) => s.id !== id).map((s) => (s.parentId === id ? { ...s, parentId: parent } : s));
    prevenir(etat); return;
  }
  type Op = (b: ReturnType<typeof writeBatch>) => void;
  const ops: Op[] = [
    (b) => b.delete(doc(col("sujets"), id)),
    ...infos.map((i): Op => (b) => b.update(doc(col("infos"), i.id), { sujetId: null })),
    ...enfants.map((s): Op => (b) => b.update(doc(col("sujets"), s.id), { parentId: parent })),
  ];
  for (let n = 0; n < ops.length; n += 400) { // un lot Firestore = 500 écritures au plus
    const lot = writeBatch(db);
    ops.slice(n, n + 400).forEach((op) => op(lot));
    lot.commit().catch(signaler);
  }
  toucher();
}

function semerDemo() {
  const t = Date.now(), j = 86400000;
  etat.sujets = [
    { id: "s1", nom: "Voiture", couleur: "#e0322b", parentId: null, creeLe: t },
    { id: "s2", nom: "Science", couleur: "#3b82f6", parentId: null, creeLe: t },
    { id: "s3", nom: "Astronomie", couleur: "#7fb0ff", parentId: "s2", creeLe: t },
    { id: "s4", nom: "Boulot", couleur: "#ff6b5e", parentId: null, creeLe: t },
  ];
  const mk = (id: string, titre: string, texte: string, sujetId: string | null, importance: number, favori: boolean, age: number): Info =>
    ({ id, titre, texte, sujetId, importance, favori, liens: [], images: [], miniature: null, supprimeLe: null, cachee: false, chiffre: null, creeLe: t - age * j, consulteLe: t - age * j, modifieLe: t - age * j });
  etat.infos = [
    mk("i1", "Pression des pneus", "2,3 bars à l'avant, 2,1 à l'arrière. À vérifier à froid, une fois par mois.", "s1", 4, true, 0),
    mk("i2", "Vitesse de la lumière", "Environ 300 000 km/s dans le vide.", "s3", 3, false, 1),
    mk("i3", "Rouleaux de pièces", "2 € et 1 € : 25 pièces. 50, 20 et 10 cts : 40 pièces.", "s4", 5, true, 2),
    mk("i4", "Idée à ranger", "", null, 2, false, 3),
  ];
  etat.infos[0].liens = ["i3"]; etat.infos[1].liens = ["i1"];
  const n = Number(new URLSearchParams(location.search).get("demo"));
  if (n > 0) { // grand jeu d'essai pour vérifier la fluidité
    const coul = ["#e0322b", "#ff6b5e", "#ff9a8b", "#b3201b", "#7a1410", "#3b82f6", "#7fb0ff", "#1e4fae", "#c9c6c2", "#6b7078"];
    etat.sujets = Array.from({ length: 14 }, (_, k) => ({ id: "s" + k, nom: "Sujet " + (k + 1), couleur: coul[k % 10], parentId: k > 9 ? "s" + (k - 10) : null, creeLe: t + k }));
    etat.infos = Array.from({ length: n }, (_, k) => mk("i" + k, "Info " + k, "", Math.random() < 0.06 ? null : "s" + Math.floor(Math.random() ** 1.6 * 14), 1 + (k % 5), k % 9 === 0, k % 30));
    etat.infos.forEach((i, k) => { if (k % 4 === 0) i.liens = ["i" + Math.floor(Math.random() * n)]; });
  }
}
