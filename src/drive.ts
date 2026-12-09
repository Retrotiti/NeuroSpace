// Copie lisible de NeuroSpace dans le Google Drive d'Antoine.
// Un seul fichier texte, créé par l'appli et mis à jour à chaque changement.
// Avec l'autorisation « drive.file », l'appli ne voit QUE les fichiers qu'elle a créés.
import { doc, getDoc, runTransaction, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import type { Info, Sujet } from "./store";

// ID client OAuth « Web client (auto created by Google Service) » du projet neurospace-3b50e (non secret).
const clientId = "814128557356-vdt89g8kuk2pdd1r6o5d0i74iuo2kcth.apps.googleusercontent.com";
const trouverClientId = async () => clientId;
const PORTEE = "https://www.googleapis.com/auth/drive.file";
export const NOM_FICHIER = "NeuroSpace - ma mémoire.txt";

const lire = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const poser = (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* indisponible */ } };

let jeton = "", expire = 0;
try { const j = JSON.parse(lire("ns.drive.jeton") || "null"); if (j?.t) { jeton = j.t; expire = j.e; } } catch { /* rien */ }

export const configure = () => true;
export const active = () => lire("ns.drive") === "1";
export const activer = (oui: boolean) => { poser("ns.drive", oui ? "1" : null); if (!oui) { poser("ns.drive.empreinte", null); poser("ns.drive.date", null); } };
export const jetonValide = () => !!jeton && expire > Date.now() + 60_000;
export const derniereCopie = () => Number(lire("ns.drive.date")) || 0;

// ---------- Autorisation Google (Google Identity Services) ----------
let client: any = null, chargement: Promise<void> | null = null;
export function preparer(email: string): Promise<void> {
  if (!chargement) chargement = trouverClientId().then((id) => new Promise<void>((ok, ko) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => {
      client = (window as any).google.accounts.oauth2.initTokenClient({ client_id: id, scope: PORTEE, login_hint: email, callback: () => {} });
      ok();
    };
    s.onerror = () => ko(new Error("chargement"));
    document.head.append(s);
  })).catch((e) => { chargement = null; throw e; });
  return chargement;
}
export const pret = () => !!client;

// À appeler directement depuis un appui (sinon le navigateur bloque la fenêtre Google).
export function autoriser(premiereFois: boolean): Promise<void> {
  return new Promise((ok, ko) => {
    if (!client) { ko(new Error("pas-pret")); return; }
    client.callback = (r: any) => {
      if (r?.error) { ko(new Error(r.error)); return; }
      jeton = r.access_token; expire = Date.now() + (Number(r.expires_in) || 3600) * 1000;
      poser("ns.drive.jeton", JSON.stringify({ t: jeton, e: expire }));
      ok();
    };
    client.error_callback = (e: any) => ko(new Error(e?.type || "annule"));
    client.requestAccessToken({ prompt: premiereFois ? "consent" : "" });
  });
}

