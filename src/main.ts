import "./style.css";
import { registerSW } from "virtual:pwa-register";
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut } from "firebase/auth";
import { auth, googleProvider } from "./firebase";
import * as store from "./store";
import type { Etat, Info, Sujet } from "./store";
import { fond } from "./background";
import { creerCerveau } from "./brain";
import * as drive from "./drive";
import * as coffre from "./coffre";
import * as riche from "./texte";
import * as images from "./images";
import * as sons from "./sons";
import * as boite from "./boite";

registerSW({ immediate: true });

const VERSION = "v0.17 · Demander à Claude";
const PALETTE = ["#e0322b", "#ff6b5e", "#ff9a8b", "#b3201b", "#7a1410", "#3b82f6", "#7fb0ff", "#1e4fae", "#c9c6c2", "#6b7078"];
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $("app"), feuilleEl = $("feuille"), toastEl = $("toast");
const arrierePlan = fond($<HTMLCanvasElement>("bg"));

// ---------- Style (ordinateur / classique), mémorisé sur l'appareil ----------
type Style = "terminal" | "classic";
const lireStyle = (): Style => { try { return (localStorage.getItem("ns.style") as Style) || "terminal"; } catch { return "terminal"; } };
const poserStyle = (s: Style) => { document.documentElement.dataset.style = s; try { localStorage.setItem("ns.style", s); } catch { /* indisponible */ } };
poserStyle(lireStyle());
const ECRANS: [string, string][] = [["rouge", "Rouge"], ["vert", "Phosphore vert"], ["ambre", "Ambre"], ["bleu", "Bleu IBM"]];
const BALAYAGES: [string, string][] = [["fort", "Fortes"], ["leger", "Légères"], ["aucun", "Aucune"]];
const reglageEcran = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const poserEcran = (k: "ecran" | "balayage", v: string) => { document.documentElement.dataset[k] = v; try { localStorage.setItem("ns." + k, v); } catch { /* rien */ } };
poserEcran("ecran", reglageEcran("ns.ecran", "rouge"));
poserEcran("balayage", reglageEcran("ns.balayage", "fort"));

// ---------- État de l'écran ----------
type Liste = "toutes" | "recentes" | "favoris" | "organiser";
type Feuille =
  | null
  | { type: "info"; id: string | null; mode: "lecture" | "ecriture"; importance: number; favori: boolean; cachee: boolean; supprimee: boolean; brouillon?: { titre: string; texte: string };
      images: string[]; ajoutees: string[]; idPrevu?: string; retenir?: boolean } // images : liste en cours d'édition ; ajoutees : créées pendant cette édition
  | { type: "verrou"; ensuite: string | null } // déverrouiller, puis ouvrir cette info
  | { type: "sujets"; edition: string | null; couleur: string } // edition : id, "nouveau" ou null (liste)
  | { type: "reglages" }
  | { type: "console" }
  | { type: "corbeille" }
  | { type: "historique"; id: string; versions: store.Version[] | null; ouverte: number }
  | { type: "restauration"; sauvegarde: drive.Sauvegarde }
  | { type: "revision"; cartes: string[]; i: number; montree: boolean; savais: number; oublie: number };

let compte: { uid: string; email: string } | null = null;
let authPret = false, connexionEnCours = false, erreurConnexion = "";
let etat: Etat = store.vide();
let liste: Liste = "toutes";
let filtreSujet: string | null = null;
let feuille: Feuille = null;
// Recherche et filtres (étape 3)
let recherche = "";
let impMin = 0; // 0 = toutes, sinon importance minimale
let periode = 0; // 0 = toujours, sinon nombre de jours
let filtresOuverts = false;
let resultatsMasques = false; // dans le cerveau, après avoir choisi un résultat

// ---------- Cerveau ----------
const memo = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const noter = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* indisponible */ } };
let vue = memo("ns.vue", "cerveau") as "cerveau" | "liste";
let troisD = memo("ns.3d", "0") === "1";
let selection: string | null = null; // info choisie dans le cerveau
let liaison = false; // mode « relier » : toucher une autre info crée ou retire le lien
const cerveau = creerCerveau($<HTMLCanvasElement>("cerveau"), surTouche);
cerveau.mode(troisD);

function majCerveau() {
  const actif = !!compte && vue === "cerveau" && !feuille;
  cerveau.activer(actif);
  if (!actif) return;
  if (selection && !etat.infos.some((i) => i.id === selection)) { selection = null; liaison = false; }
  cerveau.selection(selection);
  cerveau.filtre(filtreSujet && sujetDe(filtreSujet) ? descendants(filtreSujet) : null);
  cerveau.garder(chercheActive() ? new Set(filtrer(etat.infos).map((r) => r.i.id)) : null);
}
function surTouche(t: { id: string; info: boolean } | null) {
  if (!t) { if (!liaison) selection = null; }
  else if (!t.info) filtreSujet = filtreSujet === t.id ? null : t.id; // toucher un noyau met son amas en avant
  else if (liaison && selection && t.id !== selection) basculerLien(selection, t.id);
  else selection = t.id;
  rendre();
}
// Un lien vaut dans les deux sens, quel que soit le côté où il est rangé.
function voisins(id: string): Info[] {
  const moi = etat.infos.find((i) => i.id === id);
  return etat.infos.filter((i) => i.id !== id && (i.liens.includes(id) || !!moi?.liens.includes(i.id)));
}
function basculerLien(a: string, b: string) {
  const A = etat.infos.find((i) => i.id === a), B = etat.infos.find((i) => i.id === b);
  if (!A || !B || a === b) return;
  if (A.liens.includes(b) || B.liens.includes(a)) {
    if (A.liens.includes(b)) store.majInfo(a, { liens: A.liens.filter((x) => x !== b) });
    if (B.liens.includes(a)) store.majInfo(b, { liens: B.liens.filter((x) => x !== a) });
    toast("Lien retiré");
  } else { store.majInfo(a, { liens: [...A.liens, b] }); toast("Infos reliées"); sons.synapse(); }
}
const simple = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const esc = (s: string) => s.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]!));
const val = (id: string) => ($<HTMLInputElement>(id)?.value ?? "");

let minuterie = 0;
let actionToast: (() => void) | null = null;
function toast(texte: string, action?: { libelle: string; faire: () => void }) {
  toastEl.innerHTML = esc(texte) + (action ? ` <button data-act="toast-action">${esc(action.libelle)}</button>` : "");
  actionToast = action?.faire ?? null;
  toastEl.classList.toggle("action", !!action);
  toastEl.classList.add("vu");
  clearTimeout(minuterie);
  minuterie = window.setTimeout(() => { toastEl.classList.remove("vu", "action"); actionToast = null; }, action ? 5000 : 2200);
}

// ---------- Sujets : arbre et descendants ----------
function arbre(): { s: Sujet; niv: number }[] {
  const ids = new Set(etat.sujets.map((s) => s.id));
  const enfants = new Map<string | null, Sujet[]>();
  for (const s of etat.sujets) {
    const p = s.parentId && s.parentId !== s.id && ids.has(s.parentId) ? s.parentId : null;
    if (!enfants.has(p)) enfants.set(p, []);
    enfants.get(p)!.push(s);
  }
  const sortie: { s: Sujet; niv: number }[] = [], vus = new Set<string>();
  const visiter = (p: string | null, niv: number) => {
    for (const s of (enfants.get(p) || []).sort((a, b) => a.nom.localeCompare(b.nom, "fr"))) {
      if (vus.has(s.id)) continue;
      vus.add(s.id); sortie.push({ s, niv }); visiter(s.id, niv + 1);
    }
  };
  visiter(null, 0);
  for (const s of etat.sujets) if (!vus.has(s.id)) sortie.push({ s, niv: 0 }); // boucle éventuelle
  return sortie;
}
function descendants(id: string): Set<string> {
  const r = new Set([id]);
  for (let ajout = true; ajout; ) {
    ajout = false;
    for (const s of etat.sujets) if (s.parentId && r.has(s.parentId) && !r.has(s.id)) { r.add(s.id); ajout = true; }
  }
  return r;
}
const sujetDe = (id: string | null) => (id ? etat.sujets.find((s) => s.id === id) : undefined);
const sansSujet = (i: Info) => !sujetDe(i.sujetId);

function creerSujet(nom: string, parentId: string | null, couleur?: string): string {
  const existe = etat.sujets.find((s) => s.nom.toLowerCase() === nom.toLowerCase());
  if (existe) return existe.id;
  const id = store.nouvelId("sujets");
  store.ecrireSujet({ id, nom, couleur: couleur || PALETTE[etat.sujets.length % PALETTE.length], parentId, creeLe: Date.now() });
  return id;
}

// ---------- Listes ----------
// ---------- Recherche : mots sans accents, tous obligatoires ; titre > sujet > texte ----------
const mots = () => simple(recherche).split(/\s+/).filter(Boolean);
const nbFiltres = () => (impMin ? 1 : 0) + (periode ? 1 : 0);
const chercheActive = () => mots().length > 0 || nbFiltres() > 0;
function filtrer(l: Info[]): { i: Info; score: number }[] {
  const m = mots(), depuis = periode ? Date.now() - periode * 86400000 : 0;
  const r: { i: Info; score: number }[] = [];
  for (const i of l) {
    if (impMin && i.importance < impMin) continue;
    if (depuis && Math.max(i.creeLe, i.consulteLe, i.modifieLe) < depuis) continue;
    if (m.length && i.cachee && !clair.has(i.id)) continue; // une info verrouillée ne se cherche pas
    let score = 0;
    if (m.length) {
      const t = simple(i.titre), s = simple(sujetDe(i.sujetId)?.nom ?? ""), x = simple(i.texte);
      for (const mot of m) {
        if (t.includes(mot)) score += t.startsWith(mot) ? 6 : 4;
        else if (s.includes(mot)) score += 2;
        else if (x.includes(mot)) score += 1;
        else { score = -1; break; }
      }
      if (score < 0) continue;
    }
    r.push({ i, score: score + i.importance * 0.1 });
  }
  return r;
}
function visibles(): Info[] {
  let l = etat.infos;
  if (liste === "favoris") l = l.filter((i) => i.favori);
  if (liste === "organiser") l = l.filter(sansSujet);
  else if (filtreSujet) { const ids = descendants(filtreSujet); l = l.filter((i) => i.sujetId && ids.has(i.sujetId)); }
  const r = filtrer(l);
  if (mots().length) return r.sort((a, b) => b.score - a.score || b.i.modifieLe - a.i.modifieLe).map((x) => x.i);
  const res = r.map((x) => x.i);
  if (liste === "recentes") return res.sort((a, b) => b.consulteLe - a.consulteLe).slice(0, 30);
  return res.sort((a, b) => b.modifieLe - a.modifieLe);
}
// Met en valeur les mots trouvés, accents compris (« heritage » surligne « héritage »).
function surligner(t: string, m = mots()): string {
  if (!m.length) return esc(t);
  let norm = ""; const pos: number[] = [];
  for (let k = 0; k < t.length; k++) for (const ch of simple(t[k])) { norm += ch; pos.push(k); }
  const marque = new Array<boolean>(t.length).fill(false);
  for (const mot of m) for (let i = norm.indexOf(mot); i >= 0; i = norm.indexOf(mot, i + mot.length)) for (let j = i; j < i + mot.length; j++) marque[pos[j]] = true;
  let out = "", dans = false;
  for (let k = 0; k < t.length; k++) {
    if (marque[k] !== dans) { out += marque[k] ? "<mark>" : "</mark>"; dans = marque[k]; }
    out += esc(t[k]);
  }
  return out + (dans ? "</mark>" : "");
}
// Extrait du texte autour du premier mot trouvé.
function extrait(t: string): string {
  const m = mots(), n = simple(t);
  let p = -1;
  for (const mot of m) { const i = n.indexOf(mot); if (i >= 0 && (p < 0 || i < p)) p = i; }
  if (p < 60) return surligner(t.slice(0, 160), m);
  const debut = t.lastIndexOf(" ", p - 40) + 1 || p - 40;
  return "…" + surligner(t.slice(debut, debut + 160), m);
}
const jour = (t: number) => {
  const d = new Date(t), n = new Date();
  if (d.toDateString() === n.toDateString()) return "aujourd'hui";
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) });
};
const points = (n: number) => `<span class="imp" aria-label="Importance ${n} sur 5">${"<i class='p'></i>".repeat(n)}${"<i></i>".repeat(5 - n)}</span>`;

function synchro(): { cls: string; texte: string } {
  if (etat.erreur) return { cls: "warn", texte: etat.erreur === "permission-denied" ? "Accès refusé (règles)" : "Erreur de synchro" };
  if (!navigator.onLine) return { cls: "", texte: etat.enAttente ? "Hors ligne · en attente" : "Hors ligne" };
  if (etat.enAttente) return { cls: "bleu", texte: "Synchro en cours" };
  return { cls: "ok", texte: "Synchronisé" };
}

