/*
 * Refus d'imputation (étape 5 du plan `facturation-apprentissage-par-ligne-2026-12-09`,
 * décision D6). Logique PURE.
 *
 * Un refus, c'est une imputation PROPOSÉE par la détection (`detection.codes`)
 * puis retirée par un GESTE : la croix, la liste des imputations, l'interdiction.
 * - Une imputation ajoutée à la main puis retirée n'est jamais un refus.
 * - Remettre une imputation refusée efface le refus.
 * - Une proposition qui disparaît par une nouvelle détection, sans geste, n'est
 *   pas un refus (ces fonctions ne sont appelées que sur un geste).
 * Tous les chemins de retrait passent par ici : `refuses` ne contient jamais un
 * code encore retenu.
 */

import { codeDe, codesPurs, nouvelleCle } from '#/lib/facturation/cles.ts'
import type { InvoiceRecord } from '#/lib/facturation/types.ts'

type EtatRefus = Pick<InvoiceRecord, 'codes' | 'detection' | 'refuses'>

export interface ApresGeste {
  codes: string[]
  refuses: string[]
}

const propose = (r: EtatRefus, code: string): boolean =>
  r.detection?.codes.includes(code) ?? false

/**
 * Passe des codes de `r` à `suivants` par un geste : chaque code retiré qui
 * était proposé devient un refus, chaque code ajouté n'est plus un refus.
 */
export function changerCodes(r: EtatRefus, suivants: string[]): ApresGeste {
  const codes = [...new Set(suivants)]
  // Un refus porte sur un CODE : retirer une imputation d'un code qui en garde
  // une autre (même code, autre compte) n'en est pas un.
  const garde = new Set(codesPurs(codes))
  const refuses = (r.refuses ?? []).filter((c) => !garde.has(c))
  for (const c of codesPurs(r.codes)) {
    if (!garde.has(c) && propose(r, c) && !refuses.includes(c)) refuses.push(c)
  }
  return { codes, refuses }
}

/** Retire l'imputation de clé `cle` (croix). */
export const retirerCode = (r: EtatRefus, cle: string): ApresGeste =>
  changerCodes(
    r,
    r.codes.filter((c) => c !== cle),
  )

/** Retire TOUTES les imputations d'un code (interdiction pour le fournisseur). */
export const retirerLeCode = (r: EtatRefus, code: string): ApresGeste =>
  changerCodes(
    r,
    r.codes.filter((c) => codeDe(c) !== codeDe(code)),
  )

/** Ajoute une imputation de plus pour `code` (même code, autre compte). */
export const ajouterImputation = (r: EtatRefus, code: string): ApresGeste =>
  changerCodes(r, [...r.codes, nouvelleCle(codeDe(code), r.codes)])

/** Ajoute `code` à la fin s'il n'y est pas. */
export const ajouterCode = (r: EtatRefus, code: string): ApresGeste =>
  changerCodes(
    r,
    r.codes.some((c) => codeDe(c) === code) ? r.codes : [...r.codes, code],
  )
