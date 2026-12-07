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
}

/**
 * Émetteur connu reconnu sur la facture. Deux voies, par ordre de fiabilité :
 *  1. `siren` lu sur la facture (cf. siret.ts) → on retourne l'émetteur dont la clé est
 *     `siren:<siren>` (identité forte, insensible à l'OCR du nom). Priorité absolue.
 *  2. Repli (comportement historique INCHANGÉ) : nom connu présent dans le texte en
 *     sous-chaîne (clé ≥ 4 car.), le plus confirmé d'abord (puis le nom le plus long).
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
  const text = normalize(rawText)
  let best: Issuer | null = null
  for (const it of issuers) {
    if (it.name.length < 4 || !text.includes(it.name)) continue
    // Le nom de l'hôtel est sur toutes les factures : jamais une preuve d'émetteur.
    if (portIdentiteHotel(it.name)) continue
    if (
      !best ||
      it.count > best.count ||
      (it.count === best.count && it.name.length > best.name.length)
    )
      best = it
  }
  return best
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
