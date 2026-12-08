// Copie lisible de NeuroSpace dans le Google Drive d'Antoine.
// Un seul fichier texte, créé par l'appli et mis à jour à chaque changement.
// Avec l'autorisation « drive.file », l'appli ne voit QUE les fichiers qu'elle a créés.
import { doc, getDoc, setDoc } from "firebase/firestore";
import { app, db } from "./firebase";
import type { Info, Sujet } from "./store";

// L'ID client OAuth (« Web client (auto created by Google Service) ») est lu dans la configuration publique
// du projet Firebase : c'est celui de la connexion Google. Rien à recopier à la main.
let clientId = (() => { try { return localStorage.getItem("ns.drive.client") || ""; } catch { return ""; } })();
async function trouverClientId(): Promise<string> {
  if (clientId) return clientId;
  const r = await fetch(`https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${app.options.apiKey}`);
  const j = await r.json();
  const g = (j.idpConfig || []).find((x: any) => String(x.provider).toLowerCase().startsWith("google"));
  if (!g?.clientId) throw new Error("client-id");
  clientId = g.clientId; poser("ns.drive.client", clientId);
  return clientId;
}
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
      lignes.push(`Sujet : ${chemin(i.sujetId) || "à organiser"} · Importance ${i.importance}/5${i.favori ? " · Favori" : ""} · Créée le ${date(i.creeLe)} · Modifiée le ${date(i.modifieLe)}`);
      const liens = i.liens.map((l) => titres.get(l)).filter(Boolean);
      if (liens.length) lignes.push(`Liée à : ${liens.join(" ; ")}`);
      if (i.texte) lignes.push(i.texte);
    }
  }
  const empreinte = lignes.join("\n");
  const entete = [
    "NEUROSPACE — MA MÉMOIRE",
    "Copie lisible de toutes mes connaissances, mise à jour automatiquement par l'appli NeuroSpace.",
    "Ne pas modifier ce fichier à la main : il est réécrit à chaque changement.",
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
export async function envoyer(uid: string, corps: string, empreinte: string) {
  if (!jetonValide()) throw new Error("jeton");
  const ref = doc(db, "users", uid, "meta", "drive"); // l'id du fichier est partagé entre téléphone et PC
  let id = (await getDoc(ref)).data()?.fichierId as string | undefined;
  let fait = false;
  if (id) {
    const r = await api(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: corps });
    if (r.ok) fait = true;
    else if (r.status !== 404 && r.status !== 403) throw new Error("drive-" + r.status); // 404 : fichier supprimé, on le recrée
  }
  if (!fait) {
    const b = "ns" + Math.random().toString(36).slice(2);
    const meta = { name: NOM_FICHIER, mimeType: "text/plain", description: "Copie lisible de NeuroSpace (mise à jour automatique)" };
    const r = await api("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${b}` },
      body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${corps}\r\n--${b}--`,
    });
    if (!r.ok) throw new Error("drive-" + r.status);
    id = (await r.json()).id as string;
    await setDoc(ref, { fichierId: id }, { merge: true });
  }
  poser("ns.drive.empreinte", String(hash(empreinte)));
  poser("ns.drive.date", String(Date.now()));
}
