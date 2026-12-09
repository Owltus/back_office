/*
 * Formats courts de la galaxie des dépenses (libellés, infobulle). Pur.
 */

/** « 12 346 € » : montant arrondi à l'euro, pour un libellé posé sur la scène. */
export function montantCourt(n: number): string {
  const ent = Math.round(Math.abs(n)).toString()
  const groupes = ent.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${n < 0 ? '-' : ''}${groupes} €`
}

/** « 3 factures », « 1 facture ». */
export function nbFactures(n: number): string {
  return `${n} facture${n > 1 ? 's' : ''}`
}
