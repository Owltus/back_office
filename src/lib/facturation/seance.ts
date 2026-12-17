import type { Rangement } from '#/lib/facturation/rangement.ts'
import type { Detection, InvoiceRecord } from '#/lib/facturation/types.ts'

/*
 * Mise à jour d'une facture ouverte quand le savoir change en séance (plan
 * `facturation-seance-tampon-2026-12-09`, étape 1). Après un tampon, les autres
 * factures non touchées reçoivent ce qui vient d'être appris SANS rechargement :
 * imputations, pourcentages, émetteur reconnu ET le nom du fournisseur affiché
 * (avant, `supplierName` n'était posé qu'une fois, au dépôt). Un nom saisi à la
 * main (`emetteurSaisi`) n'est jamais remplacé (D6).
 */

export interface NouvelleDetection {
  detection: Detection
  /** Lignes rangées d'après la mémoire du fournisseur, ou null. */
  rangement?: Rangement | null
  /** Clé de l'émetteur reconnu, ou null. */
  emetteur: string | null
  /** Nom lisible de l'émetteur reconnu, ou null. */
  nom: string | null
}

type Ouverte = Pick<
  InvoiceRecord,
  | 'codes'
  | 'comptes'
  | 'detection'
  | 'emetteurDetecte'
  | 'supplierName'
  | 'emetteurSaisi'
  | 'montants'
  | 'choixMontants'
  | 'rangees'
  | 'aTrancher'
>

/** Ce qu'il faut patcher sur la facture, ou null si rien ne change (jamais de
 *  rendu en boucle). `comptesPour(nom, codes)` donne les comptes habituels du
 *  fournisseur : un compte choisi à la main fige la facture (`userEdited`), elle ne
 *  passe alors jamais ici. */
export function miseAJourSeance(
  r: Ouverte,
  n: NouvelleDetection,
  comptesPour: (nom: string, codes: string[]) => Record<string, string>,
): Partial<InvoiceRecord> | null {
  const nom = (!r.emetteurSaisi && n.nom) || r.supplierName
  const codes = n.rangement?.codes ?? n.detection.codes
  const patch: Partial<InvoiceRecord> = {
    supplierName: nom,
    codes,
    comptes: comptesPour(nom, codes),
    detection: n.detection,
    emetteurDetecte: n.emetteur,
  }
  // Rangement d'office : posé, mis à jour, ou retiré s'il n'a plus lieu (la
  // personne n'a rien touché, sinon la facture ne passe plus ici).
  if (n.rangement) {
    patch.montants = n.rangement.montants
    patch.choixMontants = n.rangement.choixMontants
    patch.rangees = n.rangement.rangees
    patch.aTrancher = n.rangement.aTrancher
  } else if (
    Object.keys(r.rangees ?? {}).length ||
    Object.keys(r.aTrancher ?? {}).length
  ) {
    patch.montants = {}
    patch.choixMontants = {}
    patch.rangees = {}
    patch.aTrancher = {}
  }
  // Ne garder que ce qui change.
  for (const cle of Object.keys(patch) as (keyof typeof patch &
    keyof Ouverte)[])
    if (JSON.stringify(patch[cle] ?? null) === JSON.stringify(r[cle] ?? null))
      delete patch[cle]
  return Object.keys(patch).length ? patch : null
}