// ---------- Écran principal ----------
// Si l'écran est redessiné pendant la frappe (synchro…), on rend le clavier et le curseur au champ de recherche.
function rendre() {
  const actif = document.activeElement as HTMLInputElement | null;
  const garde = actif?.id === "q" ? { debut: actif.selectionStart, fin: actif.selectionEnd } : null;
  rendreBrut();
  if (garde) { const q = $<HTMLInputElement>("q"); if (q) { q.focus(); try { q.setSelectionRange(garde.debut, garde.fin); } catch { /* rien */ } } }
}
function rendreBrut() {
  arrierePlan.activer(!compte);
  majCerveau();
  const enCerveau = !!compte && vue === "cerveau";
  app.classList.toggle("cerveau", enCerveau);
  if (!authPret) { app.innerHTML = `<p class="vide">Chargement…</p>`; return; }
  if (!compte) { rendreConnexion(); return; }
  const sy = synchro();
  const nb = { toutes: etat.infos.length, favoris: etat.infos.filter((i) => i.favori).length, organiser: etat.infos.filter(sansSujet).length };
  const onglet = (v: Liste, nom: string, n?: number) =>
    `<button data-act="liste" data-v="${v}" aria-pressed="${liste === v}">${nom}${n === undefined ? "" : ` <span>${n}</span>`}</button>`;
  const tete = `
    <header class="haut">
      <div class="ligne">
        <h1>Neuro<b>Space</b></h1>
        <span class="sync" title="${sy.texte}"><span class="dot ${sy.cls}"></span><span class="st">${sy.texte}</span></span>
        ${driveEtat === "a-autoriser" || driveEtat === "erreur" ? `<button class="rond nuage" data-act="drive-maj" aria-label="Mettre à jour la copie Drive">☁</button>` : ""}
        ${coffre.ouvert() ? `<button class="rond" data-act="verrouiller" aria-label="Verrouiller les infos cachées">🔓</button>` : ""}
        <button class="rond" data-act="console" aria-label="Console de commandes">&gt;_</button>
        <button class="rond" data-act="vue" aria-label="${enCerveau ? "Afficher la liste" : "Afficher le cerveau"}">${enCerveau ? "☰" : "◉"}</button>
        <button class="rond" data-act="reglages" aria-label="Réglages">⚙</button>
      </div>
      ${enCerveau ? "" : `<nav class="defile onglets" aria-label="Listes">
        ${onglet("toutes", "Toutes", nb.toutes)}${onglet("recentes", "Récentes")}${onglet("favoris", "Favoris", nb.favoris)}${onglet("organiser", "À organiser", nb.organiser)}
      </nav>`}
      <form class="recherche" id="f-q" role="search">
        <span aria-hidden="true">⌕</span>
        <input id="q" type="search" value="${esc(recherche)}" placeholder="Rechercher…" autocomplete="off" enterkeyhint="search" aria-label="Rechercher">
        <button type="button" data-act="filtres" aria-pressed="${filtresOuverts}" aria-expanded="${filtresOuverts}">Filtres${nbFiltres() ? ` <span>${nbFiltres()}</span>` : ""}</button>
      </form>
      ${filtresOuverts ? `<div class="filtres">
        <div class="etiquette">Importance minimale<div class="defile choix">${[0, 2, 3, 4, 5].map((n) => `<button data-act="imp" data-v="${n}" aria-pressed="${impMin === n}">${n ? `${n} et +` : "Toutes"}</button>`).join("")}</div></div>
        <div class="etiquette">Créée ou consultée<div class="defile choix">${([[0, "Toujours"], [1, "Aujourd'hui"], [7, "7 jours"], [30, "30 jours"], [365, "1 an"]] as [number, string][]).map(([n, t]) => `<button data-act="periode" data-v="${n}" aria-pressed="${periode === n}">${t}</button>`).join("")}</div></div>
        ${nbFiltres() || recherche ? `<button class="lien-btn" data-act="raz">Tout effacer</button>` : ""}
      </div>` : ""}
      <div class="defile puces" aria-label="Sujets">
        ${arbre().map(({ s, niv }) => `<button data-act="sujet" data-id="${s.id}" aria-pressed="${filtreSujet === s.id && (enCerveau || liste !== "organiser")}" style="--c:${esc(s.couleur)}"><i></i>${niv ? "› " : ""}${esc(s.nom)}</button>`).join("")}
        <button data-act="sujets" class="gerer">${etat.sujets.length ? "Gérer" : "+ Créer un sujet"}</button>
      </div>
    </header>`;
  const plus = `<button class="fab" data-act="nouvelle" aria-label="Nouvelle info">+</button>`;
  const vide = "Ton cerveau est vide pour l'instant.<br>Appuie sur + pour noter ta première info.";

  if (enCerveau) {
    const sel = selection ? etat.infos.find((i) => i.id === selection) : undefined;
    let carte = "";
    if (sel) {
      const s = sujetDe(sel.sujetId), nv = voisins(sel.id).length;
      carte = `<section class="carte" style="--c:${s ? esc(s.couleur) : "var(--line)"}">
        ${liaison
          ? `<p class="t">Relier « ${esc(sel.titre)} »</p><p class="x">Touche une autre info dans le cerveau pour la relier ou la délier.</p>`
          : `${sel.miniature ? `<img class="carte-mini" src="${esc(sel.miniature)}" alt="">` : ""}<p class="t">${esc(sel.titre)}</p>${sel.texte ? `<p class="x">${esc(riche.simplifier(sel.texte).slice(0, 160))}</p>` : ""}
             <p class="m">${s ? esc(s.nom) : "À organiser"} ${points(sel.importance)} ${nv} lien${nv > 1 ? "s" : ""}</p>`}
        <div class="ligne">
          <button class="primaire" data-act="ouvrir" data-id="${sel.id}">Ouvrir</button>
          <button data-act="relier" aria-pressed="${liaison}">${liaison ? "Terminer" : "Relier"}</button>
          <button class="rond" data-act="deselect" aria-label="Fermer">✕</button>
        </div></section>`;
    }
    app.innerHTML = `${tete}
      ${htmlRappels()}
      <div id="zone">${htmlZoneCerveau()}</div>
      ${etat.pret && !etat.infos.length ? `<p class="vide">${vide}</p>` : ""}
      <div class="outils">
        <button data-act="dim" aria-label="Basculer entre 2D et 3D">${troisD ? "3D" : "2D"}</button>
        <button data-act="recentrer" aria-label="Recentrer la vue">◎</button>
      </div>${carte}${plus}`;
    return;
  }

  app.innerHTML = `${tete}${htmlRappels()}<div id="zone">${htmlZoneListe()}</div>${plus}`;
}

// Zones mises à jour seules pendant la frappe (le champ de recherche garde le clavier ouvert).
function htmlZoneListe(): string {
  const l = visibles();
  if (!l.length) {
    const t = !etat.pret ? "Chargement…"
      : etat.infos.length === 0 ? "Ton cerveau est vide pour l'instant.<br>Appuie sur + pour noter ta première info."
      : chercheActive() ? "Aucune info ne correspond.<br>Essaie un autre mot ou retire un filtre."
      : liste === "organiser" ? "Rien à organiser : toutes tes infos ont un sujet."
      : "Aucune info ici.";
    return `${questionClaude()}<p class="vide">${t}</p>`;
  }
  const m = mots();
  const ranger = liste === "organiser" && !chercheActive() ? boutonClaude("claude-ranger", "Demander à Claude de ranger ces infos") : "";
  return `${questionClaude()}${ranger}${chercheActive() ? `<p class="compte">${l.length} résultat${l.length > 1 ? "s" : ""}</p>` : ""}<ul class="infos">${l.map((i) => {
    const s = sujetDe(i.sujetId);
    return `<li style="--c:${s ? esc(s.couleur) : "var(--line)"}">
      <button class="corps" data-act="ouvrir" data-id="${i.id}">
        <span class="t">${surligner(i.titre, m)}</span>
        ${i.texte ? `<span class="x">${extrait(riche.simplifier(i.texte))}</span>` : ""}
        <span class="m">${s ? surligner(s.nom, m) : "À organiser"} ${points(i.importance)} ${jour(liste === "recentes" ? i.consulteLe : i.modifieLe)}</span>
      </button>
      ${i.miniature ? `<img class="mini" src="${esc(i.miniature)}" alt="" data-act="ouvrir" data-id="${i.id}">` : i.images.length ? `<span class="mini vide" aria-hidden="true">${i.cachee ? "🔒" : "▣"}</span>` : ""}
      <button class="etoile" data-act="favori" data-id="${i.id}" aria-pressed="${i.favori}" aria-label="Favori">${i.favori ? "★" : "☆"}</button>
    </li>`;
  }).join("")}</ul>`;
}
function htmlZoneCerveau(): string {
  const term = lireStyle() === "terminal", n = nbLiens();
  if (!chercheActive()) return `<p class="bandeau"><b>${term ? "Mode mémoire spatiale" : "Cerveau"}</b><span>${troisD ? "3D" : "2D"} · ${etat.infos.length} info${etat.infos.length > 1 ? "s" : ""} · ${n} lien${n > 1 ? "s" : ""}</span></p>`;
  const r = filtrer(etat.infos).sort((a, b) => b.score - a.score || b.i.modifieLe - a.i.modifieLe);
  return `<p class="bandeau"><b>${term ? "Recherche" : "Recherche"}</b><span>${r.length} résultat${r.length > 1 ? "s" : ""} allumé${r.length > 1 ? "s" : ""}</span></p>
    ${resultatsMasques ? "" : questionClaude()}
    ${resultatsMasques || !mots().length || !r.length ? "" : `<ul class="resultats">${r.slice(0, 6).map(({ i }) =>
      `<li><button data-act="aller" data-id="${i.id}" style="--c:${esc(sujetDe(i.sujetId)?.couleur ?? "var(--line)")}"><i></i><span>${surligner(i.titre)}</span></button></li>`).join("")}
      ${r.length > 6 ? `<li class="plus">+ ${r.length - 6} autre${r.length - 6 > 1 ? "s" : ""} dans le cerveau</li>` : ""}</ul>`}`;
}
function majZone() {
  const z = $("zone");
  if (!z) return;
  z.innerHTML = vue === "cerveau" ? htmlZoneCerveau() : htmlZoneListe();
  majCerveau();
}
document.addEventListener("input", (e) => {
  if ((e.target as HTMLElement).id !== "q") return;
  recherche = (e.target as HTMLInputElement).value; resultatsMasques = false; selection = null; liaison = false;
  const carte = app.querySelector(".carte"); if (carte) carte.remove();
  majZone();
});
document.addEventListener("submit", (e) => {
  if ((e.target as HTMLElement).id !== "f-q") return;
  e.preventDefault(); $<HTMLInputElement>("q").blur();
});

function rendreConnexion() {
  const st = lireStyle();
  app.innerHTML = `
    <header class="marque"><h1>Neuro<b>Space</b></h1><p>Système de connaissances personnel</p></header>
    <section class="panneau">
      <p class="titre">Connexion</p>
      <button class="primaire" data-act="connexion" ${connexionEnCours ? "disabled" : ""}>${connexionEnCours ? "Connexion…" : "Se connecter avec Google"}</button>
      ${erreurConnexion ? `<p class="msg err">${esc(erreurConnexion)}</p>` : ""}
    </section>
    <section class="panneau"><p class="titre">Style</p>${segStyle(st)}</section>
    <p class="pied">${VERSION}</p>`;
}
const segStyle = (st: Style) => `<div class="seg" role="group" aria-label="Style d'affichage">
  <button data-act="style" data-v="terminal" aria-pressed="${st === "terminal"}">Ordinateur</button>
  <button data-act="style" data-v="classic" aria-pressed="${st === "classic"}">Classique</button></div>`;

// ---------- Feuilles (écrans par-dessus) ----------
function ouvrir(f: Exclude<Feuille, null>) {
  if (!feuille) history.pushState({ feuille: 1 }, ""); // depuis la console, on remplace la feuille
  feuille = f;
  rendreFeuille();
}
const fermer = () => { if (feuille) history.back(); }; // le retour Android ferme aussi la feuille
window.addEventListener("popstate", () => {
  if (fermerVisionneuse) { fermerVisionneuse(); fermerVisionneuse = null; return; }
  if (!feuille) return;
  arreterDictee();
  if (feuille.type === "info" && feuille.mode === "ecriture" && !feuille.supprimee) enregistrerInfo(feuille);
  feuille = null;
  if (verrouApres) { verrouApres = false; verrouillerTout(); }
  rendreFeuille();
  rendre();
});

function rendreFeuille() {
  feuilleEl.hidden = !feuille;
  majCerveau();
  document.body.classList.toggle("fige", !!feuille);
  if (!feuille) { feuilleEl.innerHTML = ""; return; }
  const tete = (titre: string) => `<header><button class="rond" data-act="fermer" aria-label="Retour">←</button><h2>${titre}</h2></header>`;
  if (feuille.type === "info") {
    const fid = feuille.id, o = fid ? etat.infos.find((i) => i.id === fid) : undefined;
    if (feuille.id && !o) { toast("Cette info n'existe plus"); fermer(); return; }
    feuilleEl.innerHTML = tete(!feuille.id ? "Nouvelle info" : feuille.mode === "lecture" ? "Info" : "Modifier") + (feuille.mode === "lecture" && o ? htmlLecture(o) : htmlInfo(feuille));
    chargerImages();
  }
  else if (feuille.type === "sujets") feuilleEl.innerHTML = tete("Sujets") + (feuille.edition ? htmlSujetEdition(feuille) : htmlSujets());
  else if (feuille.type === "revision") { feuilleEl.innerHTML = tete("Tu te souviens ?") + htmlRevision(feuille); chargerImages(); return; }
  else if (feuille.type === "corbeille") feuilleEl.innerHTML = tete("Corbeille") + htmlCorbeille();
  else if (feuille.type === "historique") { feuilleEl.innerHTML = tete("Historique") + htmlHistorique(feuille); dechiffrerVersions(feuille); }
  else if (feuille.type === "restauration") feuilleEl.innerHTML = tete("Restaurer") + htmlRestauration(feuille.sauvegarde);
  else if (feuille.type === "verrou") feuilleEl.innerHTML = tete("Info cachée") + `<div class="champs"><p class="msg">Cette info est chiffrée. Déverrouille tes infos cachées pour la lire.</p>${htmlDeverrouiller()}</div>`;
  else if (feuille.type === "console") { feuilleEl.innerHTML = tete("Console neuronale") + htmlConsole(); defilerJournal(); return; }
  else { feuilleEl.innerHTML = tete("Réglages") + htmlReglages(); const g = feuilleEl.querySelector<HTMLElement>(".grille-act"); if (g) g.scrollLeft = g.scrollWidth; }
  feuilleEl.scrollTop = 0;
}

function htmlInfo(f: Extract<Feuille, { type: "info" }>): string {
  const o = f.id ? etat.infos.find((i) => i.id === f.id) : undefined;
  const sujetChoisi = o ? (sujetDe(o.sujetId)?.id ?? "") : (filtreSujet ?? "");
  return `<div class="champs">
    <label>Titre<input id="f-titre" maxlength="200" autocomplete="off" enterkeyhint="next" value="${esc(o?.titre ?? f.brouillon?.titre ?? "")}" placeholder="Ce que tu veux retenir"></label>
    <div class="etiquette">Texte
      <div class="barre-texte" role="toolbar" aria-label="Mise en forme">
        <button type="button" data-garde data-act="fmt" data-v="gras" aria-label="Gras"><b>G</b></button>
        <button type="button" data-garde data-act="fmt" data-v="liste" aria-label="Liste">•≡</button>
        <button type="button" data-garde data-act="fmt" data-v="case" aria-label="Case à cocher">☐</button>
        <button type="button" data-garde data-act="fmt" data-v="titre" aria-label="Titre">T</button>
        <button type="button" data-garde data-act="fmt" data-v="lien" aria-label="Lien web">🔗</button>
        <button type="button" data-garde data-act="fmt" data-v="interne" aria-label="Lien vers une info">[[ ]]</button>
      </div>
      <div class="dicte"><textarea id="f-texte" rows="8" placeholder="Détails (facultatif) — tape [[ pour citer une autre info" aria-label="Texte">${esc(o?.texte ?? f.brouillon?.texte ?? "")}</textarea>
      <button class="rond micro" type="button" data-act="dicter" data-cible="f-texte" aria-pressed="false" aria-label="Dicter le texte">🎤</button></div>
      <div id="sugg" class="sugg" hidden></div>
    </div>
    <div id="bloc-images">${htmlGalerieEdition(f)}</div>
    <label>Sujet<select id="f-sujet">
      <option value="">À organiser (aucun sujet)</option>
      ${arbre().map(({ s, niv }) => `<option value="${s.id}" ${s.id === sujetChoisi ? "selected" : ""}>${"— ".repeat(niv)}${esc(s.nom)}</option>`).join("")}
      <option value="__nouveau">+ Nouveau sujet…</option>
    </select></label>
    <input id="f-nouveau" hidden maxlength="40" placeholder="Nom du nouveau sujet" aria-label="Nom du nouveau sujet">
    <div class="etiquette">Importance
      <div class="seg cinq" role="group" aria-label="Importance">${[1, 2, 3, 4, 5].map((n) => `<button data-act="importance" data-v="${n}" aria-pressed="${n === f.importance}">${n}</button>`).join("")}</div>
    </div>
    <button class="bascule" data-act="ed-favori" aria-pressed="${f.favori}">★ Favori</button>
    <button class="bascule" data-act="ed-retenir" aria-pressed="${!!f.retenir}">🧠 À retenir (révisions)</button>
    <button class="bascule" id="b-cachee" data-act="ed-cachee" aria-pressed="${f.cachee}">🔒 Info cachée (chiffrée)</button>
    <div id="dv-inline" hidden><p class="msg">Déverrouille d'abord tes infos cachées :</p>${htmlDeverrouiller()}</div>
    <button class="primaire" data-act="enregistrer">Enregistrer</button>
    ${o ? `<div class="etiquette">Liens avec d'autres infos<div id="liens">${htmlLiens(o.id)}</div></div>
      <p class="msg">Créée ${jour(o.creeLe)} · modifiée ${jour(o.modifieLe)}</p>
      <button class="danger" data-act="demander-suppr">Mettre à la corbeille</button>
      <div class="confirme" id="confirme" hidden><p>Mettre cette info à la corbeille ? Tu pourras la récupérer pendant 30 jours.</p>
        <div class="ligne"><button class="danger plein" data-act="suppr-info">Oui, à la corbeille</button><button data-act="annuler-suppr">Annuler</button></div></div>` : ""}
  </div>`;
}

