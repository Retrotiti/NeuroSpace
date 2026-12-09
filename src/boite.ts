// Boîte d'arrivée : un document Google « NeuroSpace - à ajouter » où Claude (ou Antoine) écrit
// des infos à ajouter. L'appli le lit, crée les infos, puis remet le document à zéro.
//
// Format d'un ajout (un bloc par info) :
//   ### AJOUT
//   Titre : Contrôle technique
//   Sujet : Voiture › Entretien        (facultatif ; « › », « > » ou « / » séparent les sous-sujets)
//   Importance : 4                     (facultatif, 1 à 5, 3 par défaut)
//   Favori : oui                       (facultatif)
//   Texte :
//   Le contrôle technique est le 12 mars 2027.
//   (autant de lignes que voulu)
//   ### FIN

export type Ajout = { cle: string; titre: string; sujet: string[]; importance: number; favori: boolean; texte: string };

const simple = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const DEBUT = /^\s*#{2,}\s*ajout\s*#*\s*$/i;
const FIN = /^\s*#{2,}\s*fin\s*#*\s*$/i;
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export const contientAjout = (texte: string) => texte.split(/\r?\n/).some((l) => DEBUT.test(l));

export function lireAjouts(texte: string): Ajout[] {
  const lignes = texte.replace(/^﻿/, "").replace(/ /g, " ").split(/\r?\n/);
  const ajouts: Ajout[] = [];
  let bloc: string[] | null = null;
  const fermer = () => { if (bloc) { const a = lireBloc(bloc); if (a) ajouts.push(a); } bloc = null; };
  for (const l of lignes) {
    if (DEBUT.test(l)) { fermer(); bloc = []; continue; }
    if (FIN.test(l)) { fermer(); continue; }
    if (bloc) bloc.push(l);
  }
  fermer(); // bloc sans « ### FIN » : on le prend quand même
  return ajouts;
}

function lireBloc(lignes: string[]): Ajout | null {
  let titre = "", sujet = "", importance = 3, favori = false;
  const texte: string[] = [];
  let dansTexte = false;
  for (const l of lignes) {
    if (dansTexte) { texte.push(l); continue; }
    const m = l.match(/^\s*([\p{L} ]{3,14}?)\s*:\s*(.*)$/u);
    const cle = m ? simple(m[1]) : "";
    if (cle === "titre") titre = m![2].trim();
    else if (cle === "sujet") sujet = m![2].trim();
    else if (cle === "importance") importance = Math.min(5, Math.max(1, parseInt(m![2], 10) || 3));
    else if (cle === "favori") favori = /^(oui|yes|vrai|1|x)/i.test(m![2].trim());
    else if (cle === "texte") { dansTexte = true; if (m![2].trim()) texte.push(m![2]); }
    else if (l.trim()) { dansTexte = true; texte.push(l); } // ligne libre : début du texte
  }
  const corps = texte.join("\n").replace(/^\s*\n|\s+$/g, "");
  if (!titre) titre = corps.split("\n")[0].slice(0, 80).trim();
  if (!titre) return null;
  const chemin = sujet.split(/\s*(?:›|>|\/)\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 6);
  return { cle: hash(simple(titre) + "|" + chemin.map(simple).join(">") + "|" + simple(corps)), titre, sujet: chemin, importance, favori, texte: corps };
}

// Contenu du document quand il est vide (les exemples sont écrits pour ne pas être pris comme des ajouts).
export const MODELE = [
  "NEUROSPACE — À AJOUTER",
  "",
  "Boîte d'arrivée : ce qui est écrit ici est rangé dans NeuroSpace à la prochaine ouverture de l'appli (avec la copie Drive active), puis ce document est remis à zéro.",
  "",
  "Pour chaque info, un bloc :",
  "  première ligne « ### AJOUT »",
  "  Titre : …",
  "  Sujet : … (facultatif ; sous-sujet avec « › », par exemple Voiture › Entretien ; créé s'il n'existe pas)",
  "  Importance : 1 à 5 (facultatif, 3 par défaut)",
  "  Favori : oui (facultatif)",
  "  Texte : puis le texte, sur autant de lignes que voulu",
  "  dernière ligne « ### FIN »",
  "",
  "---------- Écris les ajouts sous cette ligne ----------",
  "",
].join("\n");
