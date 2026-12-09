/*
 * Garde-fous d'affichage pendant le chargement des lectures facturation. Pur.
 *
 * Règle : un chargement n'affirme jamais un vide. Tant que la lecture n'est pas
 * terminée (`isPending`), on ne sait pas si la base est vide : on ne le dit pas.
 */

/** La prévisualisation graphique (galaxie des dépenses) n'est active qu'avec
 *  des dépenses lues : au moins une ligne (une facture tamponnée). */
export function galaxieDisponible(
  depenses: readonly unknown[] | undefined,
  depensesEnAttente: boolean,
): boolean {
  if (depensesEnAttente) return false
  return (depenses?.length ?? 0) > 0
}

/**
 * Le dépôt de factures est bloqué tant que le journal (hashes déjà connus) n'est
 * pas lu : sans lui, un doublon passerait pour une facture nouvelle.
 */
export function depotBloqueParJournal(journalEnAttente: boolean): boolean {
  return journalEnAttente
}