// ---------- Lecture d'une info (texte mis en forme, liens, cases à cocher) ----------
function resoudre(titre: string): riche.Cible {
  const q = simple(titre.trim());
  const i = etat.infos.find((x) => simple(x.titre.trim()) === q && !(x.cachee && !clair.has(x.id)));
  return i ? { id: i.id, titre: i.titre } : null;
}
function htmlLecture(o: Info): string {
  const s = sujetDe(o.sujetId), v = voisins(o.id);
  return `<article class="lecture" style="--c:${s ? esc(s.couleur) : "var(--line)"}">
    <h3 class="l-titre">${o.cachee ? "🔒 " : ""}${esc(o.titre)}</h3>
    <p class="l-meta">${s ? `<span class="pastille"><i></i>${esc(s.nom)}</span>` : "À organiser"} ${points(o.importance)}
      <button class="etoile" data-act="lire-favori" aria-pressed="${o.favori}" aria-label="Favori">${o.favori ? "★" : "☆"}</button></p>
    <div class="riche">${o.texte ? riche.enHtml(o.texte, resoudre) : o.images.length ? "" : `<p class="msg">Pas de texte pour l'instant.</p>`}</div>
    ${o.images.length ? `<div class="galerie">${o.images.map((id, k) => `<button class="vignette" data-act="voir-image" data-k="${k}" aria-label="Voir l'image ${k + 1}"><img data-img="${esc(id)}" alt=""></button>`).join("")}</div>` : ""}
    ${v.length ? `<div class="etiquette">Liée à<div class="chips">${v.map((i) => `<button data-act="ouvrir-lien" data-id="${i.id}" style="--c:${esc(sujetDe(i.sujetId)?.couleur ?? "var(--line)")}"><i></i>${esc(i.titre)}</button>`).join("")}</div></div>` : ""}
    ${htmlSuggestionsLiens(o)}
    ${aReviser(o) ? `<p class="msg">🧠 ${o.rev ? `Prochaine révision ${o.rev.prochaine <= Date.now() ? "dès maintenant" : jourRelatif(o.rev.prochaine)}` : "Sera proposée à la prochaine révision"}</p>` : ""}
    <p class="msg">Créée ${jour(o.creeLe)} · modifiée ${jour(o.modifieLe)}</p>
    <div class="row"><button class="primaire" data-act="modifier">✎ Modifier</button><button data-act="historique">🕘 Historique</button>${o.cachee ? "" : `<button data-act="claude-info" aria-label="Demander à Claude à propos de cette info">✦ Claude</button>`}</div>
  </article>`;
}
function rafraichirLecture() {
  const y = feuilleEl.scrollTop;
  rendreFeuille();
  feuilleEl.scrollTop = y;
}
// Enregistre un nouveau texte (case cochée) sans passer par l'éditeur ; rechiffre si l'info est cachée.
function sauverTexte(o: Info, texte: string) {
  const t = Date.now();
  if (!o.cachee) { store.majInfo(o.id, { texte, modifieLe: t }); return; }
  coffre.chiffrer(o.id, o.titre, texte)
    .then((ch) => { clair.set(o.id, { chiffre: ch, titre: o.titre, texte }); store.majInfo(o.id, { chiffre: ch, modifieLe: t }); })
    .catch(() => toast("Coffre verrouillé : case non enregistrée"));
}
// Suggestions de titres quand on tape [[ dans le texte.
function suggestions() {
  const ta = $<HTMLTextAreaElement>("f-texte"), box = $("sugg");
  if (!ta || !box || feuille?.type !== "info") return;
  const m = ta.value.slice(0, ta.selectionStart).match(/\[\[([^\]\n|]*)$/);
  if (!m) { box.hidden = true; return; }
  const q = simple(m[1].trim()), moi = feuille.id;
  const l = etat.infos.filter((i) => i.id !== moi && !(i.cachee && !clair.has(i.id)) && simple(i.titre).includes(q))
    .sort((a, b) => Number(simple(b.titre).startsWith(q)) - Number(simple(a.titre).startsWith(q)) || b.modifieLe - a.modifieLe).slice(0, 6);
  box.innerHTML = l.map((i) => `<button type="button" data-garde data-act="sugg" data-titre="${esc(i.titre)}" style="--c:${esc(sujetDe(i.sujetId)?.couleur ?? "var(--line)")}"><i></i>${surligner(i.titre, q ? [q] : [])}</button>`).join("")
    || (q ? `<p class="msg">Aucune info « ${esc(m[1].trim())} » : le lien proposera de la créer.</p>` : "");
  box.hidden = !box.innerHTML;
}
function insererSuggestion(titre: string) {
  const ta = $<HTMLTextAreaElement>("f-texte"); if (!ta) return;
  const pos = ta.selectionStart, m = ta.value.slice(0, pos).match(/\[\[([^\]\n|]*)$/);
  if (!m) return;
  const fin = ta.value.slice(pos).startsWith("]]") ? pos + 2 : pos;
  ta.setRangeText(titre + "]]", pos - m[1].length, fin, "end");
  ta.focus(); $("sugg").hidden = true;
}
// Les boutons de mise en forme ne doivent pas fermer le clavier.
for (const ev of ["pointerdown", "mousedown"]) document.addEventListener(ev, (e) => { if ((e.target as Element).closest?.("[data-garde]")) e.preventDefault(); });
document.addEventListener("input", (e) => { if ((e.target as HTMLElement).id === "f-texte") suggestions(); });
document.addEventListener("keydown", (e) => { if ((e.target as HTMLElement).id === "cmd" && e.key.length === 1) sons.touche(); });
document.addEventListener("keydown", (e) => {
  const ta = e.target as HTMLTextAreaElement;
  if (ta.id !== "f-texte" || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  if (riche.entreeListe(ta)) e.preventDefault();
});

// ---------- Images (étape 8) ----------
const urlsImages = new Map<string, string>(); // id → adresse locale de l'image déchiffrée/décodée
const urlsCachees = new Set<string>(); // celles des infos cachées, oubliées au verrouillage
const miniatures = new Map<string, string>(); // vignettes calculées pendant cette session
let fermerVisionneuse: (() => void) | null = null;

async function urlImage(id: string): Promise<string | null> {
  const deja = urlsImages.get(id); if (deja) return deja;
  const d = await store.lireImage(id); if (!d) return null;
  let blob: Blob;
  try {
    if (d.chiffre) { blob = new Blob([await coffre.dechiffrerOctets(id, d.chiffre)], { type: d.type }); urlsCachees.add(id); }
    else if (d.donnees) blob = images.deBase64(d.donnees, d.type);
    else return null;
  } catch { return null; }
  const u = URL.createObjectURL(blob); urlsImages.set(id, u); return u;
}
function chargerImages() {
  feuilleEl.querySelectorAll<HTMLImageElement>("img[data-img]").forEach(async (img) => {
    if (img.src) return;
    const u = await urlImage(img.dataset.img!);
    if (u) img.src = u; else { img.alt = "Image indisponible hors ligne"; img.classList.add("absente"); }
  });
}
function htmlGalerieEdition(f: Extract<Feuille, { type: "info" }>): string {
  const n = f.images.length;
  return `<div class="etiquette">Images (${n}/10)
    <div class="galerie">${f.images.map((id, k) => `<div class="vignette"><img data-img="${esc(id)}" alt="Image ${k + 1}"><button class="rond v-suppr" type="button" data-act="retirer-image" data-id="${esc(id)}" aria-label="Retirer l'image ${k + 1}">✕</button></div>`).join("")}
      ${n < 10 ? `<label class="ajout-img"><span aria-hidden="true">📷</span><span>Ajouter</span><input id="f-images" type="file" accept="image/*" multiple hidden></label>` : ""}</div>
    <p class="msg" id="img-msg" hidden></p>
  </div>`;
}
function majGalerieEdition(f: Extract<Feuille, { type: "info" }>) {
  if (feuille !== f || f.mode !== "ecriture") return;
  const b = $("bloc-images"); if (!b) return;
  b.innerHTML = htmlGalerieEdition(f); chargerImages();
}
async function ajouterFichiers(fichiers: Blob[]) {
  if (feuille?.type !== "info") return;
  const f = feuille, place = 10 - f.images.length;
  if (place <= 0) { toast("10 images au maximum par info"); return; }
  if (fichiers.length > place) toast(`10 images au maximum : ${place} ajoutée${place > 1 ? "s" : ""}`);
  const msg = $("img-msg"); if (msg) { msg.hidden = false; msg.textContent = "Préparation des images…"; }
  const infoId = f.id ?? (f.idPrevu ??= store.nouvelId("infos"));
  for (const fich of fichiers.slice(0, place)) {
    try {
      const c = await images.compresser(fich);
      const id = store.nouvelId("images");
      const base = { infoId, type: c.blob.type, largeur: c.largeur, hauteur: c.hauteur, creeLe: Date.now() };
      if (f.cachee) { store.ecrireImage(id, { ...base, chiffre: await coffre.chiffrerOctets(id, await images.octets(c.blob)) }); urlsCachees.add(id); }
      else store.ecrireImage(id, { ...base, donnees: await images.enBase64(c.blob) });
      urlsImages.set(id, URL.createObjectURL(c.blob)); miniatures.set(id, c.miniature);
      f.images.push(id); f.ajoutees.push(id);
      majGalerieEdition(f);
    } catch (e: any) {
      toast(e?.message === "trop-grosse" ? "Image trop lourde, même réduite" : e?.message === "verrouille" ? "Coffre verrouillé : image non ajoutée" : "Image illisible (format non pris en charge ?)");
    }
  }
  const m2 = $("img-msg"); if (m2) m2.hidden = true;
}
// Met les images au bon format : chiffrées si l'info est cachée, lisibles sinon.
async function convertirImages(ids: string[], versCachee: boolean) {
  for (const id of ids) {
    const d = await store.lireImage(id); if (!d) continue;
    const { donnees, chiffre, ...base } = d;
    try {
      if (versCachee && donnees) store.ecrireImage(id, { ...base, chiffre: await coffre.chiffrerOctets(id, await images.octets(images.deBase64(donnees, d.type))) });
      else if (!versCachee && chiffre) store.ecrireImage(id, { ...base, donnees: await images.enBase64(new Blob([await coffre.dechiffrerOctets(id, chiffre)], { type: d.type })) });
    } catch { toast("Coffre verrouillé : une image n'a pas pu changer de format"); }
  }
}
// Vignette de la 1re image, affichée dans la liste (jamais pour une info cachée).
async function majMiniature(infoId: string, premiere: string | undefined) {
  let m: string | null = null;
  if (premiere) {
    m = miniatures.get(premiere) ?? null;
    if (!m) { const u = await urlImage(premiere); if (u) { try { m = await images.vignette(await (await fetch(u)).blob()); miniatures.set(premiere, m); } catch { /* rien */ } } }
  }
  const i = brutEtat.infos.find((x) => x.id === infoId);
  if (i && !i.cachee && i.miniature !== m) store.majInfo(infoId, { miniature: m });
}
async function voirImage(k: number) {
  if (feuille?.type !== "info" || !feuille.id) return;
  const fid = feuille.id, o = etat.infos.find((i) => i.id === fid); if (!o) return;
  const urls = (await Promise.all(o.images.map(urlImage))).filter((u): u is string => !!u);
  if (!urls.length) { toast("Images indisponibles hors ligne"); return; }
  history.pushState({ visionneuse: 1 }, "");
  fermerVisionneuse = images.visionneuse(urls, Math.min(k, urls.length - 1), () => history.back());
}

function htmlLiens(id: string): string {
  return `${voisins(id).map((i) => `<div class="lien"><span>${esc(i.titre)}</span><button class="rond" data-act="delier" data-id="${i.id}" aria-label="Retirer le lien">✕</button></div>`).join("")}
    <button data-act="choisir-lien">+ Relier à une autre info</button>
    <div id="choix" hidden><input id="l-rech" placeholder="Chercher une info…" autocomplete="off" aria-label="Chercher une info à relier"><div id="l-liste"></div></div>`;
}
function remplirChoix() {
  if (feuille?.type !== "info" || !feuille.id) return;
  const moi = feuille.id, q = simple(val("l-rech")), deja = new Set(voisins(moi).map((i) => i.id));
  const l = etat.infos.filter((i) => i.id !== moi && !deja.has(i.id) && (!q || simple(i.titre + " " + i.texte).includes(q)))
    .sort((a, b) => b.modifieLe - a.modifieLe).slice(0, 20);
  $("l-liste").innerHTML = l.length ? l.map((i) => `<button data-act="lier" data-id="${i.id}">${esc(i.titre)}</button>`).join("") : `<p class="msg">Aucune info trouvée.</p>`;
}

// Enregistre à la fermeture : rien à faire de plus pour l'utilisateur.
function enregistrerInfo(f: Extract<Feuille, { type: "info" }>) {
  const titreSaisi = val("f-titre").trim(), texte = val("f-texte").trim(), t = Date.now();
  const o = f.id ? etat.infos.find((i) => i.id === f.id) : undefined;
  let sujetId: string | null = val("f-sujet") || null;
  if (sujetId === "__nouveau") { const nom = val("f-nouveau").trim(); sujetId = nom ? creerSujet(nom, null) : (o?.sujetId ?? null); }
  // Info cachée : titre et texte chiffrés sur l'appareil, rien de lisible n'est envoyé.
  const cacher = (id: string, titre: string, ecrire: (chiffre: string) => void) =>
    coffre.chiffrer(id, titre, texte)
      .then((ch) => { clair.set(id, { chiffre: ch, titre, texte }); ecrire(ch); })
      .catch(() => toast("Coffre verrouillé : modification non enregistrée"));
  // Chaque [[Titre]] cité dans le texte devient une synapse dans le cerveau (on n'en retire jamais automatiquement).
  const cites = (moi: string) => riche.titresCites(texte).map((t) => resoudre(t)?.id).filter((x): x is string => !!x && x !== moi);
  const unir = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  const imgs = [...f.images];
  // Images retirées (ou ajoutées puis retirées) : on supprime leurs documents.
  const nettoyer = (garder: string[]) => new Set([...(o?.images ?? []), ...f.ajoutees]).forEach((x) => { if (!garder.includes(x)) store.supprimerImage(x); });
  if (!f.id) {
    const titre = titreSaisi || riche.simplifier(texte).split("\n")[0].slice(0, 80) || (imgs.length ? `Photo du ${new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` : "");
    if (!titre) { nettoyer([]); return; } // rien de saisi
    const id = f.idPrevu ?? store.nouvelId("infos");
    const info: Info = { id, titre, texte, sujetId, importance: f.importance, favori: f.favori, retenir: !!f.retenir, rev: null, liens: cites(id), images: imgs, supprimeLe: null, miniature: f.cachee ? null : (miniatures.get(imgs[0]) ?? null), cachee: false, chiffre: null, creeLe: t, consulteLe: t, modifieLe: t };
    nettoyer(imgs);
    convertirImages(f.ajoutees.filter((x) => imgs.includes(x)), f.cachee);
    if (!f.cachee && imgs.length && !info.miniature) majMiniature(id, imgs[0]);
    if (f.cachee) cacher(info.id, titre, (ch) => store.ecrireInfo({ ...info, titre: "", texte: "", cachee: true, chiffre: ch }));
    else store.ecrireInfo(info);
    toast(f.cachee ? "Info cachée enregistrée" : "Info enregistrée");
    sons.naissance();
  } else if (o) {
    const titre = titreSaisi || o.titre;
    const liens = unir(o.liens, cites(o.id));
    const imagesChangees = imgs.join() !== o.images.join();
    if (titre !== o.titre || texte !== o.texte) garderVersion(o.id);
    if (imagesChangees || liens.length !== o.liens.length || titre !== o.titre || texte !== o.texte || sujetId !== (sujetDe(o.sujetId)?.id ?? null) || f.importance !== o.importance || f.favori !== o.favori || !!f.retenir !== !!o.retenir || f.cachee !== o.cachee) {
      const meta = { sujetId, importance: f.importance, favori: f.favori, retenir: !!f.retenir, liens, images: imgs, modifieLe: t, ...(f.cachee ? { miniature: null } : {}) };
      nettoyer(imgs);
      convertirImages(f.cachee !== o.cachee ? imgs : f.ajoutees.filter((x) => imgs.includes(x)), f.cachee);
      if (!f.cachee && (imgs[0] !== o.images[0] || f.cachee !== o.cachee || !o.miniature)) majMiniature(o.id, imgs[0]);
      if (f.cachee) cacher(o.id, titre, (ch) => store.majInfo(o.id, { ...meta, titre: "", texte: "", cachee: true, chiffre: ch }));
      else { clair.delete(o.id); store.majInfo(o.id, { ...meta, titre, texte, cachee: false, chiffre: null }); }
      toast("Modifications enregistrées");
    }
  }
}

function htmlSujets(): string {
  const a = arbre();
  return `<div class="champs">
    ${a.length ? `<ul class="sujets">${a.map(({ s, niv }) => {
      const n = etat.infos.filter((i) => i.sujetId === s.id).length;
      return `<li><button data-act="suj-editer" data-id="${s.id}" style="--c:${esc(s.couleur)};padding-left:${12 + niv * 22}px"><i></i><span>${esc(s.nom)}</span><em>${n} info${n > 1 ? "s" : ""}</em></button></li>`;
    }).join("")}</ul>` : `<p class="msg">Aucun sujet pour l'instant. Crée-les au fil de l'eau : voiture, science, perso, boulot…</p>`}
    <button class="primaire" data-act="suj-nouveau">+ Nouveau sujet</button>
  </div>`;
}
function htmlSujetEdition(f: Extract<Feuille, { type: "sujets" }>): string {
  const s = f.edition !== "nouveau" ? sujetDe(f.edition) : undefined;
  const interdits = s ? descendants(s.id) : new Set<string>();
  return `<div class="champs">
    <label>Nom<input id="s-nom" maxlength="40" autocomplete="off" value="${esc(s?.nom ?? "")}" placeholder="Ex. : Voiture"></label>
    <div class="etiquette">Couleur
      <div class="couleurs" role="group" aria-label="Couleur">${PALETTE.map((c) => `<button data-act="couleur" data-v="${c}" aria-pressed="${c === f.couleur}" aria-label="Couleur ${c}" style="--c:${c}"></button>`).join("")}</div>
    </div>
    <label>Rangé dans<select id="s-parent">
      <option value="">Aucun (sujet principal)</option>
      ${arbre().filter(({ s: x }) => !interdits.has(x.id)).map(({ s: x, niv }) => `<option value="${x.id}" ${s?.parentId === x.id ? "selected" : ""}>${"— ".repeat(niv)}${esc(x.nom)}</option>`).join("")}
    </select></label>
    <button class="primaire" data-act="suj-enregistrer">Enregistrer</button>
    <button data-act="suj-liste">Annuler</button>
    ${s ? `<button class="danger" data-act="demander-suppr">Supprimer ce sujet</button>
      <div class="confirme" id="confirme" hidden><p>Supprimer « ${esc(s.nom)} » ? Ses infos ne sont pas supprimées : elles iront dans « À organiser ».</p>
        <div class="ligne"><button class="danger plein" data-act="suppr-sujet">Oui, supprimer</button><button data-act="annuler-suppr">Annuler</button></div></div>` : ""}
  </div>`;
}
// ---------- Graphe des liens et diagnostic ----------
function graphe(): Map<string, Set<string>> {
  const g = new Map<string, Set<string>>(etat.infos.map((i) => [i.id, new Set<string>()]));
  for (const i of etat.infos) for (const l of i.liens) if (l !== i.id && g.has(l)) { g.get(i.id)!.add(l); g.get(l)!.add(i.id); }
  return g;
}
const nbLiens = () => { let n = 0; for (const v of graphe().values()) n += v.size; return n / 2; };
function sante() {
  const g = graphe(), titres = new Map<string, number>();
  for (const i of etat.infos) { const t = simple(i.titre.trim()); titres.set(t, (titres.get(t) || 0) + 1); }
  return {
    isolees: etat.infos.filter((i) => !g.get(i.id)!.size).length,
    aOrganiser: etat.infos.filter(sansSujet).length,
    doublons: etat.infos.filter((i) => titres.get(simple(i.titre.trim()))! > 1).length,
    oubliees: etat.infos.filter((i) => i.consulteLe < Date.now() - 90 * 86400000).length,
  };
}

// ---------- Console de commandes ----------
const journal: string[] = [`<p>NEUROSPACE BIOS ${VERSION.split(" ")[0].toUpperCase()} — PRÊT.</p><p>Tape <b>aide</b> ou touche une commande.</p>`];
const ecrire = (html: string, cls = "") => {
  journal.push(`<p class="${cls}">${html}</p>`); if (journal.length > 80) journal.shift();
  if (cls === "err") sons.erreur(); else if (cls === "ok") sons.valider();
};
const boutonInfo = (i: Info) => `<button class="res" data-act="ouvrir" data-id="${i.id}">${esc(i.titre)}</button>`;
function trouver(nom: string): Info | undefined {
  const q = simple(nom.trim()); if (!q) return undefined;
  const t = (i: Info) => simple(i.titre);
  return etat.infos.find((i) => t(i) === q) || etat.infos.find((i) => t(i).startsWith(q)) || etat.infos.find((i) => t(i).includes(q));
}
const COMMANDES: [string, string][] = [
  ["ajouter <titre>", "Créer une connaissance"], ["chercher <texte>", "Rechercher"], ["viser <nom>", "Centrer et isoler un point"],
  ["synapse <nom>", "Explorer le voisinage"], ["chemin <a> > <b>", "Calculer un chemin"], ["hasard", "Ouvrir une mémoire au hasard"],
  ["sante", "Diagnostic du cerveau"], ["reviser", "Lancer une révision"], ["claude <question>", "Demander à Claude"], ["2d", "Vue à plat"], ["3d", "Vue en volume"], ["effacer", "Effacer l'écran"],
];
function executer(brut: string) {
  const cmd = brut.trim(); if (!cmd) return;
  ecrire("&gt; " + esc(cmd), "inv");
  const mot = simple(cmd.split(/\s+/)[0]), arg = cmd.slice(mot.length).trim();
  const introuvable = () => ecrire("INFO INTROUVABLE : aucune info ne correspond.", "err");
  switch (mot) {
    case "aide": case "help": COMMANDES.forEach(([c, d]) => ecrire(`<b>${esc(c)}</b> — ${d}`)); break;
    case "effacer": case "clear": case "cls": journal.length = 0; break;
    case "claude": case "ia": if (!arg) { ecrire("USAGE : claude &lt;question&gt;", "err"); break; } demanderClaude(`Ma question : ${arg}`); ecrire("LIAISON CLAUDE OUVERTE.", "ok"); break;
    case "ajouter": case "add": {
      if (!arg) { ecrire("USAGE : ajouter &lt;titre&gt;", "err"); break; }
      const t = Date.now();
      store.ecrireInfo({ id: store.nouvelId("infos"), titre: arg, texte: "", sujetId: null, importance: 3, favori: false, liens: [], images: [], miniature: null, supprimeLe: null, cachee: false, chiffre: null, creeLe: t, consulteLe: t, modifieLe: t });
      ecrire(`INFO CRÉÉE : ${esc(arg)} (à organiser)`, "ok"); break;
    }
    case "chercher": case "search": case "find": {
      const q = simple(arg), l = q ? etat.infos.filter((i) => simple(i.titre + " " + i.texte).includes(q)).slice(0, 15) : [];
      ecrire(`${l.length} RÉSULTAT${l.length > 1 ? "S" : ""}${l.length === 15 ? " OU PLUS" : ""}`, l.length ? "ok" : "err");
      journal.push(l.map(boutonInfo).join("")); break;
    }
    case "viser": case "focus": {
      const i = trouver(arg); if (!i) { introuvable(); break; }
      selection = i.id; liaison = false; vue = "cerveau"; noter("ns.vue", vue);
      cerveau.viser(i.id); ecrire(`CIBLE : ${esc(i.titre)}`, "ok"); fermer(); break;
    }
    case "synapse": {
      const i = trouver(arg); if (!i) { introuvable(); break; }
      const v = voisins(i.id), s = sujetDe(i.sujetId);
      ecrire(`${esc(i.titre)} — ${s ? "sujet " + esc(s.nom) : "à organiser"} — ${v.length} SYNAPSE${v.length > 1 ? "S" : ""}`, "ok");
      journal.push(boutonInfo(i) + v.map(boutonInfo).join("")); break;
    }
    case "chemin": case "path": {
      const [a, b] = arg.split(">").map((x) => trouver(x || ""));
      if (!a || !b) { ecrire("USAGE : chemin &lt;a&gt; &gt; &lt;b&gt; (deux infos existantes)", "err"); break; }
      const g = graphe(), avant = new Map<string, string>([[a.id, ""]]), file = [a.id];
      while (file.length && !avant.has(b.id)) { const x = file.shift()!; for (const y of g.get(x) || []) if (!avant.has(y)) { avant.set(y, x); file.push(y); } }
      if (!avant.has(b.id)) { ecrire("AUCUN CHEMIN : ces deux infos ne sont reliées par aucun chemin.", "err"); break; }
      const chemin: Info[] = [];
      for (let x = b.id; x; x = avant.get(x)!) chemin.unshift(etat.infos.find((i) => i.id === x)!);
      ecrire(`CHEMIN TROUVÉ · ${chemin.length - 1} SAUT${chemin.length > 2 ? "S" : ""}`, "ok");
      journal.push(chemin.map(boutonInfo).join("")); break;
    }
    case "hasard": case "random": {
      if (!etat.infos.length) { ecrire("MÉMOIRE VIDE", "err"); break; }
      const i = etat.infos[Math.floor(Math.random() * etat.infos.length)];
      ecrire(`ACCÈS ALÉATOIRE : ${esc(i.titre)}`, "ok"); journal.push(boutonInfo(i)); break;
    }
    case "sante": case "health": case "stats": {
      const h = sante();
      ecrire(`INFOS ${etat.infos.length} · LIENS ${nbLiens()} · SUJETS ${etat.sujets.length}`, "ok");
      ecrire(`ISOLÉES ${h.isolees} · À ORGANISER ${h.aOrganiser} · DOUBLONS POSSIBLES ${h.doublons} · OUBLIÉES ${h.oubliees}`); break;
    }
    case "reviser": case "revision": { const c = cartesDues(true); if (!c.length) { ecrire("RIEN À RÉVISER : coche « À retenir » ou mets l'importance à 4 ou 5.", "err"); break; } ecrire(`RÉVISION : ${c.length} SOUVENIR${c.length > 1 ? "S" : ""}`, "ok"); lancerRevision(c); break; }
    case "2d": case "3d": troisD = mot === "3d"; noter("ns.3d", troisD ? "1" : "0"); cerveau.mode(troisD); ecrire(`VUE : ${mot.toUpperCase()}`, "ok"); break;
    default: ecrire(`COMMANDE INCONNUE : ${esc(mot)}. Tape aide.`, "err");
  }
}
function htmlConsole(): string {
  return `<div class="champs console">
    <form id="f-cmd" class="invite"><span>&gt;</span><input id="cmd" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" placeholder="commande…" aria-label="Commande"><button class="micro" type="button" data-act="dicter" data-cible="cmd" aria-pressed="false" aria-label="Dicter une commande">🎤</button></form>
    <div id="journal" class="journal" aria-live="polite">${journal.join("")}</div>
    <ul class="cmds">${COMMANDES.map(([c, d]) => `<li><button data-act="cmd" data-v="${c.split(" ")[0]}" data-arg="${c.includes("<") ? 1 : 0}"><code>${esc(c)}</code><span>${d}</span></button></li>`).join("")}</ul>
  </div>`;
}
const defilerJournal = () => { const j = $("journal"); if (j) j.scrollTop = j.scrollHeight; };
function lancerCommande(texte: string) {
  executer(texte);
  if (feuille?.type !== "console") return;
  $("journal").innerHTML = journal.join(""); defilerJournal();
  $<HTMLInputElement>("cmd").value = "";
}
document.addEventListener("submit", (e) => {
  if ((e.target as HTMLElement).id !== "f-cmd") return;
  e.preventDefault(); lancerCommande(val("cmd"));
});

// ---------- Demander à Claude : ouvre Claude avec une demande prête (il lit la copie Drive, écrit dans la boîte) ----------
const CONSIGNE_CLAUDE = `Utilise mon NeuroSpace (mon « deuxième cerveau ») : lis le fichier Google Drive « NeuroSpace - ma mémoire.txt ». ` +
  `Si tu dois ajouter, changer ou relier des infos, écris des blocs ### AJOUT ou ### MODIF dans le document Google « NeuroSpace - à ajouter » avec l'outil Google Docs (mode d'emploi en tête du document ; « Réf » = référence d'une info dans la copie). ` +
  `Demande-moi d'abord confirmation avant tout changement d'une info existante. Réponds en français.`;
function demanderClaude(demande: string) {
  const texte = `${CONSIGNE_CLAUDE}\n\n${demande}`;
  navigator.clipboard?.writeText(texte).catch(() => {});
  window.open("https://claude.ai/new?q=" + encodeURIComponent(texte), "_blank", "noopener");
  toast("Claude s'ouvre (demande aussi copiée : colle-la si elle n'apparaît pas)");
}
const boutonClaude = (act: string, libelle: string) => `<button class="lien-btn claude" data-act="${act}">✦ ${libelle}</button>`;
const questionClaude = () => recherche.trim() ? boutonClaude("claude-question", `Demander à Claude : « ${esc(recherche.trim().slice(0, 60))} »`) : "";

// ---------- Copie Google Drive ----------
type DriveEtat = "off" | "ok" | "envoi" | "attente" | "a-autoriser" | "erreur";
let driveEtat: DriveEtat = drive.active() ? "attente" : "off";
let minuterieDrive = 0;
function htmlDrive(): string {
  if (!drive.configure()) return `<p class="msg">Pas encore configurée.</p>`;
  if (!drive.active()) return `<p class="msg">Écrit une copie lisible de tes infos dans ton Google Drive (« ${drive.NOM_FICHIER} »), pour que Claude puisse y chercher tes réponses. Les infos cachées n'y sont jamais en clair.</p>
    <button class="primaire" data-act="drive-activer" style="margin-top:12px">Activer la copie Drive</button>`;
  const d = drive.derniereCopie();
  const etatTexte: Record<DriveEtat, string> = {
    off: "", ok: "À jour", envoi: "Envoi en cours…", attente: "En attente du réseau",
    "a-autoriser": "Autorisation Google à renouveler", erreur: "Erreur d'envoi",
  };
  const cls = driveEtat === "ok" ? "ok" : driveEtat === "envoi" ? "bleu" : driveEtat === "erreur" || driveEtat === "a-autoriser" ? "warn" : "";
  return `<dl class="stat">
      <dt>État</dt><dd><span class="dot ${cls}"></span>${etatTexte[driveEtat]}</dd>
      <dt>Fichier</dt><dd>${esc(drive.NOM_FICHIER)}</dd>
      <dt>Boîte</dt><dd>${esc(drive.NOM_BOITE)} <span class="msg">(Claude y dépose des infos, rangées ici à l'ouverture)</span></dd>
      <dt>Copie</dt><dd>${d ? new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais"}</dd>
    </dl>
    <div class="row" style="margin-top:12px"><button data-act="drive-maj">Mettre à jour</button><button data-act="drive-off">Désactiver</button></div>`;
}
function majDriveUi() {
  if (feuille?.type === "reglages") rendreFeuille();
  rendre();
}
// Appelée après chaque changement : attend quelques secondes de calme, puis envoie si quelque chose a changé.
function planifierCopie(delai = 6000) {
  if (!compte || !drive.configure() || !drive.active() || store.DEMO) return;
  clearTimeout(minuterieDrive);
  minuterieDrive = window.setTimeout(() => copieDrive(false), delai);
}
async function copieDrive(forcer: boolean) {
  if (!compte || !etat.pret || !drive.active()) return;
  const { corps, empreinte } = drive.texte(etat.infos, etat.sujets);
  const s = drive.sauvegarde(brutEtat.infos, brutEtat.sujets, coffre.exporter());
  const texteOk = drive.dejaEnvoye(empreinte), jsonOk = drive.sauvegardeAJour(s.empreinte);
  if (!forcer && texteOk && jsonOk) { if (driveEtat !== "ok") { driveEtat = "ok"; majDriveUi(); } releverBoite(false); return; }
  if (!navigator.onLine) { driveEtat = "attente"; majDriveUi(); return; }
  if (!drive.jetonValide()) { driveEtat = "a-autoriser"; majDriveUi(); return; }
  driveEtat = "envoi"; majDriveUi();
  try {
    if (forcer || !texteOk) await drive.envoyer(compte.uid, corps, empreinte);
    if (forcer || !jsonOk) await drive.envoyerSauvegarde(compte.uid, s.corps, s.empreinte);
    driveEtat = "ok"; if (forcer) toast("Copie Drive à jour");
  }
  catch (e: any) { driveEtat = e?.message === "jeton" ? "a-autoriser" : "erreur"; }
  majDriveUi();
  if (driveEtat === "ok") releverBoite(forcer);
}

// ---------- Boîte d'arrivée : infos ajoutées par Claude dans « NeuroSpace - à ajouter » ----------
let dernierReleve = 0, releveEnCours = false;
async function releverBoite(forcer: boolean) {
  if (!compte || !etat.pret || !drive.active() || store.DEMO || !navigator.onLine || !drive.jetonValide()) return;
  if (releveEnCours || (!forcer && Date.now() - dernierReleve < 60_000)) return;
  releveEnCours = true; dernierReleve = Date.now();
  try {
    const b = await drive.lireBoite(compte.uid, boite.MODELE);
    if (!boite.contientAjout(b.texte)) return;
    const ajouts = boite.lireAjouts(b.texte);
    const neufs = ajouts.length ? await drive.reserverAjouts(compte.uid, ajouts.map((a) => a.cle)) : new Set<string>();
    const r = ajouterDepuisBoite(ajouts.filter((a) => neufs.has(a.cle)));
    await drive.viderBoite(b.id, b.version, boite.MODELE).catch(() => false);
    const msg = bilanBoite(r);
    if (msg) toast(msg);
  } catch { /* on réessaiera plus tard */ }
  finally { releveEnCours = false; }
}
// Applique les blocs de la boîte : « ### AJOUT » crée une info, « ### MODIF » change une info existante.
// Les infos cachées ne sont jamais visées (ni trouvées, ni modifiées, ni reliées).
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
function bilanBoite(r: { ajoutees: number; modifiees: number; ignorees: number }): string {
  const p = [r.ajoutees && pluriel(r.ajoutees, "info") + (r.ajoutees > 1 ? " ajoutées" : " ajoutée"), r.modifiees && pluriel(r.modifiees, "info") + (r.modifiees > 1 ? " modifiées" : " modifiée")].filter(Boolean);
  return p.length ? `Claude : ${p.join(", ")}${r.ignorees ? ` (${r.ignorees} introuvable${r.ignorees > 1 ? "s" : ""})` : ""}` : r.ignorees ? `Claude : ${pluriel(r.ignorees, "info")} introuvable${r.ignorees > 1 ? "s" : ""}` : "";
}
function ajouterDepuisBoite(ajouts: boite.Ajout[]): { ajoutees: number; modifiees: number; ignorees: number } {
  const sujets = [...etat.sujets]; // inclut les sujets créés pendant ce relevé
  const trouver = (nom: string, parentId: string | null | undefined) =>
    sujets.find((s) => simple(s.nom) === simple(nom) && (parentId === undefined || s.parentId === parentId));
  const sujetPour = (chemin: string[]): string | null => {
    let parent: string | null = null;
    chemin.forEach((nom, k) => {
      const s = trouver(nom, parent) ?? (k === 0 ? trouver(nom, undefined) : undefined);
      if (s) { parent = s.id; return; }
      const id = store.nouvelId("sujets");
      const p = parent ? sujets.find((x) => x.id === parent) : undefined;
      const nouveau: Sujet = { id, nom, couleur: p?.couleur ?? PALETTE[sujets.length % PALETTE.length], parentId: parent, creeLe: Date.now() };
      sujets.push(nouveau); store.ecrireSujet(nouveau); parent = id;
    });
    return parent;
  };
  const infos = new Map(etat.infos.filter((i) => !i.cachee && !i.supprimeLe).map((i) => [i.id, { ...i }]));
  const viser = (ref: string): Info | undefined => {
    const r = ref.trim().replace(/^r[ée]f\s*/i, "");
    if (r.length >= 6) { const parId = [...infos.values()].filter((i) => i.id.startsWith(r)); if (parId.length === 1) return parId[0]; }
    const parTitre = [...infos.values()].filter((i) => simple(i.titre) === simple(r));
    return parTitre.length === 1 ? parTitre[0] : undefined; // deux infos du même titre : trop risqué
  };
  const relier = (i: Info, refs: string[]) => {
    for (const r of refs) { const c = viser(r); if (c && c.id !== i.id && !i.liens.includes(c.id) && !c.liens.includes(i.id)) i.liens = [...i.liens, c.id]; }
  };
  let ajoutees = 0, modifiees = 0, ignorees = 0;
  const t = Date.now();
  for (const a of ajouts.filter((x) => x.type === "ajout")) { // d'abord les ajouts : une modif peut viser une info créée juste avant
    const i: Info = { id: store.nouvelId("infos"), titre: a.titre, texte: a.texte ?? "", sujetId: a.sujet ? sujetPour(a.sujet) : null, importance: a.importance ?? 3, favori: !!a.favori,
      liens: [], images: [], miniature: null, supprimeLe: null, cachee: false, chiffre: null, creeLe: t, consulteLe: t, modifieLe: t };
    infos.set(i.id, i); ajoutees++;
  }
  const changees = new Set<string>();
  for (const a of ajouts) {
    if (a.type === "ajout") { const i = [...infos.values()].find((x) => x.creeLe === t && x.titre === a.titre && !changees.has(x.id)); if (i) { relier(i, a.liens); changees.add(i.id); } continue; }
    const i = viser(a.ref);
    if (!i) { ignorees++; continue; }
    if (i.creeLe !== t && !changees.has(i.id)) garderVersion(i.id);
    if (a.titre) i.titre = a.titre;
    if (a.sujet) i.sujetId = a.sujet.length ? sujetPour(a.sujet) : null;
    if (a.importance) i.importance = a.importance;
    if (a.favori !== null) i.favori = a.favori;
    if (a.texte !== null) i.texte = a.texte;
    if (a.ajouter) i.texte = i.texte ? i.texte.replace(/\s+$/, "") + "\n\n" + a.ajouter : a.ajouter;
    relier(i, a.liens);
    i.modifieLe = t; changees.add(i.id); if (i.creeLe !== t) modifiees++;
  }
  for (const id of changees) store.ecrireInfo(infos.get(id)!);
  return { ajoutees, modifiees, ignorees };
}
setInterval(() => { if (!document.hidden) releverBoite(false); }, 5 * 60_000);
// Essai en mode démo : ?demo&boite simule un dépôt de Claude.
if (store.DEMO && new URLSearchParams(location.search).has("boite")) setTimeout(() => {
  const r = ajouterDepuisBoite(boite.lireAjouts([
    "### AJOUT", "Titre : Contrôle technique", "Sujet : Voiture › Entretien", "Importance : 4", "Lien : Pression des pneus", "Texte :", "Le 12 mars 2027.", "### FIN",
    "### MODIF", "Réf : Vitesse de la lumière", "Lien : Contrôle technique", "Ajouter :", "Exactement 299 792 458 m/s.", "### FIN",
    "### MODIF", "Réf : Idée à ranger", "Sujet : Boulot", "Favori : oui", "### FIN",
    "### MODIF", "Réf : n'existe pas", "Titre : x", "### FIN",
  ].join("\n")));
  toast(bilanBoite(r));
}, 800);
// Depuis un appui : renouvelle l'autorisation si besoin, puis envoie.
async function driveDepuisAppui(premiereFois: boolean) {
  if (!compte) return;
  if (!drive.pret()) {
    toast("Connexion à Google… réessaie dans une seconde");
    drive.preparer(compte.email).catch((e) => toast(e?.message === "client-id" ? "ID client Google introuvable : préviens Claude" : "Impossible de joindre Google"));
    return;
  }
  try {
    if (premiereFois || !drive.jetonValide()) await drive.autoriser(premiereFois);
    if (premiereFois) drive.activer(true);
    await copieDrive(true);
  } catch { toast("Autorisation Google annulée"); }
}

// ---------- Infos cachées ----------
let brutEtat: Etat = store.vide(); // données telles que stockées (infos cachées chiffrées)
const clair = new Map<string, { chiffre: string; titre: string; texte: string }>(); // infos déchiffrées, tant que c'est ouvert
let verrouApres = false, minuterieVerrou = 0, dechiffrage: Promise<void> | null = null;

// Ce que voit le reste de l'appli : les infos cachées en clair si c'est ouvert, sinon un cadenas.
function affichage(e: Etat): Etat {
  return { ...e, infos: e.infos.filter((i) => !i.supprimeLe).map((i) => {
    if (!i.cachee) return i;
    const c = clair.get(i.id);
    return c && c.chiffre === i.chiffre ? { ...i, titre: c.titre, texte: c.texte } : { ...i, titre: "🔒 Info verrouillée", texte: "" };
  }) };
}
function dechiffrerTout(): Promise<void> {
  if (!coffre.ouvert()) return Promise.resolve();
  if (dechiffrage) return dechiffrage;
  dechiffrage = (async () => {
    await null; // laisse l'affectation se faire avant la fin (sinon la promesse resterait bloquée)
    let change = false;
    for (const i of brutEtat.infos) if (i.cachee && i.chiffre && clair.get(i.id)?.chiffre !== i.chiffre) {
      try { clair.set(i.id, { chiffre: i.chiffre, ...(await coffre.dechiffrer(i.id, i.chiffre)) }); change = true; } catch { /* illisible avec cette clé */ }
    }
    dechiffrage = null;
    if (change) surDonnees(brutEtat);
  })();
  return dechiffrage;
}
function armerVerrou() {
  clearTimeout(minuterieVerrou);
  if (coffre.ouvert()) minuterieVerrou = window.setTimeout(() => {
    if (feuille?.type === "info" && feuille.cachee && feuille.mode === "ecriture") armerVerrou(); // jamais pendant l'écriture d'une info cachée
    else verrouillerTout();
  }, 120_000);
}
function verrouillerTout() {
  if (!coffre.ouvert()) return;
  coffre.verrouiller(); clair.clear(); clearTimeout(minuterieVerrou);
  for (const id of urlsCachees) { const u = urlsImages.get(id); if (u) URL.revokeObjectURL(u); urlsImages.delete(id); }
  urlsCachees.clear();
  if (feuille?.type === "info" && feuille.cachee) fermer();
  surDonnees(brutEtat);
  if (feuille?.type === "reglages") rendreFeuille();
  toast("Infos cachées verrouillées");
}
document.addEventListener("pointerdown", () => { if (coffre.ouvert()) armerVerrou(); }, true);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { releverBoite(false); return; }
  if (!coffre.ouvert()) return;
  if (feuille?.type === "info") { verrouApres = true; fermer(); } // enregistre d'abord, verrouille ensuite
  else verrouillerTout();
});

