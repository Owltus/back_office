/*
 * Message d'information sur l'état d'une facture — logique PURE (aucun React/DOM). Alimente la
 * zone affichée au CENTRE, sous l'aperçu du PDF. On ne renvoie QUE l'information qui a du sens
 * pour l'utilisateur : ce qui se passe, ce qu'il doit faire, ou ce que le tampon va retenir.
 * Un seul message à la fois, court et sans jargon (une facture prête à plusieurs
 * imputations ajoute ce qui a été rangé d'office et ce qui reste à ranger).
 *
 * `tone` porte le code couleur de la zone : ok (vert), info (neutre), warn (ambre), error (rouge).
 * Les erreurs d'ACTION transitoires (échec du tampon ou de la mémorisation) restent dans le
 * panneau de droite, près du bouton qui les déclenche.
 */

import { budgetLabel } from '#/lib/facturation/budgetRegistry.ts'
import { codeDe } from '#/lib/facturation/cles.ts'
import { sommesEnDouble } from '#/lib/facturation/imputations.ts'
import { ecartAuTotalHt, raisonEntete } from '#/lib/facturation/entete.ts'
import { lireMontant } from '#/lib/facturation/montant.ts'
import { montantsEffectifs } from '#/lib/facturation/imputations.ts'
import { phraseVersions } from '#/lib/facturation/versions.ts'
import { rangeesEnPlace, resteARanger } from '#/lib/facturation/rangement.ts'
import { canLearn } from '#/lib/facturation/detect.ts'
import {
  budgetCategory,
  missingComptes,
} from '#/lib/facturation/budgetRegistry.ts'
import { familyTier } from '#/lib/facturation/issuerFamilies.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

const euros = (n: number) =>
  n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })

export type NoticeTone = 'ok' | 'info' | 'warn' | 'error'

export interface Notice {
  id: string
  tone: NoticeTone
  text: string
}

/** Messages à afficher pour une facture, le plus important d'abord. En pratique un seul. */
export function invoiceNotices(
  record: InvoiceRecord,
  /** Même fournisseur et même numéro qu'une autre facture (`doublonNumero.ts`). */
  doublonNumero: string | null = null,
): Notice[] {
  const base = noticesDeLaFacture(record)
  // Dit en tête tant que la facture est à traiter, sans rien masquer.
  const notices =
    doublonNumero && record.status === 'ready' && !record.learned
      ? [
          { id: 'doublon-numero', tone: 'warn' as const, text: doublonNumero },
          ...base,
        ]
      : base
  // PDF déposé déjà tamponné : dit en tête, tant que la facture est à traiter.
  return record.tamponRetire && record.status === 'ready' && !record.learned
    ? [
        {
          id: 'tampon-retire',
          tone: 'info',
          text: 'Ancien tampon et surlignages retirés : c’est la facture d’origine.',
        },
        ...notices,
      ]
    : notices
}

