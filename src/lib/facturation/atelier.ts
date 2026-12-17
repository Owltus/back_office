/*
 * Atelier de tamponnage : règles PURES du flux en série (demande utilisateur du
 * 2026-12-07, « bonnes pratiques, bonne UX »).
 *
 * - Le tampon ne part jamais sans émetteur. Le journal le confirme (34 factures
 *   apprises sur 34 avec un émetteur), et c'est l'oubli de l'émetteur qui avait
 *   rangé des factures sous « OKKO » le même jour. Mieux vaut empêcher l'erreur
 *   que la corriger dans l'historique.
 * - Un nom inconnu est dit « nouveau » avant le tampon : une faute de frappe
 *   créerait sinon un second émetteur.
 * - Après un tampon, on passe à la facture suivante qui reste à tamponner.
 * - Chaque imputation porte son montant HT (plan
 *   `facturation-apprentissage-par-ligne-2026-12-09`, étape 3) : c'est lui qui
 *   relie les mots d'une ligne de la facture à son imputation.
 */

import { raisonEntete } from '#/lib/facturation/entete.ts'
import {
  budgetLabel,
  missingComptes,
} from '#/lib/facturation/budgetRegistry.ts'
import { codeDe, couplesEnDouble } from '#/lib/facturation/cles.ts'
import { canLearn } from '#/lib/facturation/detect.ts'
import {
  montantsEffectifs,
  sommesEnDouble,
} from '#/lib/facturation/imputations.ts'
import { formatMontant } from '#/lib/facturation/montant.ts'
import { cleEmetteur } from '#/lib/facturation/issuers.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

type Imputation = Pick<
  InvoiceRecord,
  'supplierName' | 'siren' | 'codes' | 'comptes' | 'montants'
> &
  Partial<
    Pick<
      InvoiceRecord,
      | 'previews'
      | 'choixMontants'
      | 'invoiceDate'
      | 'numeroFacture'
      | 'totalHt'
      | 'totalTtc'
    >
  >

/** Ce qui empêche le tampon, en une phrase ; `null` si tout est prêt. */
export function raisonBlocageTampon(
  r: Imputation,
  comptesFor?: (code: string) => string[],
): string | null {
  const nom = r.supplierName.trim()
  if (!nom) return "Indiquez l'émetteur de la facture."
  if (!canLearn(nom, r.siren)) return "Le nom de l'émetteur est trop court."
  if (r.codes.length === 0) return 'Choisissez au moins une imputation.'
  if (missingComptes(r.codes, r.comptes, comptesFor).length > 0)
    return 'Choisissez le compte de chaque imputation.'
  // Un même code sur deux lignes : chacune son compte (sinon c'est une seule
  // imputation, dont les montants s'additionnent).
  if (couplesEnDouble(r.codes, r.comptes).length > 0)
    return 'Deux imputations ont le même code et le même compte.'
  // Montant obligatoire (étape 3) : tapé, cliqué, ou pré-rempli (D2). 0 et
  // négatif (avoir) sont acceptés (D5).
  const saisies = montantsEffectifs({ ...r, previews: r.previews ?? [] })
  if (r.codes.some((c) => lireMontant(saisies[c]) === null))
    return 'Indiquez le montant de chaque imputation.'
  // Une somme, une imputation (`sommesEnDouble`).
  const double = sommesEnDouble({ ...r, previews: r.previews ?? [] })[0]
  if (double) {
    const ou = double.codes.map((c) => budgetLabel(codeDe(c))).join(' et ')
    return double.codes.length > 1
      ? `${formatMontant(double.valeur)} est compté deux fois (${ou}). Une somme ne va qu’à une imputation : retirez-la de l’une des deux.`
      : `${formatMontant(double.valeur)} est compté deux fois dans ${ou}. Retirez le montant en trop.`
  }
  // Numéro, date, total HT et total TTC (`entete.ts`).
  return raisonEntete({ ...r, invoiceDate: r.invoiceDate ?? '' })
}

/** Le nom saisi ne correspond à aucun émetteur connu : il en créera un. */
export function emetteurNouveau(
  r: Pick<InvoiceRecord, 'supplierName' | 'siren'>,
  issuers: Issuer[],
): boolean {
  const nom = r.supplierName.trim()
  if (!nom || !canLearn(nom, r.siren)) return false
  const cle = cleEmetteur(nom, r.siren, issuers)
  return !issuers.some((i) => i.name === cle)
}

/**
 * Geste du bouton principal (demande utilisateur du 2026-12-17) : une facture
 * tamponnée et apprise ne se retamponne pas, elle se TÉLÉCHARGE (le PDF déjà
 * produit). « Annuler l'apprentissage » la rend de nouveau à tamponner. Si
 * l'apprentissage a échoué, le tampon reste proposé (pour réessayer).
 */
export const geste = (
  r: Pick<InvoiceRecord, 'stamped' | 'learned' | 'pdfTamponne'>,
): 'tamponner' | 'telecharger' =>
  r.stamped && r.learned && r.pdfTamponne ? 'telecharger' : 'tamponner'

/** Une facture reste à tamponner : lue (ou en lecture), ni tamponnée, ni en erreur. */
export const resteATamponner = (r: InvoiceRecord): boolean =>
  !r.stamped && r.status !== 'error'

/** La facture suivante à tamponner après `id`, dans l'ordre de la file, en
 *  revenant au début ; `null` s'il n'en reste aucune autre. */
export function suivanteATamponner(
  records: InvoiceRecord[],
  id: string | null,
): string | null {
  const i = records.findIndex((r) => r.id === id)
  const n = records.length
  for (let k = 1; k <= n; k++) {
    const r = records[(i + k + n) % n]
    if (r.id !== id && resteATamponner(r)) return r.id
  }
  return null
}
