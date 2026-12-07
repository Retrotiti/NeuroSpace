import "./style.css";
import { registerSW } from "virtual:pwa-register";
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type User } from "firebase/auth";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth, db, googleProvider } from "./firebase";
import { startBackground } from "./background";

registerSW({ immediate: true });

const VERSION = "v0.1 · étape 1";
const app = document.getElementById("app")!;

// ---- Style (classique / ordinateur), mémorisé sur l'appareil ----
type Style = "terminal" | "classic";
const getStyle = (): Style => {
  try { return (localStorage.getItem("ns.style") as Style) || "terminal"; } catch { return "terminal"; }
};
const setStyle = (s: Style) => {
  document.documentElement.dataset.style = s;
  try { localStorage.setItem("ns.style", s); } catch { /* stockage indisponible */ }
};
setStyle(getStyle());

// ---- État ----
let user: User | null = null;
let busy = false;
let error = "";
let sync: "idle" | "ok" | "rules" | "offline" | "error" = "idle";

const esc = (s: string) => s.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]!));

const errText = (code: string): string => {
  const map: Record<string, string> = {
    "auth/popup-closed-by-user": "Connexion annulée.",
    "auth/cancelled-popup-request": "Connexion annulée.",
    "auth/unauthorized-domain": "Domaine non autorisé : ajoute retrotiti.github.io dans Firebase › Authentication › Paramètres › Domaines autorisés.",
    "auth/operation-not-allowed": "La connexion Google n'est pas activée dans Firebase.",
    "auth/network-request-failed": "Pas de réseau. Réessaie une fois connecté.",
  };
  return map[code] || `Erreur (${code}).`;
};

async function login() {
  busy = true; error = ""; render();
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (e: any) {
    const code = e?.code || "inconnu";
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, googleProvider);
      return;
    }
    error = errText(code);
  }
  busy = false; render();
}

// Test de synchro : écrit un petit document dans l'espace du compte.
async function pingSync(u: User) {
  if (!navigator.onLine) { sync = "offline"; render(); return; }
  try {
    await setDoc(doc(db, "users", u.uid, "meta", "appareil"), { derniereVisite: serverTimestamp(), version: VERSION }, { merge: true });
    sync = "ok";
  } catch (e: any) {
    sync = e?.code === "permission-denied" ? "rules" : "error";
  }
  render();
}

const syncLine = () => {
  switch (sync) {
    case "ok": return `<span class="dot ok"></span>Synchronisée`;
    case "rules": return `<span class="dot warn"></span>Règles de sécurité à installer`;
    case "offline": return `<span class="dot"></span>Hors ligne (synchro au retour du réseau)`;
    case "error": return `<span class="dot warn"></span>Erreur de synchro`;
    default: return `<span class="dot"></span>Vérification…`;
  }
};

function render() {
  const online = navigator.onLine;
  const style = getStyle();
  app.innerHTML = `
    <header class="brand">
      <h1>Neuro<b>Space</b></h1>
      <p>Personal knowledge system</p>
    </header>

    <section class="panel">
      <dl class="stat">
        <dt>Réseau</dt><dd><span class="dot ${online ? "ok" : ""}"></span>${online ? "En ligne" : "Hors ligne"}</dd>
        <dt>Compte</dt><dd>${user ? esc(user.email || user.displayName || "Connecté") : "Non connecté"}</dd>
        ${user ? `<dt>Mémoire</dt><dd>${syncLine()}</dd>` : ""}
        <dt>Infos</dt><dd>0 (étape 2)</dd>
      </dl>
    </section>

    ${user ? `
      <section class="panel">
        <p class="section-title">Connecté</p>
        <p class="msg">Ton cerveau est prêt à recevoir ses premières infos. Le cerveau en points et la prise de notes arrivent dans les prochaines étapes.</p>
        <div class="row" style="margin-top:14px"><button id="logout">Se déconnecter</button></div>
      </section>` : `
      <section class="panel">
        <p class="section-title">Connexion</p>
        <button class="primary" id="login" ${busy ? "disabled" : ""}>${busy ? "Connexion…" : "Se connecter avec Google"}</button>
        ${error ? `<p class="msg err" style="margin-top:10px">${esc(error)}</p>` : ""}
      </section>`}

    <section class="panel">
      <p class="section-title">Style</p>
      <div class="seg" role="group" aria-label="Style d'affichage">
        <button data-style="terminal" aria-pressed="${style === "terminal"}">Ordinateur</button>
        <button data-style="classic" aria-pressed="${style === "classic"}">Classique</button>
      </div>
    </section>

    <p class="foot">${VERSION}</p>
  `;
  document.getElementById("login")?.addEventListener("click", login);
  document.getElementById("logout")?.addEventListener("click", () => signOut(auth));
  app.querySelectorAll<HTMLButtonElement>("[data-style]").forEach((b) =>
    b.addEventListener("click", () => { setStyle(b.dataset.style as Style); render(); })
  );
}

onAuthStateChanged(auth, (u) => {
  user = u; busy = false; sync = "idle"; render();
  if (u) pingSync(u);
});
window.addEventListener("online", () => { render(); if (user && sync !== "ok") pingSync(user); });
window.addEventListener("offline", render);

render();
startBackground(document.getElementById("bg") as HTMLCanvasElement);
