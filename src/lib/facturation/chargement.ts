import type { WordPool } from '#/lib/facturation/wordpool.ts'

/*
 * Garde-fous d'affichage pendant le chargement des lectures facturation. Pur.
 *
 * Règle : un chargement n'affirme jamais un vide. Tant que la lecture n'est pas
 * terminée (`isPending`), on ne sait pas si la base est vide : on ne le dit pas.
 */

/** Le bandeau « Base d'apprentissage vide » ne s'affiche qu'une fois le pool lu. */
export function afficherBaseVide(
  niveau: 'vide' | 'faible' | 'ok',
  poolEnAttente: boolean,
): boolean {
  return !poolEnAttente && niveau === 'vide'
}

/** La prévisualisation graphique n'est active qu'avec des données apprises lues. */
export function galaxieDisponible(
  pool: WordPool,
  poolEnAttente: boolean,
): boolean {
  if (poolEnAttente) return false
  return !Object.values(pool.perCode).every(
    (cell) => Object.keys(cell).length === 0,
  )
}

/**
 * Le dépôt de factures est bloqué tant que le journal (hashes déjà connus) n'est
 * pas lu : sans lui, un doublon passerait pour une facture nouvelle.
 */
export function depotBloqueParJournal(journalEnAttente: boolean): boolean {
  return journalEnAttente
}