function ouvrirInfo(id: string) {
  const i = etat.infos.find((x) => x.id === id); if (!i) return;
  if (i.cachee) {
    if (!coffre.ouvert()) { ouvrir({ type: "verrou", ensuite: id }); return; }
    if (!clair.has(id)) { toast("Info illisible avec cette clé"); return; }
  }
  ouvrir({ type: "info", id, mode: "lecture", importance: i.importance, favori: i.favori, cachee: i.cachee, retenir: !!i.retenir, supprimee: false, images: [...i.images], ajoutees: [] });
  store.majInfo(id, { consulteLe: Date.now() });
}
function htmlDeverrouiller(): string {
  return `<div class="coffre">
    ${coffre.nbEmpreintes() && coffre.empreintePossible() ? `<button class="primaire" type="button" data-act="dv-empreinte">Empreinte</button><p class="msg">ou avec ton code :</p>` : ""}
    <form class="ligne" data-form="dv-code"><input class="dv-code" type="password" autocomplete="off" placeholder="Code" aria-label="Code des infos cachées"><button type="submit">Ouvrir</button></form>
    <p class="msg err dv-msg" hidden></p>
  </div>`;
}
async function deverrouiller(action: () => Promise<void>, depuis: HTMLElement) {
  const bloc = depuis.closest(".coffre"), msg = bloc?.querySelector<HTMLElement>(".dv-msg");
  const dire = (t: string) => { if (msg) { msg.textContent = t; msg.hidden = !t; } };
  dire("Vérification…");
  try { await action(); } catch (e: any) {
    dire(e?.message === "code" ? "Code incorrect." : e?.message === "prf" ? "Empreinte non utilisable ici : utilise ton code." : "Déverrouillage annulé.");
    return;
  }
  dire("");
  armerVerrou();
  await dechiffrerTout();
  toast("Infos cachées ouvertes");
  if (feuille?.type === "verrou") { const id = feuille.ensuite; if (id) ouvrirInfo(id); else fermer(); }
  else if (feuille?.type === "info") { feuille.cachee = true; $("dv-inline").hidden = true; $("b-cachee")?.setAttribute("aria-pressed", "true"); }
  else if (feuille?.type === "reglages") rendreFeuille();
  rendre();
}
function htmlCoffre(): string {
  if (coffre.enErreur()) return `<p class="msg err">Impossible de charger le coffre (réseau). Reviens ici une fois connecté.</p>`;
  if (!coffre.pret()) return `<p class="msg">Chargement…</p>`;
  const formCode = (nom: string, bouton: string, cache: boolean) => `<form class="champs" data-form="${nom}" ${cache ? "hidden" : ""}>
      <input class="c1" type="password" autocomplete="new-password" placeholder="Code (6 caractères minimum)" aria-label="Nouveau code">
      <input class="c2" type="password" autocomplete="new-password" placeholder="Confirme le code" aria-label="Confirme le code">
      <button class="primaire" type="submit">${bouton}</button>
      <p class="msg err c-msg" hidden></p>
    </form>`;
  if (!coffre.configure()) return `<p class="msg">Une info cachée est chiffrée sur ton appareil : ni Firebase, ni Google Drive, ni Claude ne peuvent la lire. Choisis d'abord un code, tu pourras ensuite ajouter ton empreinte.</p>
    <p class="msg err">Code oublié + empreinte perdue = infos cachées perdues pour toujours. Personne ne pourra les récupérer.</p>
    ${formCode("cr-code", "Créer mon code", false)}`;
  const n = coffre.nbEmpreintes();
  const stat = `<dl class="stat"><dt>État</dt><dd>${coffre.ouvert() ? "🔓 Ouvert (se referme seul)" : "🔒 Verrouillé"}</dd><dt>Empreintes</dt><dd>${n}</dd><dt>Cachées</dt><dd>${brutEtat.infos.filter((i) => i.cachee).length}</dd></dl>`;
  if (!coffre.ouvert()) return stat + htmlDeverrouiller();
  return `${stat}<div class="row" style="margin-top:12px">
      ${coffre.empreintePossible() ? `<button data-act="cf-empreinte">+ Empreinte de cet appareil</button>` : ""}
      <button data-act="cf-changer">Changer le code</button>
      <button data-act="verrouiller">Verrouiller</button>
    </div>${formCode("ch-code", "Enregistrer le nouveau code", true)}`;
}
document.addEventListener("submit", async (e) => {
  const f = e.target as HTMLFormElement, nom = f.dataset.form;
  if (!nom || nom === "restaurer") return;
  e.preventDefault();
  if (nom === "dv-code") {
    const code = f.querySelector<HTMLInputElement>(".dv-code")!.value;
    if (code) deverrouiller(() => coffre.ouvrirAvecCode(code), f);
    return;
  }
  const c1 = f.querySelector<HTMLInputElement>(".c1")!.value, c2 = f.querySelector<HTMLInputElement>(".c2")!.value;
  const msg = f.querySelector<HTMLElement>(".c-msg")!, dire = (t: string) => { msg.textContent = t; msg.hidden = !t; };
  if (c1.length < 6) return dire("6 caractères minimum.");
  if (c1 !== c2) return dire("Les deux codes ne sont pas identiques.");
  dire("Création…");
  try {
    if (nom === "cr-code") { await coffre.creer(c1); armerVerrou(); toast("Code créé : tu peux cacher des infos"); }
    else { await coffre.changerCode(c1); toast("Code changé"); }
    rendreFeuille(); rendre();
  } catch (err: any) {
    if (err?.message === "existe") { toast("Un code existe déjà : déverrouille avec lui"); rendreFeuille(); }
    else dire("Échec : vérifie ta connexion et réessaie.");
  }
});

