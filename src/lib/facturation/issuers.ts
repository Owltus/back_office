import { IDENTITE_HOTEL } from '#/lib/facturation/constants.ts'
import { canLearn } from '#/lib/facturation/detect.ts'
import {
  issuerKey,
  normalize,
  normalizeIssuer,
} from '#/lib/facturation/text.ts'

/*
 * Reconnaissance d'un émetteur DÉJÀ vu — logique PURE (testable en Node). On tient
 * un dictionnaire des noms d'émetteurs saisis (normalisés) ; sur une nouvelle
 * facture, si le texte contient un émetteur connu, on le propose. Sans IA : simple
 * recherche de sous-chaîne. Un fournisseur au gabarit d'en-tête constant est ainsi
 * reconnu dès la 2e facture. Un émetteur inconnu n'est jamais deviné (renvoie null).
 */

export interface Issuer {
  name: string // clé canonique (issuerKey) : « siren:<9 chiffres> » ou nom normalisé
  display: string // nom lisible à afficher
  count: number // nombre de confirmations
  /** Aucun mot de ses factures n'est retenu (marque posée en base). */
  sans_mots?: boolean
}

/** Texte réduit à ses mots (minuscules, sans accent, ponctuation et retours à
 *  la ligne en espaces), bordé d'espaces : un nom se cherche en MOTS ENTIERS,
 *  pareil des deux côtés (« Martin & Fils », « MARTIN-FILS » et un nom coupé sur
 *  deux lignes donnent tous « martin fils »). */
export function motsDuTexte(rawText: string): string {
  // `normalize` efface tout caractère non ASCII : une espace insécable (courante en
  // PDF) y collait deux mots, et le nom n'était plus reconnu.
  return ` ${normalize(rawText.replace(/\s/g, ' '))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `
}

/** Nom cherchable d'un émetteur : sa clé quand c'est un nom, son nom affiché
 *  normalisé quand la clé est un SIREN (sinon un fournisseur appris par son
 *  SIREN n'était plus reconnu quand le numéro est mal lu). */
function nomCherche(it: Issuer): string {
  if (!it.name.startsWith('siren:')) return it.name
  const nom = normalizeIssuer(it.display)
  // Nom affiché trop générique pour reconnaître seul (« SARL », « Metro ») :
  // ce fournisseur ne se reconnaît que par son SIREN.
  return nom.includes(' ') || nom.length >= 6 ? nom : ''
}

/**
 * Émetteur connu reconnu sur la facture. Deux voies, par ordre de fiabilité :
 *  1. `siren` lu sur la facture (cf. siret.ts, `choisirSiren`) → l'émetteur dont la
 *     clé est `siren:<siren>` (identité forte, insensible à l'OCR du nom). Priorité.
 *  2. Repli : nom connu présent dans le texte en MOTS ENTIERS (au moins 4
 *     caractères), le plus confirmé d'abord (puis le nom le plus long). Un
 *     émetteur appris par son SIREN est cherché par son nom affiché.
 * null si aucun.
 */
export function matchIssuer(
  rawText: string,
  issuers: Issuer[],
  siren?: string,
): Issuer | null {
  if (siren) {
    // Clé SIREN (miroir de `issuerKey(_, siren)` dans text.ts) : match direct par identité.
    const key = `siren:${siren}`
    const bySiren = issuers.find((it) => it.name === key)
    if (bySiren) return bySiren
  }
  const text = motsDuTexte(rawText)
  let best: Issuer | null = null
  for (const it of issuers) {
    const nom = nomCherche(it)
    if (nom.length < 4 || !text.includes(` ${nom} `)) continue
    // Le nom de l'hôtel est sur toutes les factures : jamais une preuve d'émetteur.
    if (portIdentiteHotel(nom)) continue
    if (
      !best ||
      it.count > best.count ||
      (it.count === best.count && nomCherche(best).length < nom.length)
    )
      best = it
  }
  return best
}

/**
 * SIREN de l'ÉMETTEUR parmi ceux lus sur la facture (plan
 * `facturation-seance-tampon-2026-12-09`, étape 2). Une facture porte souvent
 * deux numéros : celui du fournisseur et celui de l'hôtel (bloc client). Ordre :
 *  1. jamais un SIREN de l'hôtel (`sirensHotel` : vus chez au moins 3
 *     fournisseurs différents, déduits par la base) ni celui d'un émetteur
 *     appris dont le nom porte l'identité de l'hôtel ;
 *  2. un SIREN déjà connu comme émetteur, si son nom est dans le texte (sinon
 *     il est écarté) ;
 *  3. sinon le premier lu.
 */
export function choisirSiren(
  sirens: string[],
  issuers: Issuer[],
  texteBrut: string,
  sirensHotel: ReadonlySet<string> = new Set(),
): string | undefined {
  const hotel = (s: string) =>
    sirensHotel.has(s) ||
    issuers.some(
      (it) =>
        it.name === `siren:${s}` &&
        portIdentiteHotel(normalizeIssuer(it.display)),
    )
  // Un SIREN déjà connu dont le nom n'est pas dans le texte n'est pas celui de
  // ce fournisseur (c'est celui du client, appris par erreur avant que la base
  // ne le reconnaisse) : écarté, sinon il se figerait sur tous les fournisseurs.
  const texte = motsDuTexte(texteBrut)
  const connu = (s: string) => issuers.find((it) => it.name === `siren:${s}`)
  const candidats = sirens.filter((s) => {
    if (hotel(s)) return false
    const it = connu(s)
    if (!it) return true
    const nom = normalizeIssuer(it.display)
    return !nom || texte.includes(` ${nom} `)
  })
  return candidats.find((s) => connu(s)) ?? candidats[0]
}