// ---------- Contenu du fichier ----------
const date = (t: number) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
export function texte(infos: Info[], sujets: Sujet[]): { corps: string; empreinte: string } {
  const parId = new Map(sujets.map((s) => [s.id, s]));
  const chemin = (id: string | null) => {
    const noms: string[] = []; let s = id ? parId.get(id) : undefined;
    for (let n = 0; s && n < 8; n++) { noms.unshift(s.nom); s = s.parentId ? parId.get(s.parentId) : undefined; }
    return noms.join(" › ");
  };
  const titres = new Map(infos.map((i) => [i.id, i.cachee ? "[info cachée]" : i.titre]));
  const groupes = new Map<string, Info[]>();
  for (const i of infos) {
    const g = chemin(i.sujetId) || "À organiser (sans sujet)";
    if (!groupes.has(g)) groupes.set(g, []);
    groupes.get(g)!.push(i);
  }
  const ordre = [...groupes.keys()].sort((a, b) => (a.startsWith("À organiser") ? 1 : b.startsWith("À organiser") ? -1 : a.localeCompare(b, "fr")));
  const lignes: string[] = [];
  for (const g of ordre) {
    lignes.push("", "", `==================== ${g.toUpperCase()} ====================`);
    for (const i of groupes.get(g)!.sort((a, b) => a.titre.localeCompare(b.titre, "fr"))) {
      lignes.push("");
      if (i.cachee) { lignes.push("### [Info cachée — contenu chiffré, lisible seulement dans l'appli]"); continue; }
      lignes.push(`### ${i.titre}`);
      lignes.push(`Sujet : ${chemin(i.sujetId) || "à organiser"} · Importance ${i.importance}/5${i.favori ? " · Favori" : ""} · Réf ${i.id.slice(0, 8)} · Créée le ${date(i.creeLe)} · Modifiée le ${date(i.modifieLe)}`);
      const liens = i.liens.map((l) => titres.get(l)).filter(Boolean);
      if (liens.length) lignes.push(`Liée à : ${liens.join(" ; ")}`);
      if (i.images?.length) lignes.push(`Images : ${i.images.length}`);
      if (i.texte) lignes.push(i.texte);
    }
  }
  const empreinte = lignes.join("\n");
  const entete = [
    "NEUROSPACE — MA MÉMOIRE",
    "Copie lisible de toutes mes connaissances, mise à jour automatiquement par l'appli NeuroSpace.",
    "Ne pas modifier ce fichier à la main : il est réécrit à chaque changement.",
    `Pour ajouter ou changer une info : document « ${NOM_BOITE} » (blocs ### AJOUT / ### MODIF, « Réf » = référence d'une info).`,
    `Dernière mise à jour : ${new Date().toLocaleString("fr-FR")} · ${infos.length} infos · ${sujets.length} sujets`,
  ];
  return { corps: entete.join("\n") + empreinte + "\n", empreinte };
}
export const dejaEnvoye = (empreinte: string) => lire("ns.drive.empreinte") === String(hash(empreinte));
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return h; };

// ---------- Envoi ----------
async function api(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${jeton}`, ...(init.headers || {}) } });
  if (r.status === 401) { jeton = ""; poser("ns.drive.jeton", null); throw new Error("jeton"); }
  return r;
}
// Écrit un fichier créé par l'appli (son id est partagé entre téléphone et PC dans users/{uid}/meta/drive).
async function ecrireFichier(uid: string, champ: "fichierId" | "sauvegardeId", nom: string, mime: string, description: string, corps: string) {
  if (!jetonValide()) throw new Error("jeton");
  const ref = doc(db, "users", uid, "meta", "drive");
  let id = (await getDoc(ref)).data()?.[champ] as string | undefined;
  if (id) {
    const r = await api(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": `${mime}; charset=UTF-8` }, body: corps });
    if (r.ok) return;
    if (r.status !== 404 && r.status !== 403) throw new Error("drive-" + r.status); // 404 : fichier supprimé, on le recrée
  }
  const b = "ns" + Math.random().toString(36).slice(2);
  const r = await api("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: nom, mimeType: mime, description })}\r\n--${b}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${corps}\r\n--${b}--`,
  });
  if (!r.ok) throw new Error("drive-" + r.status);
  id = (await r.json()).id as string;
  await setDoc(ref, { [champ]: id }, { merge: true });
}
export async function envoyer(uid: string, corps: string, empreinte: string) {
  await ecrireFichier(uid, "fichierId", NOM_FICHIER, "text/plain", "Copie lisible de NeuroSpace (mise à jour automatique)", corps);
  poser("ns.drive.empreinte", String(hash(empreinte)));
  poser("ns.drive.date", String(Date.now()));
}

