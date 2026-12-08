// Le coffre des infos cachées.
// - Une clé maîtresse aléatoire (AES-GCM 256 bits) chiffre le titre et le texte des infos cachées, sur l'appareil.
// - Cette clé n'est jamais envoyée en clair : elle est rangée « verrouillée » dans users/{uid}/meta/coffre,
//   une fois par le code (PBKDF2, 600 000 tours) et une fois par empreinte (passkey avec l'extension PRF).
// - Code oublié ET empreinte perdue = infos cachées illisibles pour toujours. C'est voulu.
import { doc, getDoc, getDocFromServer, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import { DEMO } from "./store";

type Env = { iv: string; ct: string };
type Empreinte = { id: string; env: Env; creeLe: number; appareil: string };
type Coffre = { version: 1; sel: string; iter: number; parCode: Env; prfSel: string; empreintes: Empreinte[] };

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u: ArrayBuffer | Uint8Array) => { let s = ""; for (const b of new Uint8Array(u)) s += String.fromCharCode(b); return btoa(s); };
const deB64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hasard = (n: number): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(n));
const ITER = 600_000;

async function sceller(cle: CryptoKey, data: Uint8Array<ArrayBuffer>, lie?: string): Promise<Env> {
  const iv = hasard(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, ...(lie ? { additionalData: enc.encode(lie) } : {}) }, cle, data);
  return { iv: b64(iv), ct: b64(ct) };
}
async function desceller(cle: CryptoKey, e: Env, lie?: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(e.iv), ...(lie ? { additionalData: enc.encode(lie) } : {}) }, cle, deB64(e.ct)));
}
async function cleDuCode(code: string, sel: string, iter: number) {
  const base = await crypto.subtle.importKey("raw", enc.encode(code.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: deB64(sel), iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function cleDuSecret(secret: ArrayBuffer) {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: enc.encode("neurospace-coffre-v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// ---------- État ----------
let uid = "", coffre: Coffre | null = null, charge = false, erreur = false;
let brut: Uint8Array<ArrayBuffer> | null = null; // clé maîtresse en clair, seulement tant que c'est déverrouillé
let cle: CryptoKey | null = null;
const ref = () => doc(db, "users", uid, "meta", "coffre");
const sauver = (c: Coffre) => (DEMO ? Promise.resolve() : setDoc(ref(), c));

export async function charger(u: string) {
  uid = u; verrouiller(); coffre = null; charge = false; erreur = false;
  if (DEMO) { charge = true; return; } // mode démo : coffre en mémoire seulement
  // Hors ligne sans copie locale : on ne sait pas s'il existe déjà un coffre, donc on ne propose pas d'en créer un.
  try { coffre = ((await getDoc(ref())).data() as Coffre) ?? null; } catch { erreur = true; }
  charge = true;
}
export const pret = () => charge && !erreur;
export const enErreur = () => erreur;
export const configure = () => !!coffre;
export const ouvert = () => !!cle;
export const nbEmpreintes = () => coffre?.empreintes.length ?? 0;
export const exporter = () => (coffre ? JSON.parse(JSON.stringify(coffre)) : null); // clés verrouillées : sans danger dans une sauvegarde
// Remet un coffre sauvegardé, seulement s'il n'y en a aucun (jamais écraser des clés existantes).
export async function restaurer(c: unknown) {
  if (coffre || !c || typeof c !== "object" || (c as Coffre).version !== 1) return false;
  if (!DEMO) { const ex = await getDocFromServer(ref()); if (ex.exists()) { coffre = ex.data() as Coffre; return false; } }
  await sauver(c as Coffre); coffre = c as Coffre; erreur = false; charge = true;
  return true;
}
export const empreintePossible = () => typeof PublicKeyCredential !== "undefined" && !!navigator.credentials?.create;

async function poserCle(raw: Uint8Array<ArrayBuffer>) {
  brut = raw;
  cle = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export function verrouiller() {
  brut?.fill(0); brut = null; cle = null;
}

// ---------- Code ----------
export async function creer(code: string) {
  if (!DEMO) { // jamais écraser un coffre existant (ses infos cachées deviendraient illisibles)
    const ex = await getDocFromServer(ref());
    if (ex.exists()) { coffre = ex.data() as Coffre; throw new Error("existe"); }
  }
  const raw = hasard(32), sel = hasard(16);
  const c: Coffre = { version: 1, sel: b64(sel), iter: ITER, parCode: await sceller(await cleDuCode(code, b64(sel), ITER), raw), prfSel: b64(hasard(32)), empreintes: [] };
  await sauver(c);
  coffre = c; await poserCle(raw);
}
export async function ouvrirAvecCode(code: string) {
  if (!coffre) throw new Error("non-configure");
  let raw: Uint8Array<ArrayBuffer>;
  try { raw = await desceller(await cleDuCode(code, coffre.sel, coffre.iter), coffre.parCode); } catch { throw new Error("code"); }
  await poserCle(raw);
}
export async function changerCode(code: string) {
  if (!coffre || !brut) throw new Error("verrouille");
  const sel = b64(hasard(16));
  const c: Coffre = { ...coffre, sel, iter: ITER, parCode: await sceller(await cleDuCode(code, sel, ITER), brut) };
  await sauver(c); coffre = c;
}

// ---------- Empreinte (passkey + PRF) ----------
async function secretPrf(ids: string[]): Promise<{ id: string; secret: ArrayBuffer }> {
  const a = (await navigator.credentials.get({ publicKey: {
    challenge: hasard(32), userVerification: "required", timeout: 60000,
    allowCredentials: ids.map((id) => ({ type: "public-key" as const, id: deB64(id) })),
    extensions: { prf: { eval: { first: deB64(coffre!.prfSel) } } } as any,
  } })) as PublicKeyCredential | null;
  const secret = (a?.getClientExtensionResults() as any)?.prf?.results?.first as ArrayBuffer | undefined;
  if (!a || !secret) throw new Error("prf");
  return { id: b64(a.rawId), secret };
}
export async function ajouterEmpreinte(email: string) {
  if (!coffre || !brut) throw new Error("verrouille");
  const cred = (await navigator.credentials.create({ publicKey: {
    rp: { name: "NeuroSpace" },
    user: { id: new Uint8Array(enc.encode(uid).slice(0, 64)), name: email, displayName: `NeuroSpace (${email})` },
    challenge: hasard(32), timeout: 60000,
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    extensions: { prf: { eval: { first: deB64(coffre.prfSel) } } } as any,
  } })) as PublicKeyCredential | null;
  if (!cred) throw new Error("annule");
  const ext = cred.getClientExtensionResults() as any, id = b64(cred.rawId);
  if (ext?.prf?.enabled === false) throw new Error("prf");
  // Certains appareils donnent le secret dès la création, d'autres seulement à la première utilisation.
  const secret: ArrayBuffer = ext?.prf?.results?.first ?? (await secretPrf([id])).secret;
  const e: Empreinte = { id, env: await sceller(await cleDuSecret(secret), brut), creeLe: Date.now(), appareil: /android/i.test(navigator.userAgent) ? "Téléphone" : "Ordinateur" };
  const c: Coffre = { ...coffre, empreintes: [...coffre.empreintes, e] };
  await sauver(c); coffre = c;
}
export async function ouvrirAvecEmpreinte() {
  if (!coffre?.empreintes.length) throw new Error("aucune");
  const { id, secret } = await secretPrf(coffre.empreintes.map((e) => e.id));
  const e = coffre.empreintes.find((x) => x.id === id);
  if (!e) throw new Error("inconnue");
  await poserCle(await desceller(await cleDuSecret(secret), e.env));
}

// ---------- Octets bruts (images des infos cachées) ----------
export async function chiffrerOctets(lie: string, data: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!cle) throw new Error("verrouille");
  return JSON.stringify(await sceller(cle, data, lie));
}
export async function dechiffrerOctets(lie: string, chiffre: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!cle) throw new Error("verrouille");
  return desceller(cle, JSON.parse(chiffre), lie);
}

// ---------- Contenu des infos cachées (lié à l'id de l'info : impossible de l'échanger avec une autre) ----------
export async function chiffrer(id: string, titre: string, texte: string): Promise<string> {
  if (!cle) throw new Error("verrouille");
  return JSON.stringify(await sceller(cle, enc.encode(JSON.stringify({ titre, texte })), id));
}
export async function dechiffrer(id: string, chiffre: string): Promise<{ titre: string; texte: string }> {
  if (!cle) throw new Error("verrouille");
  const o = JSON.parse(dec.decode(await desceller(cle, JSON.parse(chiffre), id)));
  return { titre: String(o.titre ?? ""), texte: String(o.texte ?? "") };
}
