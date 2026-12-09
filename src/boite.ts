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

export type Ajout = {
  type: "ajout" | "modif";
  cle: string;
  ref: string; // modif : début de l'id (« Réf » dans la copie Drive) ou titre exact de l'info visée
  titre: string;
  sujet: string[] | null; // null : pas de changement
  importance: number | null;
  favori: boolean | null;
  texte: string | null; // ajout : texte ; modif : remplace tout le texte
  ajouter: string | null; // modif : ajouté à la fin du texte
  liens: string[]; // références (Réf ou titre) d'autres infos à relier
};

const simple = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const DEBUT = /^\s*#{2,}\s*(ajout|modif)\w*\s*#*\s*$/i;
const FIN = /^\s*#{2,}\s*fin\s*#*\s*$/i;
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export const contientAjout = (texte: string) => texte.split(/\r?\n/).some((l) => DEBUT.test(l));
export const chemin = (s: string) => s.split(/\s*(?:›|>|\/)\s*/).map((x) => x.trim()).filter(Boolean).slice(0, 6);

export function lireAjouts(texte: string): Ajout[] {
  const lignes = texte.replace(/^\uFEFF/, "").replace(/\u00a0/g, " ").split(/\r?\n/);
  const ajouts: Ajout[] = [];
  let bloc: string[] | null = null, type: Ajout["type"] = "ajout";
  const fermer = () => { if (bloc) { const a = lireBloc(type, bloc); if (a) ajouts.push(a); } bloc = null; };
  for (const l of lignes) {
    const d = l.match(DEBUT);
    if (d) { fermer(); bloc = []; type = simple(d[1]) === "modif" ? "modif" : "ajout"; continue; }
    if (FIN.test(l)) { fermer(); continue; }
    if (bloc) bloc.push(l);
  }
  fermer(); // bloc sans « ### FIN » : on le prend quand même
  return ajouts;
}

function lireBloc(type: Ajout["type"], lignes: string[]): Ajout | null {
  const a: Ajout = { type, cle: "", ref: "", titre: "", sujet: null, importance: null, favori: null, texte: null, ajouter: null, liens: [] };
  let cible: "texte" | "ajouter" | null = null;
  const corps: Record<"texte" | "ajouter", string[]> = { texte: [], ajouter: [] };
  for (const l of lignes) {
    if (cible) { corps[cible].push(l); continue; }
    const m = l.match(/^\s*([\p{L} ]{2,14}?)\s*:\s*(.*)$/u);
    const cle = m ? simple(m[1]) : "", v = m ? m[2].trim() : "";
    if (cle === "ref" || cle === "info") a.ref = v;
    else if (cle === "titre") a.titre = v;
    else if (cle === "sujet") a.sujet = chemin(v);
    else if (cle === "importance") a.importance = Math.min(5, Math.max(1, parseInt(v, 10) || 3));
    else if (cle === "favori") a.favori = /^(oui|yes|vrai|1|x)/i.test(v);
    else if (cle === "lien" || cle === "liens") a.liens.push(...v.split(/\s*;\s*/).filter(Boolean));
    else if (cle === "texte" || cle === "ajouter") { cible = cle; if (v) corps[cible].push(m![2]); }
    else if (l.trim() && type === "ajout") { cible = "texte"; corps.texte.push(l); } // ligne libre : début du texte
  }
  const net = (x: string[]) => x.join("\n").replace(/^\s*\n|\s+$/g, "");
  if (cible === "texte" || corps.texte.length) a.texte = net(corps.texte);
  if (corps.ajouter.length) a.ajouter = net(corps.ajouter);
  if (type === "ajout") {
    if (!a.titre) a.titre = (a.texte ?? "").split("\n")[0].slice(0, 80).trim();
    if (!a.titre) return null;
  } else if (!a.ref) return null;
  a.cle = hash(type + "|" + simple(lignes.join("\n")));
  return a;
}

// Contenu du document quand il est vide (les exemples sont écrits pour ne pas être pris comme des ajouts).
export const MODELE = [
  "NEUROSPACE — À AJOUTER",
  "",
  "Boîte d'arrivée : ce qui est écrit ici est rangé dans NeuroSpace à la prochaine ouverture de l'appli (avec la copie Drive active), puis ce document est remis à zéro.",
  "",
  "Pour chaque nouvelle info, un bloc :",
  "  première ligne « ### AJOUT »",
  "  Titre : …",
  "  Sujet : … (facultatif ; sous-sujet avec « › », par exemple Voiture › Entretien ; créé s'il n'existe pas)",
  "  Importance : 1 à 5 (facultatif, 3 par défaut)",
  "  Favori : oui (facultatif)",
  "  Texte : puis le texte, sur autant de lignes que voulu (toujours en dernier)",
  "  Lien : Réf ou titre d'une autre info (facultatif, plusieurs séparés par « ; »)",
  "  dernière ligne « ### FIN »",
  "",
  "Pour changer une info existante, un bloc qui commence par « ### MODIF » :",
  "  Réf : la référence de l'info (copie Drive) ou son titre exact",
  "  puis seulement ce qui change : Titre, Sujet, Importance, Favori, Lien,",
  "  Ajouter : texte mis à la suite, ou Texte : nouveau texte complet (toujours en dernier)",
  "  dernière ligne « ### FIN »",
  "Les infos cachées ne peuvent jamais être lues ni changées par ce document.",
  "",
  "---------- Écris les ajouts sous cette ligne ----------",
  "",
].join("\n");
