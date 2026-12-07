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
 * Clé d'émetteur pour un nom choisi à la main (correction de l'historique). Un émetteur
 * DÉJÀ connu sous ce nom garde SA clé (peut-être « siren:… ») ; sinon la clé du nom,
 * si elle est mémorisable ; sinon chaîne vide = sans émetteur.
 */
export function cleEmetteurChoisi(display: string, issuers: Issuer[]): string {
  const q = normalizeIssuer(display)
  if (!q) return ''
  const connu = issuers.find((i) => normalizeIssuer(i.display) === q)
  if (connu) return connu.name
  return canLearn(display) ? issuerKey(display) : ''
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