// ---------- Dictée vocale (reconnaissance de Chrome, en français) ----------
const Reco = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
let dictee: { r: any; actif: boolean; bouton: HTMLElement | null } | null = null;
function arreterDictee() {
  if (!dictee) return;
  dictee.actif = false; dictee.bouton?.setAttribute("aria-pressed", "false");
  try { dictee.r.stop(); } catch { /* déjà arrêtée */ }
  dictee = null;
}
// Phrase par phrase : on relance l'écoute à chaque fin tant que le bouton est actif
// (le mode continu de Chrome sur Android répète les phrases).
function dicter(cible: HTMLInputElement | HTMLTextAreaElement, bouton: HTMLElement | null) {
  if (!Reco) { toast("Dictée indisponible sur ce navigateur"); return; }
  if (dictee) { arreterDictee(); return; }
  const commande = cible.id === "cmd";
  const d = { r: new Reco(), actif: true, bouton };
  dictee = d;
  bouton?.setAttribute("aria-pressed", "true");
  let base = "";
  d.r.lang = "fr-FR"; d.r.interimResults = true; d.r.continuous = false; d.r.maxAlternatives = 1;
  d.r.onstart = () => { base = cible.value && !commande ? cible.value.replace(/\s*$/, " ") : ""; };
  d.r.onresult = (e: any) => {
    let texte = "";
    for (let k = 0; k < e.results.length; k++) texte += e.results[k][0].transcript;
    if (!commande && texte) texte = texte[0].toUpperCase() + texte.slice(1);
    cible.value = base + texte;
    if (commande && e.results[e.results.length - 1].isFinal) { arreterDictee(); lancerCommande(cible.value.toLowerCase()); }
  };
  d.r.onerror = (e: any) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    toast(e.error === "not-allowed" ? "Micro refusé : autorise-le pour NeuroSpace" : e.error === "network" ? "La dictée a besoin du réseau" : "Dictée interrompue");
    if (dictee === d) arreterDictee();
  };
  d.r.onend = () => { if (d.actif && dictee === d) { try { d.r.start(); } catch { arreterDictee(); } } };
  try { d.r.start(); } catch { arreterDictee(); toast("Appuie sur 🎤 pour dicter"); }
}

