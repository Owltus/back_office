import { datesLues } from '#/lib/facturation/datesLues.ts'
import { issuerKey, normalize } from '#/lib/facturation/text.ts'

/*
 * Ce qui se lit sur une facture ou se juge d'un nom, hors imputation. L'ancien
 * moteur (règles + cosinus des nuages) vivait ici : retiré le 2026-12-13, plus rien
 * ne proposait d'après lui. Les imputations : `detectV2.ts`, seul moteur.
 */

export { normalize, issuerKey }

/** Longueur minimale de la CLÉ CANONIQUE d'un émetteur pour être exploité — en deçà,
 *  le matching par sous-chaîne (« sa », « or ») ferait des faux positifs. */
export const MIN_LEARN_LEN = 4

/** Vrai si l'émetteur peut être mémorisé et servir de filtre, jugé sur sa CLÉ CANONIQUE
 *  (`issuerKey`, identité unique). Avec un `siren` la clé est « siren:<9 chiffres> » (toujours
 *  assez longue) : un nom court comme EDF/RTE/SFR devient donc mémorisable dès qu'un SIREN est
 *  lu. Sans SIREN, repli INCHANGÉ sur la longueur du nom normalisé (suffixes juridiques retirés). */
export const canLearn = (supplier: string, siren?: string): boolean =>
  issuerKey(supplier, siren).length >= MIN_LEARN_LEN

/** Date d'émission lue sur la page (aaaa-mm-jj), tous formats, sinon null
 *  (`datesLues`). */
export function dateDeFacture(text: string): string | null {
  return datesLues(text).emission
}
