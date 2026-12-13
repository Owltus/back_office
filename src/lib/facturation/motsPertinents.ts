import {
  apportsNuage,
  emetteurValide,
} from '#/lib/facturation/nuagesEmetteur.ts'
import type { DocumentAppris } from '#/lib/facturation/nuagesEmetteur.ts'

/*
 * Ne garder que les mots qui parlent vraiment (plan
 * `facturation-mots-pertinents-2026-12-13`). Logique PURE, miroir EXACT de la base
 * (`public.facturation_savoir_global`).
 *
 * 1. MOTS COURANTS : vus dans le TEXTE ENTIER (`deltas`) des factures d'au moins
 *    `COURANT_FOURNISSEURS` fournisseurs (et `COURANT_POURCENT` % d'entre eux) ET sous au moins `COURANT_IMPUTATIONS`
 *    imputations (« siret », « banque », « livraison »). Le moteur les ignore, des
 *    deux côtés : ni présents, ni absents. Compter dans les mots APPRIS ne marche
 *    pas : une mention légale n'y entre que par les rares factures sans ligne
 *    claire, donc chez un ou deux fournisseurs. Un mot vu chez trois fournisseurs
 *    d'UNE même imputation (« vis ») parle : il reste.
 * 2. UNE VOIX PAR FOURNISSEUR : pour juger un fournisseur inconnu, un mot vaut le
 *    nombre de fournisseurs chez qui il a été appris, pas le nombre de factures.
 *    Dix factures d'un même fournisseur sont un seul avis.
 * Un document sans émetteur valide ne compte ni pour l'un, ni pour l'autre.
 */

export const COURANT_FOURNISSEURS = 3
/** Et au moins ce pourcentage des fournisseurs : un seuil fixe finirait par écarter des
 *  produits quand la base grandit (220 sur 480 à 144 fournisseurs, en simulation). */
export const COURANT_POURCENT = 15
export const COURANT_IMPUTATIONS = 2

export interface SavoirGlobal {
  /** Mots courants (triés). */
  courants: string[]
  /** Imputation → mot → nombre de fournisseurs chez qui il y a été appris. */
  voix: Record<string, Record<string, number>>
  /** Mot → nombre de fournisseurs chez qui il a été appris, toutes imputations. */
  total: Record<string, number>
}

export const savoirGlobalVide = (): SavoirGlobal => ({
  courants: [],
  voix: {},
  total: {},
})

/** Table mot → ensemble de valeurs (sans collision avec `constructor`…). */
class Ensembles {
  readonly table = new Map<string, Set<string>>()
  ajouter(cle: string, valeur: string) {
    const s = this.table.get(cle)
    if (s) s.add(valeur)
    else this.table.set(cle, new Set([valeur]))
  }
}

export function savoirGlobal(
  docs: DocumentAppris[],
  seuils = {
    fournisseurs: COURANT_FOURNISSEURS,
    pourcent: COURANT_POURCENT,
    imputations: COURANT_IMPUTATIONS,
  },
): SavoirGlobal {
  const chez = new Ensembles()
  const sous = new Ensembles()
  const total = new Ensembles()
  const voix = new Map<string, Ensembles>()
  for (const d of docs) {
    if (!emetteurValide(d.emetteur)) continue
    const e = d.emetteur
    for (const [mot, n] of Object.entries(d.deltas)) {
      if (!(n > 0)) continue
      chez.ajouter(mot, e)
      // Une ligne claire dit à quelle imputation le mot appartient ; les autres
      // mots (mentions, en-tête) comptent pour toutes celles de la facture.
      const claires = (d.lignes ?? []).filter(
        (l) => l.claire && d.codes.includes(l.code) && (l.mots[mot] ?? 0) > 0,
      )
      for (const c of claires.length ? claires.map((l) => l.code) : d.codes)
        sous.ajouter(mot, c)
    }
    for (const [code, mots] of Object.entries(apportsNuage(d))) {
      const v = voix.get(code) ?? new Ensembles()
      voix.set(code, v)
      for (const mot of Object.keys(mots)) {
        v.ajouter(mot, e)
        total.ajouter(mot, e)
      }
    }
  }
  const fournisseurs = new Set(
    docs.map((d) => d.emetteur).filter(emetteurValide),
  ).size
  const tailles = (x: Ensembles) =>
    Object.fromEntries([...x.table].map(([mot, s]) => [mot, s.size]))
  return {
    courants: [...chez.table]
      .filter(
        ([mot, s]) =>
          s.size >= seuils.fournisseurs &&
          s.size * 100 >= fournisseurs * seuils.pourcent &&
          (sous.table.get(mot)?.size ?? 0) >= seuils.imputations,
      )
      .map(([mot]) => mot)
      .sort(),
    voix: Object.fromEntries([...voix].map(([c, v]) => [c, tailles(v)])),
    total: tailles(total),
  }
}
