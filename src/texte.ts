// Texte enrichi léger (proche du Markdown) : reste lisible tel quel dans la copie Drive.
//   **gras**  *italique*  `code`  # titre  - liste  1. liste  > citation
//   - [ ] case à cocher   [nom](https://…)   https://… (lien direct)   [[Titre d'une info]]  [[Titre|texte affiché]]
// Tout le texte est échappé avant d'être mis en forme : aucune balise venant du texte ne passe.

export type Cible = { id: string; titre: string } | null;
export type Resolveur = (titre: string) => Cible;

const esc = (s: string) => s.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]!));

const RE_INLINE = new RegExp(
  [
    "(`[^`\\n]+`)", // 1 code
    "(\\[\\[([^\\]\\n]+)\\]\\])", // 2-3 lien interne
    "(\\[([^\\]\\n]+)\\]\\(((?:https?:\\/\\/|mailto:|tel:)[^\\s)]+)\\))", // 4-6 lien nommé
    "(https?:\\/\\/[^\\s<>\"']*[^\\s<>\"'.,;:!?)\\]])", // 7 adresse seule
    "(\\*\\*([^*\\n]+)\\*\\*)", // 8-9 gras
    "(\\*([^*\\s][^*\\n]*)\\*)", // 10-11 italique
  ].join("|"),
  "g"
);

