/**
 * NeuroSpace — robot Google (Apps Script)
 *
 * Toutes les 10 minutes, si quelque chose a changé dans NeuroSpace :
 *   - réécrit « NeuroSpace - ma mémoire.txt » (la copie lisible que Claude consulte),
 *   - réécrit « NeuroSpace - sauvegarde.json » (la sauvegarde complète, pour restaurer),
 *   - copie les nouvelles images dans le dossier « NeuroSpace - images ».
 * Les infos cachées restent chiffrées partout : le robot ne peut pas les lire.
 *
 * Installation : voir LISEZMOI.md (coller ce fichier, puis lancer la fonction « installer » une fois).
 */

const PROJET = "neurospace-3b50e";
const BASE = "https://firestore.googleapis.com/v1/projects/" + PROJET + "/databases/(default)/documents";
const NOM_DOSSIER = "NeuroSpace - images";
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

// ---------- À lancer une fois ----------
function installer() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("synchroniser").timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger("synchroniserTout").timeBased().everyDays(1).atHour(4).create();
  synchroniserTout();
  Logger.log("Robot installé : copie toutes les 10 minutes, vérification complète chaque nuit vers 4 h.");
}
function desinstaller() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  Logger.log("Robot arrêté.");
}

// ---------- Déclencheurs ----------
function synchroniser() { faire(false); }    // toutes les 10 minutes, seulement si quelque chose a changé
function synchroniserTout() { faire(true); } // chaque nuit : relit tout, range le dossier d'images

function faire(complet) {
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(2000)) return;
  try {
    const p = PropertiesService.getScriptProperties();
    const uid = utilisateur();
    const etat = lireDoc("/users/" + uid + "/meta/etat") || {};
    const vu = Number(p.getProperty("modifVu") || 0);
    if (!complet && vu && Number(etat.modif || 0) === vu) return; // rien de neuf : 1 seule lecture

    const drive = lireDoc("/users/" + uid + "/meta/drive") || {};
    const fTexte = fichier(drive.fichierId), fJson = fichier(drive.sauvegardeId);
    if (!fTexte && !fJson) { Logger.log("Active d'abord la copie Google Drive dans l'appli (⚙ › Copie Google Drive)."); return; }

    // Mise à jour rapide : on repart de la dernière sauvegarde et on ne relit que les infos modifiées.
    let infos = null;
    if (!complet && vu && fJson) {
      try {
        const base = JSON.parse(fJson.getBlob().getDataAsString());
        if (base && base.format === "neurospace-sauvegarde") {
          const parId = {};
          base.infos.forEach(function (i) { parId[i.id] = i; });
          modifiees(uid, vu - 10 * 60 * 1000).forEach(function (i) { parId[i.id] = i; });
          (etat.purges || []).forEach(function (id) { delete parId[id]; });
          infos = Object.keys(parId).map(function (k) { return parId[k]; });
        }
      } catch (e) { infos = null; }
    }
    if (!infos) infos = lister(uid, "infos");
    infos.forEach(function (i) { delete i.miniature; });
    const sujets = lister(uid, "sujets");
    const coffre = lireDoc("/users/" + uid + "/meta/coffre");

    if (fTexte) fTexte.setContent(texteLisible(infos.filter(function (i) { return !i.supprimeLe; }), sujets));
    if (fJson) fJson.setContent(JSON.stringify({ format: "neurospace-sauvegarde", version: 1, date: Date.now(), par: "robot", infos: infos, sujets: sujets, coffre: coffre || null }));
    const fini = copierImages(uid, infos, complet);
    if (fini) p.setProperty("modifVu", String(etat.modif || Date.now()));
  } finally {
    verrou.releaseLock();
  }
}