function noticesDeLaFacture(record: InvoiceRecord): Notice[] {
  if (record.status === 'processing')
    return [
      {
        id: 'processing',
        tone: 'info',
        text: 'Lecture de la facture en cours.',
      },
    ]

  if (record.status === 'error')
    return [
      {
        id: 'error',
        tone: 'error',
        text: record.error ?? 'La lecture de la facture a échoué.',
      },
    ]

  if (record.learned)
    return [
      { id: 'learned', tone: 'ok', text: 'Facture tamponnée et téléchargée.' },
    ]

  // L'émetteur d'abord : le tampon ne part pas sans lui (même ordre que
  // `raisonBlocageTampon`, lib/facturation/atelier.ts).
  if (!record.supplierName.trim())
    return [
      {
        id: 'no-issuer',
        tone: 'warn',
        text: "Indiquez l'émetteur de la facture pour pouvoir tamponner.",
      },
    ]
  if (!canLearn(record.supplierName, record.siren))
    return [
      {
        id: 'issuer-court',
        tone: 'warn',
        text: "Le nom de l'émetteur est trop court pour pouvoir tamponner.",
      },
    ]

  if (record.codes.length === 0)
    return [
      {
        id: 'no-code',
        tone: 'warn',
        text: 'Choisissez au moins une imputation pour pouvoir tamponner.',
      },
    ]

  // Compte à choisir : un code retenu a plusieurs comptes possibles mais aucun n'est fixé.
  // Bloquant pour le tamponnage (canStamp), au même titre qu'un code manquant.
  const sansCompte = missingComptes(record.codes, record.comptes)
  if (sansCompte.length > 0)
    return [
      {
        id: 'compte-manquant',
        tone: 'warn',
        text:
          sansCompte.length === 1
            ? `Choisissez le compte de ${sansCompte[0]} pour pouvoir tamponner.`
            : `Choisissez le compte de ${sansCompte.length} imputations pour pouvoir tamponner.`,
      },
    ]

  const passee = phraseVersions(record.versions ?? [], record.versionDeposee)
  if (record.duplicate && !record.correction)
    return [
      {
        id: 'duplicate',
        tone: 'warn',
        text: passee
          ? `${passee} Pour refaire ses imputations, choisissez « Corriger cette facture ».`
          : 'Cette facture a déjà été tamponnée. Pour refaire ses imputations, choisissez « Corriger cette facture ».',
      },
    ]
  // En-tête : numéro, date, total HT et total TTC, obligatoires (`entete.ts`).
  const entete = raisonEntete(record)
  if (entete)
    return [
      {
        id: 'entete-manquant',
        tone: 'warn',
        text: `${entete.slice(0, -1)} pour pouvoir tamponner.`,
      },
    ]
  // Déjà passée, mais son apprentissage a été annulé depuis.
  const annulee: Notice[] =
    passee && !record.duplicate && !record.correction
      ? [
          {
            id: 'apprentissage-annule',
            tone: 'info',
            text: `${passee} Son apprentissage a été annulé : le tampon la réapprendra.`,
          },
        ]
      : []

  // Guidage directionnel (« mauvaise direction ») : un code retenu appartient à une famille
  // improbable pour cet émetteur. Signal DOUX, NON bloquant (le tampon reste possible).
  const d = record.detection
  if (d?.familyReady && d.familyPrior) {
    const improbable = record.codes.some(
      (c) =>
        familyTier(d.familyPrior!, budgetCategory(c), true) === 'improbable',
    )
    if (improbable)
      return [
        {
          id: 'famille-improbable',
          tone: 'warn',
          text: 'Imputation inhabituelle pour cet émetteur. À vérifier.',
        },
      ]
  }

  // Plusieurs imputations : ce qui a été rangé d'office, ce qui reste à cliquer.
  const rangement: Notice[] = []
  const rangees = rangeesEnPlace(record)
  if (rangees)
    rangement.push({
      id: 'rangees',
      tone: 'info',
      text:
        rangees === 1
          ? `1 ligne rangée comme sur les factures précédentes de ${record.supplierName.trim()}. À vérifier.`
          : `${rangees} lignes rangées comme sur les factures précédentes de ${record.supplierName.trim()}. À vérifier.`,
    })
  // Une somme, une imputation : ce qui bloque le tampon, dit au centre.
  for (const d of sommesEnDouble(record))
    rangement.push({
      id: `en-double-${d.valeur}`,
      tone: 'error',
      text:
        d.codes.length > 1
          ? `${euros(d.valeur)} est compté deux fois (${d.codes.map((c) => budgetLabel(codeDe(c))).join(' et ')}). Une somme ne va qu’à une imputation : retirez-la de l’une des deux.`
          : `${euros(d.valeur)} est compté deux fois dans ${budgetLabel(codeDe(d.codes[0]))}. Retirez le montant en trop.`,
    })
  // Lignes que le fournisseur a rangées différemment selon les factures.
  const partagees = Object.entries(record.aTrancher ?? {}).filter(
    ([cle]) => record.choixMontants?.[cle] === undefined,
  )
  if (partagees.length) {
    const noms = [...new Set(partagees.flatMap(([, cs]) => cs))]
      .map((c) => budgetLabel(c))
      .join(' ou ')
    rangement.push({
      id: 'a-trancher',
      tone: 'warn',
      text:
        partagees.length === 1
          ? `1 ligne a été rangée tantôt en ${noms} sur les factures précédentes. Cliquez son montant pour choisir : votre choix comptera pour les prochaines.`
          : `${partagees.length} lignes ont été rangées tantôt en ${noms} sur les factures précédentes. Cliquez leurs montants pour choisir : votre choix comptera pour les prochaines.`,
    })
  }
  // Imputations face au total HT de l'en-tête : dit, jamais bloquant.
  const ecart = ecartAuTotalHt(record, montantsEffectifs(record))
  const totalConnu = lireMontant(record.totalHt ?? '') !== null
  if (ecart !== null)
    rangement.push({
      id: 'ecart-total-ht',
      tone: 'warn',
      text:
        ecart > 0
          ? `Les imputations font ${euros(lireMontant(record.totalHt)! - ecart)} pour un total HT de ${euros(lireMontant(record.totalHt)!)} : il manque ${euros(ecart)}.`
          : `Les imputations font ${euros(lireMontant(record.totalHt)! - ecart)} pour un total HT de ${euros(lireMontant(record.totalHt)!)} : ${euros(-ecart)} de trop.`,
    })
  const reste = resteARanger(record)
  if (reste?.lignes)
    rangement.push({
      id: 'reste-a-ranger',
      tone: 'info',
      text:
        reste.lignes === 1
          ? `1 ligne sans imputation (${euros(reste.montant)}). Cliquez son montant pour la ranger.`
          : `${reste.lignes} lignes sans imputation (${euros(reste.montant)}). Cliquez leurs montants pour les ranger.`,
    })
  else if (reste?.manque && !totalConnu)
    rangement.push({
      id: 'manque-au-total',
      tone: 'info',
      text: `Il manque ${euros(reste.manque)} pour atteindre le total HT. Cliquez ou tapez le montant qui manque.`,
    })

  // Facture prête : on dit ce que le tampon va retenir.
  return [
    ...annulee,
    ...rangement,
    record.correction
      ? {
          id: 'will-learn',
          tone: 'ok',
          text: 'Correction : au tampon, cette facture remplacera ce qu’elle avait appris.',
        }
      : {
          id: 'will-learn',
          tone: 'ok',
          text: `L'imputation sera mémorisée pour ${record.supplierName.trim()}.`,
        },
  ]
}