// ---------- Partage et raccourcis d'icône ----------
const demarrage = new URLSearchParams(location.search);
let actionDemarrage: string | null = demarrage.get("action") || (["titre", "texte", "lien"].some((k) => demarrage.get(k)) ? "partage" : null);
if (actionDemarrage) history.replaceState(history.state, "", location.pathname + (store.DEMO ? "?demo" : ""));
// Partage reçu par le service worker (texte + images), sinon par l'adresse (ancienne version de l'appli installée).
async function lirePartage(): Promise<{ titre: string; texte: string; lien: string; fichiers: Blob[] }> {
  const parAdresse = { titre: demarrage.get("titre") || "", texte: demarrage.get("texte") || "", lien: demarrage.get("lien") || "", fichiers: [] as Blob[] };
  try {
    const c = await caches.open("partage"), m = await c.match("meta");
    if (!m) return parAdresse;
    const meta = await m.json(), fichiers: Blob[] = [];
    for (let k = 0; k < (meta.n || 0); k++) { const r = await c.match(`f${k}`); if (r) fichiers.push(await r.blob()); }
    for (const k of await c.keys()) await c.delete(k);
    return { titre: meta.titre || "", texte: meta.texte || "", lien: meta.lien || "", fichiers };
  } catch { return parAdresse; }
}
function brouillonPartage(p: { titre: string; texte: string; lien: string }): { titre: string; texte: string } {
  const titre = p.titre.trim(), texte = p.texte.trim(), lien = p.lien.trim();
  const urls = [lien, ...(texte.match(/https?:\/\/\S+/g) || [])].filter(Boolean);
  const sansLien = texte.replace(/https?:\/\/\S+/g, "").trim();
  let t = titre || sansLien.split("\n")[0].slice(0, 80);
  if (!t && urls[0]) { try { t = new URL(urls[0]).hostname.replace(/^www\./, ""); } catch { t = urls[0].slice(0, 80); } }
  const corps = [sansLien && sansLien !== t ? sansLien : "", ...new Set(urls)].filter(Boolean).join("\n");
  return { titre: t, texte: corps };
}
function lancerActionDemarrage() {
  const a = actionDemarrage;
  if (!a || !compte || !etat.pret) return;
  actionDemarrage = null;
  const nouvelle = (brouillon?: { titre: string; texte: string }) =>
    ouvrir({ type: "info", id: null, mode: "ecriture", importance: 3, favori: false, cachee: false, supprimee: false, brouillon, images: [], ajoutees: [] });
  if (a === "partage") lirePartage().then((p) => {
    nouvelle(brouillonPartage(p));
    if (p.fichiers.length) ajouterFichiers(p.fichiers);
    toast("Partagé vers NeuroSpace : vérifie et enregistre");
  });
  else if (a === "nouvelle") { nouvelle(); $("f-titre")?.focus(); }
  else if (a === "dicter") { nouvelle(); const c = $<HTMLTextAreaElement>("f-texte"); if (c) dicter(c, feuilleEl.querySelector<HTMLElement>('[data-cible="f-texte"]')); }
  else if (a === "console") ouvrir({ type: "console" });
  else if (a === "revision") { const c = cartesDues(true); if (c.length) lancerRevision(c); else toast("Rien à réviser pour l'instant"); }
  else if (a === "chercher") { vue = "liste"; noter("ns.vue", vue); rendre(); $("q")?.focus(); }
}

// ---------- Carte d'activité : une case par jour sur un an, plus rouge quand on a noté davantage ----------
function htmlActivite(): string {
  const cle = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const parJour = new Map<string, number>();
  for (const i of etat.infos) parJour.set(cle(i.creeLe), (parJour.get(cle(i.creeLe)) || 0) + 1);
  const fin = new Date(); fin.setHours(0, 0, 0, 0);
  const debut = new Date(fin); debut.setDate(debut.getDate() - 7 * 52 - ((fin.getDay() + 6) % 7)); // un lundi, il y a 52 semaines
  const cases: { d: Date; n: number }[] = [];
  let total = 0, max = 1;
  for (const d = new Date(debut); d <= fin; d.setDate(d.getDate() + 1)) {
    const n = parJour.get(cle(d.getTime())) || 0;
    total += n; max = Math.max(max, n); cases.push({ d: new Date(d), n });
  }
  let serie = 0;
  for (const d = new Date(fin); (parJour.get(cle(d.getTime())) || 0) > 0; d.setDate(d.getDate() - 1)) serie++;
  const niveau = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
  return `<div class="activite"><p class="titre" style="margin-top:14px">Activité sur un an</p>
    <div class="grille-act" role="img" aria-label="${total} infos notées en un an">${cases.map((c) => `<i class="n${niveau(c.n)}" title="${c.d.toLocaleDateString("fr-FR")} : ${c.n} info${c.n > 1 ? "s" : ""}"></i>`).join("")}</div>
    <p class="msg">${total} info${total > 1 ? "s" : ""} notée${total > 1 ? "s" : ""} en un an · série en cours : ${serie} jour${serie > 1 ? "s" : ""}</p></div>`;
}

// ---------- Mémoire active : révisions, souvenir du jour, liens suggérés (étape 10) ----------
const JOUR = 86400000, HUIT_HEURES = 8 * 3600000;
const INTERVALLES = [1, 3, 7, 21, 60, 120]; // jours avant de revoir une info qu'on savait
const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const lisible = (i: Info) => !(i.cachee && !clair.has(i.id));
const aReviser = (i: Info) => (i.retenir || i.importance >= 4) && lisible(i) && !!(i.texte.trim() || i.images.length);
function jourRelatif(t: number) {
  const j = Math.round((t - Date.now()) / JOUR);
  return j <= 0 ? "aujourd'hui" : j === 1 ? "demain" : `dans ${j} jours`;
}
// Les infos dont la révision est due, les plus en retard d'abord (2 par séance).
function cartesDues(meme: boolean): string[] {
  const derniere = Number(memo("ns.rev.derniere", "0"));
  if (!meme && Date.now() - derniere < HUIT_HEURES - 30 * 60000) return [];
  return etat.infos.filter((i) => aReviser(i) && (i.rev?.prochaine ?? 0) <= Date.now())
    .sort((a, b) => (a.rev?.prochaine ?? 0) - (b.rev?.prochaine ?? 0) || b.importance - a.importance)
    .slice(0, 2).map((i) => i.id);
}
function lancerRevision(cartes: string[]) {
  ouvrir({ type: "revision", cartes, i: 0, montree: false, savais: 0, oublie: 0 });
}
function htmlRevision(f: Extract<Feuille, { type: "revision" }>): string {
  if (f.i >= f.cartes.length) {
    const prochaine = Date.now() + HUIT_HEURES;
    return `<div class="champs revision fin"><p class="r-gros">✓</p>
      <p><b>Révision terminée.</b> ${f.savais} su${f.savais > 1 ? "s" : ""}, ${f.oublie} à revoir bientôt.</p>
      <p class="msg">Prochaine révision vers ${new Date(prochaine).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.</p>
      <button class="primaire" data-act="fermer">Fermer</button></div>`;
  }
  const o = etat.infos.find((i) => i.id === f.cartes[f.i]);
  if (!o) { f.i++; return htmlRevision(f); }
  const s = sujetDe(o.sujetId);
  return `<div class="champs revision">
    <p class="r-compte">Souvenir ${f.i + 1} / ${f.cartes.length}</p>
    <div class="r-carte ${f.montree ? "retournee" : ""}" style="--c:${s ? esc(s.couleur) : "var(--line)"}">
      <p class="r-sujet">${s ? esc(s.nom) : "À organiser"}</p>
      <h3>${esc(o.titre)}</h3>
      ${f.montree
        ? `<div class="riche">${o.texte ? riche.enHtml(o.texte, resoudre) : ""}</div>
           ${o.images.length ? `<div class="galerie">${o.images.map((id) => `<div class="vignette"><img data-img="${esc(id)}" alt=""></div>`).join("")}</div>` : ""}`
        : `<p class="msg">Essaie de te rappeler ce que tu as noté, puis retourne la carte.</p>`}
    </div>
    ${f.montree
      ? `<div class="row"><button class="danger" data-act="rv-repondre" data-v="oublie">Oublié</button><button class="primaire" data-act="rv-repondre" data-v="savais">Je savais</button></div>`
      : `<button class="primaire" data-act="rv-montrer">Retourner la carte</button>`}
  </div>`;
}
function repondre(f: Extract<Feuille, { type: "revision" }>, savais: boolean) {
  const o = etat.infos.find((i) => i.id === f.cartes[f.i]);
  if (o) {
    const niveau = savais ? Math.min((o.rev?.niveau ?? -1) + 1, INTERVALLES.length - 1) : 0;
    const t = Date.now();
    const prochaine = savais ? t + INTERVALLES[niveau] * JOUR : t + HUIT_HEURES; // oubliée : revient à la séance suivante
    store.majInfo(o.id, { rev: { niveau, prochaine, derniere: t }, consulteLe: t });
  }
  if (savais) { f.savais++; sons.valider(); } else { f.oublie++; sons.erreur(); }
  f.i++; f.montree = false;
  if (f.i >= f.cartes.length) { noter("ns.rev.derniere", String(Date.now())); planifierRappel(); }
  rendreFeuille();
}
// Une info au hasard du jour, parmi celles qu'on n'a pas ouvertes depuis longtemps.
function souvenirDuJour(): Info | null {
  const l = etat.infos.filter((i) => lisible(i) && (i.texte.trim() || i.images.length)).sort((a, b) => a.consulteLe - b.consulteLe);
  if (!l.length) return null;
  let h = 0; for (const c of aujourdhui()) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return l[h % Math.max(1, Math.ceil(l.length / 3))];
}
function htmlRappels(): string {
  if (!etat.pret) return "";
  const dues = cartesDues(false).length, s = memo("ns.souvenir.vu", "") === aujourdhui() ? null : souvenirDuJour();
  return `${dues ? `<button class="rappel revision-due" data-act="reviser"><span>🧠</span><span><b>Tu te souviens ?</b> ${dues} souvenir${dues > 1 ? "s" : ""} à revoir</span><span>›</span></button>` : ""}
    ${s ? `<div class="rappel souvenir"><button data-act="ouvrir" data-id="${s.id}"><span>💭</span><span><b>Souvenir du jour</b> ${esc(s.titre)}</span></button><button class="rond" data-act="souvenir-ok" aria-label="Masquer jusqu'à demain">✕</button></div>` : ""}`;
}
// Liens suggérés : les infos qui partagent le plus de mots rares avec celle-ci.
const MOTS_VIDES = new Set("pour dans avec sans sous mais donc cette tout tous toute toutes leur leurs elle elles nous vous sont etre avoir fait faire plus moins tres aussi comme quand alors apres avant entre chez meme bien encore deja ainsi autre autres celle celui ceux faut peut voir notre votre quel quelle avoir était etait sera seront fois jour jours".split(" "));
const motsCles = (i: Info) => new Set(simple(i.titre + " " + riche.simplifier(i.texte)).split(/[^a-z0-9]+/).filter((m) => m.length >= 4 && !MOTS_VIDES.has(m) && !/^https?$|^www$/.test(m)));
function htmlSuggestionsLiens(o: Info): string {
  const moi = motsCles(o);
  if (!moi.size) return "";
  const deja = new Set([o.id, ...voisins(o.id).map((i) => i.id)]);
  const docs = etat.infos.filter(lisible), cles = new Map<string, Set<string>>(), freq = new Map<string, number>();
  for (const i of docs) { const m = motsCles(i); cles.set(i.id, m); for (const w of m) if (moi.has(w)) freq.set(w, (freq.get(w) || 0) + 1); }
  const l = docs.filter((i) => !deja.has(i.id)).map((i) => {
    let sc = 0;
    for (const w of cles.get(i.id)!) if (moi.has(w)) sc += Math.log(1 + docs.length / (freq.get(w) || 1));
    return { i, sc: sc * (i.sujetId && i.sujetId === o.sujetId ? 1.2 : 1) };
  }).filter((x) => x.sc > 1).sort((a, b) => b.sc - a.sc).slice(0, 3);
  if (!l.length) return "";
  return `<div class="etiquette">Peut-être lié à<div class="chips">${l.map(({ i }) =>
    `<button class="suggere" data-act="lier-suggere" data-id="${i.id}" style="--c:${esc(sujetDe(i.sujetId)?.couleur ?? "var(--line)")}"><i></i>+ ${esc(i.titre)}</button>`).join("")}</div></div>`;
}
// Rappels : le service worker est réveillé par Chrome et prévient si une révision est due.
async function planifierRappel() {
  if (memo("ns.rappels", "0") !== "1" || !("caches" in window)) return;
  const derniere = Number(memo("ns.rev.derniere", "0"));
  const candidates = etat.infos.filter(aReviser);
  if (!candidates.length) return;
  const premiere = Math.min(...candidates.map((i) => i.rev?.prochaine ?? 0));
  const prochaine = Math.max(derniere + HUIT_HEURES, premiere);
  const n = Math.min(2, candidates.filter((i) => (i.rev?.prochaine ?? 0) <= prochaine).length);
  try { await (await caches.open("revision")).put("prochaine", new Response(JSON.stringify({ prochaine, n }))); } catch { /* rien */ }
}
async function activerRappels() {
  if (memo("ns.rappels", "0") === "1") { noter("ns.rappels", "0"); toast("Rappels désactivés"); if (feuille?.type === "reglages") rendreFeuille(); return; }
  const reg = await navigator.serviceWorker?.ready.catch(() => null) as any;
  if (!reg || !("periodicSync" in reg) || !("Notification" in window)) { toast("Ton navigateur ne permet pas les rappels automatiques : utilise le bandeau « Tu te souviens ? » à l'ouverture"); return; }
  if ((await Notification.requestPermission()) !== "granted") { toast("Notifications refusées : autorise-les pour NeuroSpace dans les réglages Android"); return; }
  try { await reg.periodicSync.register("revision", { minInterval: HUIT_HEURES }); }
  catch { toast("Chrome n'autorise pas encore les rappels pour l'appli : installe-la et utilise-la quelques jours"); return; }
  noter("ns.rappels", "1"); planifierRappel();
  toast("Rappels activés (Chrome choisit le moment exact)");
  if (feuille?.type === "reglages") rendreFeuille();
}