const lien = (url: string, texte: string) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${texte}</a>`;
const court = (url: string) => { try { const u = new URL(url); return (u.hostname.replace(/^www\./, "") + (u.pathname.length > 1 ? u.pathname : "")).slice(0, 48); } catch { return url.slice(0, 48); } };

export function interne(brut: string): { cible: string; affiche: string } {
  const [cible, affiche] = brut.split("|");
  return { cible: cible.trim(), affiche: (affiche ?? cible).trim() };
}

function inline(s: string, res: Resolveur): string {
  let out = "", dernier = 0;
  for (const m of s.matchAll(RE_INLINE)) {
    out += esc(s.slice(dernier, m.index));
    dernier = m.index! + m[0].length;
    if (m[1]) out += `<code>${esc(m[1].slice(1, -1))}</code>`;
    else if (m[2]) {
      const { cible, affiche } = interne(m[3]);
      const c = res(cible);
      out += c
        ? `<button class="interne" data-act="ouvrir-lien" data-id="${esc(c.id)}">${esc(affiche)}</button>`
        : `<button class="interne manquant" data-act="creer-lien" data-titre="${esc(cible)}" title="Créer cette info">${esc(affiche)}</button>`;
    } else if (m[4]) out += lien(m[6], inline(m[5], res));
    else if (m[7]) out += lien(m[7], esc(court(m[7])));
    else if (m[8]) out += `<strong>${inline(m[9], res)}</strong>`;
    else if (m[10]) out += `<em>${inline(m[11], res)}</em>`;
  }
  return out + esc(s.slice(dernier));
}

const RE_CASE = /^\s*(?:[-*]\s+)?\[( |x|X)\]\s+(.*)$/;

export function enHtml(texte: string, res: Resolveur): string {
  let out = "", liste: "cases" | "ul" | "ol" | null = null, para: string[] = [];
  const finPara = () => { if (para.length) { out += `<p>${para.join("<br>")}</p>`; para = []; } };
  const finListe = () => { if (liste) { out += liste === "ol" ? "</ol>" : "</ul>"; liste = null; } };
  const ouvrirListe = (l: "cases" | "ul" | "ol") => {
    finPara();
    if (liste === l) return;
    finListe(); liste = l;
    out += l === "ol" ? "<ol>" : `<ul${l === "cases" ? ' class="cases"' : ""}>`;
  };
  texte.split("\n").forEach((l, n) => {
    let m: RegExpMatchArray | null;
    if ((m = l.match(RE_CASE))) {
      ouvrirListe("cases");
      const fait = m[1] !== " ";
      out += `<li class="${fait ? "fait" : ""}"><button class="coche" data-act="cocher" data-ligne="${n}" aria-pressed="${fait}" aria-label="${fait ? "Décocher" : "Cocher"}">${fait ? "✓" : ""}</button><span>${inline(m[2], res)}</span></li>`;
    } else if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) { ouvrirListe("ul"); out += `<li>${inline(m[1], res)}</li>`; }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) { ouvrirListe("ol"); out += `<li>${inline(m[1], res)}</li>`; }
    else if ((m = l.match(/^(#{1,3})\s+(.*)$/))) { finPara(); finListe(); const h = m[1].length + 3; out += `<h${h}>${inline(m[2], res)}</h${h}>`; }
    else if ((m = l.match(/^>\s?(.*)$/))) { finPara(); finListe(); out += `<blockquote>${inline(m[1], res)}</blockquote>`; }
    else if (!l.trim()) { finPara(); finListe(); }
    else { finListe(); para.push(inline(l, res)); }
  });
  finPara(); finListe();
  return out;
}

// Coche ou décoche la case de la ligne n.
export function basculerCase(texte: string, n: number): string {
  const l = texte.split("\n");
  if (l[n] && RE_CASE.test(l[n])) l[n] = l[n].replace(/\[( |x|X)\]/, (_, c) => (c === " " ? "[x]" : "[ ]"));
  return l.join("\n");
}

// Version sans symboles, pour les extraits (listes, cartes du cerveau).
export function simplifier(t: string): string {
  return t
    .replace(/\[\[([^\]\n]+)\]\]/g, (_, x) => interne(x).affiche)
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:|tel:)[^\s)]+\)/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^\s*(?:[-*]\s+)?\[ \]\s+/gm, "☐ ")
    .replace(/^\s*(?:[-*]\s+)?\[[xX]\]\s+/gm, "☑ ")
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "• ")
    .replace(/^>\s?/gm, "");
}

// Titres cités en [[…]] dans un texte.
export const titresCites = (t: string) => [...t.matchAll(/\[\[([^\]\n]+)\]\]/g)].map((m) => interne(m[1]).cible).filter(Boolean);

// ---------- Aide à l'écriture (barre d'outils et listes qui continuent) ----------
export function formater(ta: HTMLTextAreaElement, quoi: string) {
  const { selectionStart: a, selectionEnd: b, value } = ta;
  const sel = value.slice(a, b);
  const poser = (txt: string, debut: number, fin = debut) => { ta.setRangeText(txt, a, b, "end"); ta.setSelectionRange(a + debut, a + fin); };
  if (quoi === "gras") { const t = sel || "texte"; poser(`**${t}**`, 2, 2 + t.length); }
  else if (quoi === "lien") {
    if (/^(https?:\/\/|mailto:|tel:)/.test(sel)) poser(`[nom](${sel})`, 1, 4);
    else { const t = sel || "nom"; poser(`[${t}](https://)`, t.length + 11); }
  }
  else if (quoi === "interne") poser(`[[${sel}]]`, 2 + sel.length);
  else {
    const pref = ({ liste: "- ", case: "- [ ] ", titre: "# " } as Record<string, string>)[quoi];
    if (!pref) return;
    const debut = value.lastIndexOf("\n", a - 1) + 1;
    let fin = value.indexOf("\n", b); if (fin < 0) fin = value.length;
    const lignes = value.slice(debut, fin).split("\n");
    const deja = lignes.every((l) => l.startsWith(pref));
    const nouveau = lignes.map((l) => (deja ? l.slice(pref.length) : pref + l.replace(/^(- \[[ xX]\] |- |# )/, ""))).join("\n");
    ta.setRangeText(nouveau, debut, fin, "end");
  }
  ta.focus();
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}

// Entrée au bout d'une ligne de liste : la liste continue ; sur une ligne de liste vide : elle s'arrête.
export function entreeListe(ta: HTMLTextAreaElement): boolean {
  const { selectionStart: a, selectionEnd: b, value } = ta;
  if (a !== b) return false;
  const debut = value.lastIndexOf("\n", a - 1) + 1;
  const ligne = value.slice(debut, a);
  const m = ligne.match(/^(\s*)(- \[[ xX]\] |[-*•] |(\d+)[.)] )/);
  if (!m) return false;
  if (ligne.trim() === m[2].trim()) { ta.setRangeText("", debut, a, "end"); return true; } // ligne vide : fin de liste
  const suite = m[3] ? `${Number(m[3]) + 1}. ` : m[2].startsWith("- [") ? "- [ ] " : m[2];
  ta.setRangeText("\n" + m[1] + suite, a, a, "end");
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