/** Vrai si la clé d'émetteur contient un mot de l'identité de l'hôtel (`IDENTITE_HOTEL`). */
export function portIdentiteHotel(name: string): boolean {
  return name.split(/\s+/).some((mot) => IDENTITE_HOTEL.has(mot))
}

/**
 * Clé d'émetteur À APPRENDRE pour une facture (décision utilisateur du 2026-12-07 : « un
 * même nom, un même émetteur »). Avant, la clé était `siren:<n>` dès que le SIREN était
 * lu, sinon le nom normalisé : le même fournisseur se dédoublait selon que son SIREN avait
 * été lu ou non. Ordre :
 *  1. un émetteur connu par CE SIREN → sa clé ;
 *  2. un émetteur connu sous le MÊME NOM (normalisé) → sa clé (le plus confirmé s'ils sont
 *     plusieurs), qu'elle soit un SIREN ou un nom ;
 *  3. sinon la clé de toujours (`issuerKey` : SIREN s'il est lu, sinon le nom).
 */
export function cleEmetteur(
  nom: string,
  siren: string | undefined,
  issuers: Issuer[],
): string {
  if (siren) {
    const k = issuerKey('', siren)
    if (issuers.some((i) => i.name === k)) return k
  }
  const q = normalizeIssuer(nom)
  if (q) {
    const memeNom = issuers
      .filter((i) => normalizeIssuer(i.display) === q || i.name === q)
      .sort(
        (a, b) =>
          b.count - a.count ||
          Number(b.name.startsWith('siren:')) -
            Number(a.name.startsWith('siren:')),
      )
    if (memeNom[0]) return memeNom[0].name
  }
  return issuerKey(nom, siren)
}

/** Nom du fournisseur choisi à la main ; champ vidé = plus de choix. */
export const nomChoisi = (f: {
  supplierName?: string
  emetteurSaisi?: boolean
}): string | undefined =>
  (f.emetteurSaisi && f.supplierName?.trim()) || undefined

/**
 * Fournisseur CONNU d'une facture : celui choisi à la main s'il l'a été (même clé que
 * l'apprentissage, `cleEmetteur`), sinon celui reconnu dans le texte. Avant le
 * 2026-12-13, choisir le fournisseur ne changeait rien aux imputations proposées.
 */
export function emetteurDeFacture(
  f: {
    text: string
    siren?: string
    supplierName?: string
    emetteurSaisi?: boolean
    /** Fournisseur reconnu à son empreinte (`empreinte.ts`), faute de nom lu. */
    emetteurEmpreinte?: string
  },
  issuers: Issuer[],
): Issuer | null {
  const nom = nomChoisi(f)
  if (!nom)
    return (
      matchIssuer(f.text, issuers, f.siren) ??
      issuers.find((i) => i.name === f.emetteurEmpreinte) ??
      null
    )
  const cle = cleEmetteur(nom, f.siren, issuers)
  return issuers.find((i) => i.name === cle) ?? null
}

/**
 * Clé d'émetteur pour un nom choisi à la main (correction de l'historique) : comme
 * `cleEmetteur` sans SIREN ; un nom trop court pour être appris donne '' (sans émetteur).
 */
export function cleEmetteurChoisi(display: string, issuers: Issuer[]): string {
  const q = normalizeIssuer(display)
  if (!q) return ''
  const cle = cleEmetteur(display, undefined, issuers)
  if (issuers.some((i) => i.name === cle)) return cle
  return canLearn(display) ? cle : ''
}

/** Émetteurs en DOUBLE : même nom affiché (normalisé), clés différentes. Pour chaque
 *  groupe, la `cible` à garder (SIREN d'abord, puis le plus confirmé) et les `sources` à
 *  y regrouper. */
export interface DoublonEmetteur {
  display: string
  cible: Issuer
  sources: Issuer[]
}

export function doublonsEmetteurs(issuers: Issuer[]): DoublonEmetteur[] {
  const parNom = new Map<string, Issuer[]>()
  for (const i of issuers) {
    const q = normalizeIssuer(i.display)
    if (!q) continue
    parNom.set(q, [...(parNom.get(q) ?? []), i])
  }
  const out: DoublonEmetteur[] = []
  for (const groupe of parNom.values()) {
    if (groupe.length < 2) continue
    const [cible, ...sources] = [...groupe].sort(
      (a, b) =>
        Number(b.name.startsWith('siren:')) -
          Number(a.name.startsWith('siren:')) ||
        b.count - a.count ||
        a.name.localeCompare(b.name),
    )
    out.push({ display: cible.display, cible, sources })
  }
  return out.sort((a, b) => a.display.localeCompare(b.display, 'fr'))
}

/**
 * Émetteurs connus dont le NOM figure dans les mots d'une facture apprise (ses deltas
 * figés au tampon) : aide à reconnaître une facture rangée sous le mauvais émetteur.
 * Tous les mots du nom doivent y être. Ni clé SIREN (pas de nom), ni identité de
 * l'hôtel. Les plus confirmés d'abord.
 */
export function emetteursDansMots(
  mots: Record<string, number>,
  issuers: Issuer[],
): Issuer[] {
  return issuers
    .filter((i) => !i.name.startsWith('siren:') && !portIdentiteHotel(i.name))
    .filter((i) => {
      const parts = i.name.split(/\s+/).filter(Boolean)
      return parts.length > 0 && parts.every((m) => (mots[m] ?? 0) > 0)
    })
    .sort((a, b) => b.count - a.count || a.display.localeCompare(b.display))
}