// ---------- Ne rien perdre : corbeille, historique, restauration (étape 9) ----------
const TRENTE_JOURS = 30 * 86400000;
let purgeFaite = false;
function detruire(ids: string[]) {
  for (const id of ids) {
    const i = brutEtat.infos.find((x) => x.id === id);
    i?.images.forEach((x) => store.supprimerImage(x));
    store.supprimerInfo(id); clair.delete(id);
  }
}
function purgerCorbeille() {
  if (purgeFaite) return;
  purgeFaite = true;
  const vieilles = brutEtat.infos.filter((i) => i.supprimeLe && i.supprimeLe < Date.now() - TRENTE_JOURS).map((i) => i.id);
  if (vieilles.length) detruire(vieilles);
}
function htmlCorbeille(): string {
  const l = brutEtat.infos.filter((i) => i.supprimeLe).sort((a, b) => b.supprimeLe! - a.supprimeLe!);
  if (!l.length) return `<div class="champs"><p class="vide">La corbeille est vide.</p></div>`;
  const titre = (i: Info) => (i.cachee ? (clair.get(i.id)?.titre ?? "🔒 Info verrouillée") : i.titre);
  return `<div class="champs"><p class="msg">Les infos restent ici 30 jours, puis disparaissent pour toujours (images comprises).</p>
    <ul class="corbeille">${l.map((i) => {
      const reste = Math.max(0, Math.ceil((i.supprimeLe! + TRENTE_JOURS - Date.now()) / 86400000));
      return `<li><div><b>${esc(titre(i))}</b><span>encore ${reste} jour${reste > 1 ? "s" : ""}</span></div>
        <div class="ligne"><button data-act="recuperer" data-id="${i.id}">Récupérer</button><button class="danger" data-act="detruire" data-id="${i.id}">Supprimer</button></div></li>`;
    }).join("")}</ul>
    <button class="danger" data-act="vider">Vider la corbeille</button></div>`;
}
// Garde la version actuelle (titre + texte, chiffrés si l'info est cachée) avant une modification.
function garderVersion(id: string) {
  const b = brutEtat.infos.find((i) => i.id === id); if (!b) return;
  store.ajouterVersion(id, { le: b.modifieLe, titre: b.titre, texte: b.texte, cachee: b.cachee, chiffre: b.chiffre });
}
const versionsClaires = new Map<string, { titre: string; texte: string }>(); // clé : id + date
async function dechiffrerVersions(f: Extract<Feuille, { type: "historique" }>) {
  if (!f.versions || !coffre.ouvert()) return;
  let change = false;
  for (const v of f.versions) {
    const k = f.id + v.le;
    if (v.cachee && v.chiffre && !versionsClaires.has(k)) { try { versionsClaires.set(k, await coffre.dechiffrer(f.id, v.chiffre)); change = true; } catch { /* illisible */ } }
  }
  if (change && feuille === f) rendreFeuille();
}
const contenuVersion = (id: string, v: store.Version) => (v.cachee ? versionsClaires.get(id + v.le) ?? null : { titre: v.titre, texte: v.texte });
function htmlHistorique(f: Extract<Feuille, { type: "historique" }>): string {
  if (!f.versions) return `<div class="champs"><p class="msg">Chargement…</p></div>`;
  if (!f.versions.length) return `<div class="champs"><p class="vide">Aucune ancienne version.<br>Elles apparaissent à partir de la prochaine modification du titre ou du texte.</p></div>`;
  return `<div class="champs"><p class="msg">Les 10 dernières versions du titre et du texte, la plus récente en haut.</p>
    <ul class="versions">${f.versions.map((v, k) => {
      const c = contenuVersion(f.id, v), ouverte = f.ouverte === k;
      return `<li><button class="v-tete" data-act="version" data-v="${k}" aria-expanded="${ouverte}">
          <b>${new Date(v.le).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</b>
          <span>${c ? esc(c.titre) : "🔒 Version chiffrée (déverrouille pour la lire)"}</span></button>
        ${ouverte && c ? `<div class="v-corps"><div class="riche">${c.texte ? riche.enHtml(c.texte, resoudre) : `<p class="msg">Pas de texte.</p>`}</div>
          <button class="primaire" data-act="restaurer-version" data-v="${k}">Revenir à cette version</button></div>` : ""}</li>`;
    }).join("")}</ul></div>`;
}
async function restaurerVersion(id: string, k: number) {
  if (feuille?.type !== "historique" || !feuille.versions) return;
  const v = feuille.versions[k], c = v && contenuVersion(id, v), o = etat.infos.find((i) => i.id === id);
  if (!c || !o) return;
  garderVersion(id);
  const t = Date.now();
  if (o.cachee) {
    try { const ch = await coffre.chiffrer(id, c.titre, c.texte); clair.set(id, { chiffre: ch, titre: c.titre, texte: c.texte }); store.majInfo(id, { chiffre: ch, modifieLe: t }); }
    catch { toast("Coffre verrouillé : version non restaurée"); return; }
  } else store.majInfo(id, { titre: c.titre, texte: c.texte, modifieLe: t });
  toast("Version restaurée");
  ouvrirInfo(id);
}
function htmlSecurite(): string {
  const n = brutEtat.infos.filter((i) => i.supprimeLe).length;
  return `<div class="champs" style="padding-top:0">
    <button data-act="corbeille">🗑 Corbeille (${n})</button>
    <button data-act="restaurer-drive">⟲ Restaurer depuis Google Drive</button>
    <button data-act="rappels">🔔 Rappels de révision ${memo("ns.rappels", "0") === "1" ? "(activés)" : ""}</button>
    <p class="msg">Robot Google : copie Drive et sauvegarde à jour toutes les 10 minutes, même appli fermée.
      <a href="https://github.com/Retrotiti/NeuroSpace/blob/main/robot/LISEZMOI.md" target="_blank" rel="noopener">Comment l'installer</a></p>
  </div>`;
}
async function demanderRestauration() {
  if (!compte) return;
  if (!drive.active()) { toast("Active d'abord la copie Google Drive"); return; }
  if (!drive.jetonValide()) {
    if (!drive.pret()) { toast("Connexion à Google… réessaie dans une seconde"); drive.preparer(compte.email).catch(() => {}); return; }
    try { await drive.autoriser(false); } catch { toast("Autorisation Google annulée"); return; }
  }
  toast("Lecture de la sauvegarde…");
  try {
    const s = await drive.lireSauvegarde(compte.uid);
    if (!s) { toast("Aucune sauvegarde trouvée dans ton Drive"); return; }
    ouvrir({ type: "restauration", sauvegarde: s });
  } catch { toast("Impossible de lire la sauvegarde"); }
}
function htmlRestauration(s: drive.Sauvegarde): string {
  const ids = new Set(brutEtat.infos.map((i) => i.id)), sids = new Set(brutEtat.sujets.map((x) => x.id));
  const manquantes = s.infos.filter((i) => !ids.has(i.id)), sujetsManquants = s.sujets.filter((x) => !sids.has(x.id));
  const coffreManquant = !!s.coffre && !coffre.configure();
  const rien = !manquantes.length && !sujetsManquants.length && !coffreManquant;
  return `<div class="champs">
    <section class="panneau"><dl class="stat large">
      <dt>Sauvegarde du</dt><dd>${new Date(s.date).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</dd>
      <dt>Faite par</dt><dd>${s.par === "robot" ? "le robot Google" : "l'appli"}</dd>
      <dt>Infos dedans</dt><dd>${s.infos.length}</dd>
      <dt>Infos absentes ici</dt><dd>${manquantes.length}</dd>
      <dt>Sujets absents ici</dt><dd>${sujetsManquants.length}</dd>
      <dt>Clés des infos cachées</dt><dd>${coffreManquant ? "à remettre" : "déjà là"}</dd>
    </dl></section>
    ${rien ? `<p class="msg">Rien à restaurer : tout ce que contient la sauvegarde est déjà dans NeuroSpace.</p>` : `
    <p class="msg">La restauration ajoute seulement ce qui manque. Elle ne remplace et ne supprime rien.</p>
    <form class="champs" data-form="restaurer"><label>Tape RESTAURER pour confirmer<input class="r-ok" autocomplete="off" autocapitalize="characters"></label>
      <button class="primaire" type="submit">Restaurer ${manquantes.length} info${manquantes.length > 1 ? "s" : ""}</button></form>`}
    <p class="msg">Les images sont gardées par le robot Google dans le dossier « NeuroSpace - images » de ton Drive ; sa fonction <code>restaurerImages</code> les remet si elles manquent.</p>
  </div>`;
}
async function restaurer(s: drive.Sauvegarde) {
  const ids = new Set(brutEtat.infos.map((i) => i.id)), sids = new Set(brutEtat.sujets.map((x) => x.id));
  let n = 0;
  for (const x of s.sujets) if (!sids.has(x.id)) store.ecrireSujet(x);
  for (const i of s.infos) if (!ids.has(i.id)) { store.ecrireInfo({ ...i, miniature: null, images: Array.isArray(i.images) ? i.images : [], liens: Array.isArray(i.liens) ? i.liens : [], supprimeLe: i.supprimeLe ?? null }); n++; }
  if (s.coffre && !coffre.configure()) { try { await coffre.restaurer(s.coffre); } catch { /* réseau */ } }
  toast(`${n} info${n > 1 ? "s" : ""} restaurée${n > 1 ? "s" : ""}`);
  fermer();
}
document.addEventListener("submit", (e) => {
  const f = e.target as HTMLFormElement;
  if (f.dataset.form !== "restaurer") return;
  e.preventDefault();
  if (f.querySelector<HTMLInputElement>(".r-ok")!.value.trim().toUpperCase() !== "RESTAURER") { toast("Tape RESTAURER pour confirmer"); return; }
  if (feuille?.type === "restauration") restaurer(feuille.sauvegarde);
});

function htmlReglages(): string {
  const sy = synchro(), h = sante();
  return `<div class="champs">
    <section class="panneau"><dl class="stat">
      <dt>Compte</dt><dd>${esc(compte?.email ?? "")}</dd>
      <dt>Mémoire</dt><dd><span class="dot ${sy.cls}"></span>${sy.texte}</dd>
      <dt>Infos</dt><dd>${etat.infos.length}</dd>
      <dt>Liens</dt><dd>${nbLiens()}</dd>
      <dt>Sujets</dt><dd>${etat.sujets.length}</dd>
    </dl></section>
    <section class="panneau"><p class="titre">Santé du cerveau</p><dl class="stat large">
      <dt>Infos isolées (sans lien)</dt><dd>${h.isolees}</dd>
      <dt>À organiser</dt><dd>${h.aOrganiser}</dd>
      <dt>Doublons possibles</dt><dd>${h.doublons}</dd>
      <dt>Pas consultées depuis 90 jours</dt><dd>${h.oubliees}</dd>
    </dl>${htmlActivite()}</section>
    <section class="panneau"><p class="titre">Écran et sons</p><div class="champs" style="padding-top:0">
      ${segStyle(lireStyle())}
      <div class="etiquette">Couleur de l'écran${lireStyle() === "terminal" ? "" : " (style Ordinateur)"}<div class="defile choix">${ECRANS.map(([v, t]) => `<button data-act="ecran" data-v="${v}" aria-pressed="${reglageEcran("ns.ecran", "rouge") === v}"><i class="pastille-ecran ${v}"></i>${t}</button>`).join("")}</div></div>
      <div class="etiquette">Lignes de balayage<div class="seg trois">${BALAYAGES.map(([v, t]) => `<button data-act="balayage" data-v="${v}" aria-pressed="${reglageEcran("ns.balayage", "fort") === v}">${t}</button>`).join("")}</div></div>
      <button class="bascule" data-act="sons" aria-pressed="${sons.actifs()}">🔊 Sons rétro</button>
    </div></section>
    <section class="panneau"><p class="titre">Infos cachées</p>${htmlCoffre()}</section>
    <section class="panneau"><p class="titre">Copie Google Drive</p>${htmlDrive()}</section>
    <section class="panneau"><p class="titre">Ne rien perdre</p>${htmlSecurite()}</section>
    <button data-act="deconnexion">Se déconnecter</button>
    <p class="pied">${VERSION}</p>
  </div>`;
}

// ---------- Actions ----------
const presser = (act: string, v: string) =>
  feuilleEl.querySelectorAll<HTMLElement>(`[data-act="${act}"]`).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));

