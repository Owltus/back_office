/**
 * Suppression des deux sources d'UN jour PDJ (In-House puis Addon Production),
 * en séquence et non en parallèle.
 *
 * Si la première étape échoue, la seconde n'est PAS lancée : rien n'a été
 * supprimé. Si la seconde échoue, la première a déjà effacé ses lignes : c'est
 * une suppression partielle, que l'appelant doit signaler. Une même suppression
 * ne peut donc pas laisser une moitié du jour effacée sans le dire.
 */
export type EtatSuppressionJour = 'supprime' | 'aucune' | 'partielle'

export interface ResultatSuppressionJour {
  etat: EtatSuppressionJour
  erreur?: unknown
}

export async function supprimerJourEnSequence(
  premiere: () => Promise<void>,
  seconde: () => Promise<void>,
): Promise<ResultatSuppressionJour> {
  try {
    await premiere()
  } catch (erreur) {
    return { etat: 'aucune', erreur }
  }
  try {
    await seconde()
  } catch (erreur) {
    return { etat: 'partielle', erreur }
  }
  return { etat: 'supprime' }
}