// ---------- Firestore (API REST, avec ton compte Google) ----------
function api(chemin, options) {
  const r = UrlFetchApp.fetch(chemin.indexOf("http") === 0 ? chemin : BASE + chemin, Object.assign({
    muteHttpExceptions: true,
    contentType: "application/json",
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "x-goog-user-project": PROJET },
  }, options || {}));
  const code = r.getResponseCode();
  if (code === 404) return null;
  if (code >= 300) throw new Error("Firestore " + code + " : " + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText() || "{}");
}
function val(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(val);
  if ("mapValue" in v) return champs(v.mapValue.fields || {});
  return null;
}
function champs(f) { const o = {}; for (const k in f) o[k] = val(f[k]); return o; }
function idDe(nom) { return nom.split("/").pop(); }
function lireDoc(chemin) { const d = api(chemin); return d ? champs(d.fields || {}) : null; }
function lister(uid, collection) {
  const out = [];
  let jeton = "";
  do {
    const r = api("/users/" + uid + "/" + collection + "?pageSize=300" + (jeton ? "&pageToken=" + encodeURIComponent(jeton) : ""));
    ((r && r.documents) || []).forEach(function (d) { out.push(Object.assign({ id: idDe(d.name) }, champs(d.fields || {}))); });
    jeton = r && r.nextPageToken;
  } while (jeton);
  return out;
}
function modifiees(uid, depuis) {
  const r = api("/users/" + uid + ":runQuery", {
    method: "post",
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: "infos" }],
      where: { fieldFilter: { field: { fieldPath: "majLe" }, op: "GREATER_THAN", value: { integerValue: String(Math.max(0, Math.floor(depuis))) } } },
    } }),
  });
  return (r || []).filter(function (x) { return x.document; }).map(function (x) { return Object.assign({ id: idDe(x.document.name) }, champs(x.document.fields || {})); });
}
// Le seul compte NeuroSpace du projet (trouvé une fois, puis mémorisé).
function utilisateur() {
  const p = PropertiesService.getScriptProperties();
  let uid = p.getProperty("uid");
  if (uid) return uid;
  const r = api("/users?showMissing=true&pageSize=10&mask.fieldPaths=rien");
  const docs = (r && r.documents) || [];
  if (docs.length !== 1) throw new Error("Compte NeuroSpace introuvable (" + docs.length + " trouvé(s)). Ouvre l'appli une fois, puis relance.");
  uid = idDe(docs[0].name);
  p.setProperty("uid", uid);
  return uid;
}

// ---------- Drive ----------
function fichier(id) {
  if (!id) return null;
  try { const f = DriveApp.getFileById(id); return f.isTrashed() ? null : f; } catch (e) { return null; }
}
function dossierImages() {
  const p = PropertiesService.getScriptProperties();
  try { const d = DriveApp.getFolderById(p.getProperty("dossier")); if (!d.isTrashed()) return d; } catch (e) { /* à créer */ }
  const d = DriveApp.createFolder(NOM_DOSSIER);
  p.setProperty("dossier", d.getId());
  return d;
}
function filesDuDossier(dossier) {
  const presents = {}, it = dossier.getFiles();
  while (it.hasNext()) { const f = it.next(); presents[f.getName().split(".")[0]] = f; }
  return presents;
}
// Copie les images qui manquent (40 par passage au plus, pour rester sous les 6 minutes d'Apps Script).
function copierImages(uid, infos, complet) {
  const dossier = dossierImages(), presents = filesDuDossier(dossier), voulues = {};
  infos.forEach(function (i) { (i.images || []).forEach(function (id) { voulues[id] = true; }); });
  let n = 0, fini = true;
  for (const id in voulues) {
    if (presents[id]) continue;
    if (++n > 40) { fini = false; break; }
    const im = lireDoc("/users/" + uid + "/images/" + id);
    if (!im) continue;
    if (im.donnees) dossier.createFile(Utilities.newBlob(Utilities.base64Decode(im.donnees), im.type || "image/webp", id + ".webp"));
    else if (im.chiffre) dossier.createFile(id + ".chiffre", JSON.stringify({ type: im.type, largeur: im.largeur, hauteur: im.hauteur, infoId: im.infoId, chiffre: im.chiffre }), "application/json");
  }
  if (complet) for (const id in presents) if (!voulues[id]) presents[id].setTrashed(true); // images d'infos supprimées
  return fini;
}

