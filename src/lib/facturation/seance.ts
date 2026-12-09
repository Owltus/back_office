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
>

/** Ce qu'il faut patcher sur la facture, ou null si rien ne change (jamais de
 *  rendu en boucle). `comptesPour(nom, codes, garder)` complète les comptes
 *  avec le compte habituel du fournisseur ; quand le fournisseur change, les
 *  comptes déjà posés (ceux de l'ancien) ne sont pas gardés. */
export function miseAJourSeance(
  r: Ouverte,
  n: NouvelleDetection,
  comptesPour: (
    nom: string,
    codes: string[],
    garder: boolean,
  ) => Record<string, string>,
): Partial<InvoiceRecord> | null {
  const nom =
    !r.emetteurSaisi && n.nom && n.nom !== r.supplierName
      ? n.nom
      : r.supplierName
  const memesCodes =
    n.detection.codes.length === r.codes.length &&
    n.detection.codes.every((c, i) => c === r.codes[i])
  const memeDetection =
    JSON.stringify(n.detection) === JSON.stringify(r.detection)
  const memeEmetteur = n.emetteur === (r.emetteurDetecte ?? null)
  if (memeDetection && memeEmetteur && nom === r.supplierName && memesCodes)
    return null
  const patch: Partial<InvoiceRecord> = {
    detection: n.detection,
    emetteurDetecte: n.emetteur,
  }
  if (nom !== r.supplierName) patch.supplierName = nom
  if (!memesCodes || nom !== r.supplierName) {
    patch.codes = n.detection.codes
    patch.comptes = comptesPour(nom, n.detection.codes, nom === r.supplierName)
  }
  return patch
}