function agir(act: string, el: HTMLElement) {
  const id = el.dataset.id ?? "", v = el.dataset.v ?? "";
  switch (act) {
    case "connexion": connexion(); break;
    case "deconnexion": fermer(); signOut(auth); break;
    case "style": poserStyle(v as Style); feuille ? rendreFeuille() : rendre(); break;
    case "ecran": poserEcran("ecran", v); if (lireStyle() !== "terminal") { poserStyle("terminal"); } rendreFeuille(); sons.valider(); break;
    case "balayage": poserEcran("balayage", v); rendreFeuille(); break;
    case "sons": { const oui = !sons.actifs(); try { localStorage.setItem("ns.sons", oui ? "1" : "0"); } catch { /* rien */ } el.setAttribute("aria-pressed", String(oui)); if (oui) sons.demarrage(); break; }
    case "reglages": ouvrir({ type: "reglages" }); if (compte && drive.configure()) drive.preparer(compte.email).catch(() => {}); break;
    case "drive-activer": driveDepuisAppui(true); break;
    case "drive-maj": driveDepuisAppui(false); break;
    case "drive-off": drive.activer(false); driveEtat = "off"; majDriveUi(); toast("Copie Drive désactivée (le fichier reste dans ton Drive)"); break;
    case "console": ouvrir({ type: "console" }); break;
    case "cmd": if (el.dataset.arg === "1") { const c = $<HTMLInputElement>("cmd"); c.value = v + " "; c.focus(); } else lancerCommande(v); break;
    case "liste": liste = v as Liste; rendre(); window.scrollTo(0, 0); break;
    case "sujet": filtreSujet = filtreSujet === id && liste !== "organiser" ? null : id; if (liste === "organiser") liste = "toutes"; rendre(); break;
    case "favori": { const i = etat.infos.find((x) => x.id === id); if (i) store.majInfo(id, { favori: !i.favori }); break; }
    case "nouvelle": ouvrir({ type: "info", id: null, mode: "ecriture", importance: 3, favori: false, cachee: false, supprimee: false, images: [], ajoutees: [] }); $("f-titre")?.focus(); break;
    case "ouvrir": ouvrirInfo(id); break;
    case "fermer": fermer(); break;
    case "vue": vue = vue === "cerveau" ? "liste" : "cerveau"; noter("ns.vue", vue); liaison = false; rendre(); window.scrollTo(0, 0); break;
    case "dim": troisD = !troisD; noter("ns.3d", troisD ? "1" : "0"); cerveau.mode(troisD); rendre(); break;
    case "recentrer": cerveau.recentrer(); break;
    case "modifier": if (feuille?.type === "info") { feuille.mode = "ecriture"; rendreFeuille(); } break;
    case "enregistrer":
      if (feuille?.type !== "info") break;
      arreterDictee();
      if (!feuille.id) { fermer(); break; } // une nouvelle info s'enregistre en fermant
      enregistrerInfo(feuille);
      feuille.mode = "lecture"; rendreFeuille();
      break;
    case "ouvrir-lien": ouvrirInfo(id); break;
    case "creer-lien": ouvrir({ type: "info", id: null, mode: "ecriture", importance: 3, favori: false, cachee: false, supprimee: false, brouillon: { titre: el.dataset.titre || "", texte: "" }, images: [], ajoutees: [] }); break;
    case "lire-favori": if (feuille?.type === "info" && feuille.id) { const fid = feuille.id, o = etat.infos.find((i) => i.id === fid); if (o) { store.majInfo(o.id, { favori: !o.favori }); feuille.favori = !o.favori; } } break;
    case "cocher": {
      if (feuille?.type !== "info" || !feuille.id) break;
      const fid = feuille.id, o = etat.infos.find((i) => i.id === fid); if (!o) break;
      const fait = el.getAttribute("aria-pressed") !== "true";
      el.setAttribute("aria-pressed", String(fait)); el.textContent = fait ? "✓" : ""; el.closest("li")?.classList.toggle("fait", fait);
      sauverTexte(o, riche.basculerCase(o.texte, Number(el.dataset.ligne)));
      break;
    }
    case "fmt": { const ta = $<HTMLTextAreaElement>("f-texte"); if (ta) riche.formater(ta, v); break; }
    case "sugg": insererSuggestion(el.dataset.titre || ""); break;
    case "dicter": { const c = $<HTMLInputElement>(el.dataset.cible || ""); if (c) dicter(c, el); break; }
    case "filtres": filtresOuverts = !filtresOuverts; rendre(); break;
    case "imp": impMin = Number(v); rendre(); break;
    case "periode": periode = Number(v); rendre(); break;
    case "raz": recherche = ""; impMin = 0; periode = 0; resultatsMasques = false; rendre(); break;
    case "claude-question": demanderClaude(`Ma question : ${recherche.trim()}`); break;
    case "claude-ranger": {
      const l = etat.infos.filter((i) => !i.cachee && !i.supprimeLe && sansSujet(i));
      demanderClaude(`Range mes infos « À organiser » (sans sujet) : ${l.map((i) => `« ${i.titre} » (Réf ${i.id.slice(0, 8)})`).join(", ")}. ` +
        `Propose pour chacune un sujet (existant de préférence, sinon nouveau) et les liens utiles avec mes autres infos, sous forme de liste. Quand je dis oui, écris les blocs ### MODIF.`);
      break;
    }
    case "claude-info": {
      const f = feuille, fid = f?.type === "info" ? f.id : null;
      const o = fid ? etat.infos.find((i) => i.id === fid) : undefined;
      if (o && !o.cachee) demanderClaude(`À propos de mon info « ${o.titre} » (Réf ${o.id.slice(0, 8)}) : `);
      break;
    }
    case "aller": selection = id; liaison = false; resultatsMasques = true; filtresOuverts = false; cerveau.viser(id); $<HTMLInputElement>("q")?.blur(); rendre(); break;
    case "relier": liaison = !liaison; rendre(); break;
    case "deselect": selection = null; liaison = false; rendre(); break;
    case "choisir-lien": $("choix").hidden = false; remplirChoix(); $("l-rech").focus(); break;
    case "lier": case "delier": if (feuille?.type === "info" && feuille.id) basculerLien(feuille.id, id); break;
    case "importance": if (feuille?.type === "info") { feuille.importance = Number(v); presser("importance", v); } break;
    case "ed-cachee": {
      if (feuille?.type !== "info") break;
      if (feuille.cachee) feuille.cachee = false;
      else if (!coffre.configure()) { toast("Crée d'abord ton code : ⚙ › Infos cachées"); break; }
      else if (!coffre.ouvert()) { $("dv-inline").hidden = false; $("dv-inline").scrollIntoView({ block: "nearest" }); break; }
      else feuille.cachee = true;
      el.setAttribute("aria-pressed", String(feuille.cachee));
      break;
    }
    case "verrouiller": verrouillerTout(); break;
    case "dv-empreinte": deverrouiller(() => coffre.ouvrirAvecEmpreinte(), el); break;
    case "cf-empreinte": {
      if (!compte) break;
      coffre.ajouterEmpreinte(compte.email)
        .then(() => { toast("Empreinte ajoutée"); rendreFeuille(); })
        .catch((e) => toast(e?.message === "prf" ? "Cet appareil ne permet pas d'utiliser l'empreinte pour chiffrer : garde le code" : "Empreinte non ajoutée"));
      break;
    }
    case "cf-changer": { const f = feuilleEl.querySelector<HTMLElement>('[data-form="ch-code"]'); if (f) { f.hidden = !f.hidden; f.querySelector("input")?.focus(); } break; }
    case "ed-retenir": if (feuille?.type === "info") { feuille.retenir = !feuille.retenir; el.setAttribute("aria-pressed", String(feuille.retenir)); } break;
    case "ed-favori": if (feuille?.type === "info") { feuille.favori = !feuille.favori; el.setAttribute("aria-pressed", String(feuille.favori)); } break;
    case "demander-suppr": $("confirme").hidden = false; $("confirme").scrollIntoView({ block: "nearest" }); break;
    case "annuler-suppr": $("confirme").hidden = true; break;
    case "suppr-info": if (feuille?.type === "info" && feuille.id) {
      const fid = feuille.id, o = etat.infos.find((i) => i.id === fid);
      feuille.ajoutees.filter((x) => !o?.images.includes(x)).forEach((x) => store.supprimerImage(x)); // images jamais enregistrées
      feuille.supprimee = true; store.majInfo(fid, { supprimeLe: Date.now() }); fermer();
      toast("Info mise à la corbeille", { libelle: "Annuler", faire: () => { store.majInfo(fid, { supprimeLe: null }); toast("Info récupérée"); } });
    } break;
    case "reviser": { const c = cartesDues(false); if (c.length) lancerRevision(c); else toast("Rien à réviser pour l'instant"); break; }
    case "rv-montrer": if (feuille?.type === "revision") { feuille.montree = true; rendreFeuille(); } break;
    case "rv-repondre": if (feuille?.type === "revision") repondre(feuille, v === "savais"); break;
    case "souvenir-ok": noter("ns.souvenir.vu", aujourdhui()); rendre(); break;
    case "lier-suggere": if (feuille?.type === "info" && feuille.id) basculerLien(feuille.id, id); break;
    case "rappels": activerRappels(); break;
    case "toast-action": { const f = actionToast; actionToast = null; toastEl.classList.remove("vu", "action"); f?.(); break; }
    case "corbeille": ouvrir({ type: "corbeille" }); break;
    case "recuperer": store.majInfo(id, { supprimeLe: null }); toast("Info récupérée"); break;
    case "detruire": if (el.dataset.ok === "1") { detruire([id]); toast("Supprimée pour toujours"); } else { el.dataset.ok = "1"; el.textContent = "Confirmer ?"; } break;
    case "vider": if (el.dataset.ok === "1") { detruire(brutEtat.infos.filter((i) => i.supprimeLe).map((i) => i.id)); toast("Corbeille vidée"); } else { el.dataset.ok = "1"; el.textContent = "Vraiment tout supprimer ?"; } break;
    case "historique": if (feuille?.type === "info" && feuille.id) { const fid = feuille.id; ouvrir({ type: "historique", id: fid, versions: null, ouverte: -1 }); store.lireHistorique(fid).then((v) => { if (feuille?.type === "historique" && feuille.id === fid) { feuille.versions = v; rendreFeuille(); } }); } break;
    case "version": if (feuille?.type === "historique") { feuille.ouverte = feuille.ouverte === Number(v) ? -1 : Number(v); rendreFeuille(); } break;
    case "restaurer-version": if (feuille?.type === "historique") restaurerVersion(feuille.id, Number(v)); break;
    case "restaurer-drive": demanderRestauration(); break;
    case "retirer-image": if (feuille?.type === "info") { const f = feuille; f.images = f.images.filter((x) => x !== id); majGalerieEdition(f); } break;
    case "voir-image": voirImage(Number(el.dataset.k) || 0); break;
    case "sujets": ouvrir({ type: "sujets", edition: null, couleur: PALETTE[0] }); break;
    case "suj-nouveau": if (feuille?.type === "sujets") { feuille.edition = "nouveau"; feuille.couleur = PALETTE[etat.sujets.length % PALETTE.length]; rendreFeuille(); $("s-nom")?.focus(); } break;
    case "suj-editer": if (feuille?.type === "sujets") { feuille.edition = id; feuille.couleur = sujetDe(id)?.couleur ?? PALETTE[0]; rendreFeuille(); } break;
    case "suj-liste": if (feuille?.type === "sujets") { feuille.edition = null; rendreFeuille(); } break;
    case "couleur": if (feuille?.type === "sujets") { feuille.couleur = v; presser("couleur", v); } break;
    case "suj-enregistrer": {
      if (feuille?.type !== "sujets" || !feuille.edition) break;
      const nom = val("s-nom").trim(), parentId = val("s-parent") || null;
      if (!nom) { $("s-nom").focus(); toast("Donne un nom au sujet"); break; }
      const s = sujetDe(feuille.edition);
      if (s) store.ecrireSujet({ ...s, nom, couleur: feuille.couleur, parentId });
      else creerSujet(nom, parentId, feuille.couleur);
      feuille.edition = null; rendreFeuille(); toast("Sujet enregistré");
      break;
    }
    case "suppr-sujet":
      if (feuille?.type === "sujets" && feuille.edition) {
        if (filtreSujet === feuille.edition) filtreSujet = null;
        store.supprimerSujet(feuille.edition); feuille.edition = null; rendreFeuille(); toast("Sujet supprimé");
      }
      break;
  }
}
document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (el) agir(el.dataset.act!, el);
});
document.addEventListener("change", (e) => {
  const fi = e.target as HTMLInputElement;
  if (fi.id === "f-images") { const l = [...(fi.files ?? [])]; fi.value = ""; if (l.length) ajouterFichiers(l); return; }
  const el = e.target as HTMLSelectElement;
  if (el.id !== "f-sujet") return;
  const champ = $<HTMLInputElement>("f-nouveau");
  champ.hidden = el.value !== "__nouveau";
  if (!champ.hidden) champ.focus();
});
document.addEventListener("input", (e) => { if ((e.target as HTMLElement).id === "l-rech") remplirChoix(); });

// ---------- Connexion ----------
async function connexion() {
  connexionEnCours = true; erreurConnexion = ""; rendre();
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (e: any) {
    const code: string = e?.code || "inconnu";
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") { await signInWithRedirect(auth, googleProvider); return; }
    const textes: Record<string, string> = {
      "auth/popup-closed-by-user": "Connexion annulée.",
      "auth/cancelled-popup-request": "Connexion annulée.",
      "auth/unauthorized-domain": "Domaine non autorisé dans Firebase (Authentication › Paramètres › Domaines autorisés).",
      "auth/network-request-failed": "Pas de réseau. Réessaie une fois connecté.",
    };
    erreurConnexion = textes[code] || `Erreur (${code}).`;
  }
  connexionEnCours = false; rendre();
}

function surDonnees(e: Etat) {
  brutEtat = e;
  etat = affichage(e);
  if (coffre.ouvert()) dechiffrerTout();
  cerveau.donnees(etat.infos, etat.sujets);
  cerveau.respirer(e.enAttente);
  rendre();
  if (feuille?.type === "info" && feuille.id && $("liens")) $("liens").innerHTML = htmlLiens(feuille.id);
  if (feuille?.type === "reglages" || (feuille?.type === "sujets" && !feuille.edition)) rendreFeuille();
  if (feuille?.type === "info" && feuille.mode === "lecture") rafraichirLecture();
  if (e.pret) { planifierCopie(); lancerActionDemarrage(); purgerCorbeille(); planifierRappel(); }
  if (feuille?.type === "corbeille") rendreFeuille();
}
function entrer(c: typeof compte) {
  compte = c; authPret = true; connexionEnCours = false;
  etat = store.vide(); liste = "toutes"; filtreSujet = null;
  coffre.verrouiller(); clair.clear();
  if (c) { store.ecouter(c.uid, surDonnees); coffre.charger(c.uid).then(() => { if (feuille?.type === "reglages") rendreFeuille(); }); }
  else store.arreter();
  if (c && drive.configure() && drive.active()) drive.preparer(c.email).catch(() => {});
  rendre();
}
if (store.DEMO) entrer({ uid: "demo", email: "demo@exemple.fr" });
else onAuthStateChanged(auth, (u) => entrer(u ? { uid: u.uid, email: u.email || u.displayName || "Connecté" } : null));

window.addEventListener("online", () => { surDonnees(brutEtat); planifierCopie(1000); if (compte && coffre.enErreur()) coffre.charger(compte.uid).then(() => { if (feuille?.type === "reglages") rendreFeuille(); }); });
window.addEventListener("offline", () => surDonnees(brutEtat));
rendre();

// ---------- Séquence de démarrage façon vieux PC (style « ordinateur » seulement) ----------
if (lireStyle() === "terminal" && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const ecran = document.createElement("div"); ecran.id = "boot";
  document.body.append(ecran);
  const lignes = [
    `<b>NEUROSPACE BIOS</b> ${VERSION.split(" ")[0]}`, "(C) 2026 SYSTÈMES RETROTITI", "",
    "CORTEX PRÉFRONTAL ........ <i>OK</i>", "TEST MÉMOIRE 640K ........ <i>OK</i>",
    `LIAISON SYNCHRO .......... <i>${navigator.onLine ? "EN LIGNE" : "LOCALE"}</i>`, "CHARGEMENT DU GRAPHE ...",
    () => { const s = souvenirDuJour(); return s ? `SOUVENIR DU JOUR ......... <i>« ${esc(s.titre.slice(0, 40))} »</i>` : ""; },
    "", "&gt; PRÊT_",
  ];
  let k = 0;
  const finir = () => { clearInterval(tic); ecran.classList.add("fin"); setTimeout(() => ecran.remove(), 400); };
  const tic = setInterval(() => {
    if (k >= lignes.length) { finir(); return; }
    const l = lignes[k++], t = typeof l === "function" ? l() : l;
    if (k === lignes.length) sons.demarrage(); else if (t) sons.ligneBoot();
    if (t !== "" || typeof l !== "function") ecran.insertAdjacentHTML("beforeend", t + "\n");
  }, 130);
  ecran.addEventListener("click", finir);
}