// ---------- Copie lisible (même présentation que l'appli) ----------
function date(t) { const d = new Date(t); return d.getDate() + " " + MOIS[d.getMonth()] + " " + d.getFullYear(); }
function texteLisible(infos, sujets) {
  const parId = {};
  sujets.forEach(function (s) { parId[s.id] = s; });
  function chemin(id) {
    const noms = [];
    let s = id ? parId[id] : null;
    for (let n = 0; s && n < 8; n++) { noms.unshift(s.nom); s = s.parentId ? parId[s.parentId] : null; }
    return noms.join(" › ");
  }
  const titres = {};
  infos.forEach(function (i) { titres[i.id] = i.cachee ? "[info cachée]" : i.titre; });
  const groupes = {};
  infos.forEach(function (i) {
    const g = chemin(i.sujetId) || "À organiser (sans sujet)";
    (groupes[g] = groupes[g] || []).push(i);
  });
  const ordre = Object.keys(groupes).sort(function (a, b) {
    if (a.indexOf("À organiser") === 0) return 1;
    if (b.indexOf("À organiser") === 0) return -1;
    return a.localeCompare(b, "fr");
  });
  const lignes = [];
  ordre.forEach(function (g) {
    lignes.push("", "", "==================== " + g.toUpperCase() + " ====================");
    groupes[g].sort(function (a, b) { return String(a.titre).localeCompare(String(b.titre), "fr"); }).forEach(function (i) {
      lignes.push("");
      if (i.cachee) { lignes.push("### [Info cachée — contenu chiffré, lisible seulement dans l'appli]"); return; }
      lignes.push("### " + i.titre);
      lignes.push("Sujet : " + (chemin(i.sujetId) || "à organiser") + " · Importance " + (i.importance || 3) + "/5" + (i.favori ? " · Favori" : "") + " · Réf " + String(i.id).slice(0, 8) +
        " · Créée le " + date(i.creeLe) + " · Modifiée le " + date(i.modifieLe || i.creeLe));
      const liens = (i.liens || []).map(function (l) { return titres[l]; }).filter(Boolean);
      if (liens.length) lignes.push("Liée à : " + liens.join(" ; "));
      if (i.images && i.images.length) lignes.push("Images : " + i.images.length);
      if (i.texte) lignes.push(i.texte);
    });
  });
  const maintenant = Utilities.formatDate(new Date(), "Europe/Paris", "dd/MM/yyyy HH:mm:ss");
  return ["NEUROSPACE — MA MÉMOIRE",
    "Copie lisible de toutes mes connaissances, mise à jour automatiquement par l'appli NeuroSpace.",
    "Ne pas modifier ce fichier à la main : il est réécrit à chaque changement.",
    "Pour ajouter ou changer une info : document « NeuroSpace - à ajouter » (blocs ### AJOUT / ### MODIF, « Réf » = référence d'une info).",
    "Dernière mise à jour : " + maintenant + " · " + infos.length + " infos · " + sujets.length + " sujets",
  ].join("\n") + lignes.join("\n") + "\n";
}

// ---------- Secours : remettre dans NeuroSpace les images qui y manquent ----------
// À lancer à la main seulement en cas de pépin. N'écrase jamais une image existante.
function restaurerImages() {
  const uid = utilisateur(), dossier = dossierImages(), it = dossier.getFiles();
  let remises = 0, deja = 0;
  while (it.hasNext()) {
    const f = it.next(), nom = f.getName(), id = nom.split(".")[0];
    let champsDoc;
    if (/\.chiffre$/.test(nom)) {
      const o = JSON.parse(f.getBlob().getDataAsString());
      champsDoc = { infoId: { stringValue: o.infoId || "" }, type: { stringValue: o.type || "image/webp" }, chiffre: { stringValue: o.chiffre },
        largeur: { integerValue: String(o.largeur || 0) }, hauteur: { integerValue: String(o.hauteur || 0) }, creeLe: { integerValue: String(Date.now()) } };
    } else {
      champsDoc = { infoId: { stringValue: "" }, type: { stringValue: f.getMimeType() || "image/webp" }, donnees: { stringValue: Utilities.base64Encode(f.getBlob().getBytes()) },
        largeur: { integerValue: "0" }, hauteur: { integerValue: "0" }, creeLe: { integerValue: String(Date.now()) } };
    }
    const r = UrlFetchApp.fetch(BASE + "/users/" + uid + "/images/" + id + "?currentDocument.exists=false", {
      method: "patch", muteHttpExceptions: true, contentType: "application/json",
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "x-goog-user-project": PROJET },
      payload: JSON.stringify({ fields: champsDoc }),
    });
    if (r.getResponseCode() < 300) remises++; else deja++;
  }
  Logger.log(remises + " image(s) remise(s), " + deja + " déjà présente(s).");
}