// ---------- Sauvegarde complète (JSON) : infos brutes (cachées toujours chiffrées), sujets, coffre ----------
export const NOM_SAUVEGARDE = "NeuroSpace - sauvegarde.json";
export type Sauvegarde = { format: "neurospace-sauvegarde"; version: 1; date: number; par: "appli" | "robot"; infos: Info[]; sujets: Sujet[]; coffre: unknown | null };
export function sauvegarde(infos: Info[], sujets: Sujet[], coffre: unknown | null): { corps: string; empreinte: string } {
  const propres = infos.map(({ miniature, ...i }) => i); // les vignettes se recalculent
  const empreinte = JSON.stringify([propres, sujets, coffre]);
  const s: Sauvegarde = { format: "neurospace-sauvegarde", version: 1, date: Date.now(), par: "appli", infos: propres as Info[], sujets, coffre };
  return { corps: JSON.stringify(s), empreinte };
}
export const sauvegardeAJour = (empreinte: string) => lire("ns.drive.empreinteJson") === String(hash(empreinte));
export async function envoyerSauvegarde(uid: string, corps: string, empreinte: string) {
  await ecrireFichier(uid, "sauvegardeId", NOM_SAUVEGARDE, "application/json", "Sauvegarde complète de NeuroSpace (restauration)", corps);
  poser("ns.drive.empreinteJson", String(hash(empreinte)));
}
export async function lireSauvegarde(uid: string): Promise<Sauvegarde | null> {
  if (!jetonValide()) throw new Error("jeton");
  const id = (await getDoc(doc(db, "users", uid, "meta", "drive"))).data()?.sauvegardeId as string | undefined;
  if (!id) return null;
  const r = await api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { method: "GET" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("drive-" + r.status);
  const s = await r.json();
  return s?.format === "neurospace-sauvegarde" ? (s as Sauvegarde) : null;
}

// ---------- Boîte d'arrivée « NeuroSpace - à ajouter » (document Google créé par l'appli) ----------
// Claude y écrit avec son outil Google Docs ; l'appli le lit (export texte), puis le remet à zéro.
export const NOM_BOITE = "NeuroSpace - à ajouter";
const MIME_DOC = "application/vnd.google-apps.document";
async function idBoite(uid: string, modele: string): Promise<string> {
  const ref = doc(db, "users", uid, "meta", "drive");
  const id = (await getDoc(ref)).data()?.boiteId as string | undefined;
  if (id) {
    const r = await api(`https://www.googleapis.com/drive/v3/files/${id}?fields=trashed`, { method: "GET" });
    if (r.ok && !(await r.json()).trashed) return id;
    if (r.ok || r.status === 404) { /* supprimé : on le recrée */ } else throw new Error("drive-" + r.status);
  }
  const b = "ns" + Math.random().toString(36).slice(2);
  const r = await api("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: NOM_BOITE, mimeType: MIME_DOC, description: "Boîte d'arrivée de NeuroSpace : Claude y écrit des infos à ajouter" })}\r\n--${b}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${modele}\r\n--${b}--`,
  });
  if (!r.ok) throw new Error("drive-" + r.status);
  const nouveau = (await r.json()).id as string;
  await setDoc(ref, { boiteId: nouveau }, { merge: true });
  return nouveau;
}
const versionBoite = async (id: string) => {
  const r = await api(`https://www.googleapis.com/drive/v3/files/${id}?fields=version`, { method: "GET" });
  if (!r.ok) throw new Error("drive-" + r.status);
  return String((await r.json()).version);
};
// Lit la boîte (la crée au besoin). Renvoie le texte et la version, pour ne vider que si rien n'a bougé entre-temps.
export async function lireBoite(uid: string, modele: string): Promise<{ id: string; texte: string; version: string }> {
  if (!jetonValide()) throw new Error("jeton");
  const id = await idBoite(uid, modele);
  const version = await versionBoite(id);
  const r = await api(`https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=text/plain`, { method: "GET" });
  if (!r.ok) throw new Error("drive-" + r.status);
  return { id, texte: await r.text(), version };
}
export async function viderBoite(id: string, version: string, modele: string): Promise<boolean> {
  if ((await versionBoite(id)) !== version) return false; // un ajout est arrivé pendant la lecture : on videra la prochaine fois
  const r = await api(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: modele });
  return r.ok;
}
// Marque des ajouts comme faits (une transaction : deux appareils ouverts n'ajoutent pas deux fois la même info).
export async function reserverAjouts(uid: string, cles: string[]): Promise<Set<string>> {
  const ref = doc(db, "users", uid, "meta", "boite");
  return runTransaction(db, async (t) => {
    const faits: string[] = ((await t.get(ref)).data()?.faits as string[]) ?? [];
    const neufs = cles.filter((c, k) => !faits.includes(c) && cles.indexOf(c) === k);
    if (neufs.length) t.set(ref, { faits: [...faits, ...neufs].slice(-300) }, { merge: true });
    return new Set(neufs);
  });
}
