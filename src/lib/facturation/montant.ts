/*
 * Montants HT par imputation (demande utilisateur du 2026-12-07 : « pour chaque
 * imputation, une somme HT… plusieurs lignes sur une même imputation, pour bien
 * voir les sommes »). Logique PURE.
 *
 * La saisie est un texte libre : un montant (« 142,50 ») ou une addition de
 * lignes de la facture (« 120 + 45,50 + 7 »). On garde le texte tel quel dans la
 * facture et on calcule la somme à l'affichage et au tampon.
 */

/** Un terme : « 1 234,56 », « 1234.56 », « 1.234,56 », « 142 € ». */
function terme(brut: string): number | null {
  let s = brut.replace(/[\s\u00A0\u202F€]/g, '')
  if (!s) return null
  const neg = s.startsWith('-')
  if (neg) s = s.slice(1)
  if (!/^[\d.,]+$/.test(s)) return null
  const virgule = s.lastIndexOf(',')
  const point = s.lastIndexOf('.')
  if (virgule >= 0 && point >= 0) {
    // Les deux : le dernier est la décimale, l'autre sépare les milliers.
    const dec = virgule > point ? ',' : '.'
    const mil = dec === ',' ? '.' : ','
    s = s.split(mil).join('').replace(dec, '.')
  } else if (virgule >= 0) {
    if (s.indexOf(',') !== virgule) return null
    s = s.replace(',', '.')
  } else if (point >= 0 && s.indexOf('.') !== point) {
    // Plusieurs points : séparateurs de milliers (« 1.234.567 »).
    s = s.split('.').join('')
  }
  if (!/^\d*\.?\d*$/.test(s) || s === '.') return null
  const n = Number(s)
  return Number.isFinite(n) ? (neg ? -n : n) : null
}

/** Somme d'une saisie (un montant ou une addition) en euros, arrondie au
 *  centime ; `null` si la saisie est vide ou illisible. */
export function lireMontant(saisie: string | undefined): number | null {
  const s = (saisie ?? '').trim()
  if (!s) return null
  const termes = s.split('+')
  let total = 0
  for (const t of termes) {
    const n = terme(t)
    if (n === null) return null
    total += n
  }
  return Math.round(total * 100) / 100
}

/** La saisie additionne plusieurs lignes (« 120 + 45 »). */
export const estAddition = (saisie: string | undefined): boolean =>
  (saisie ?? '').split('+').filter((t) => t.trim()).length > 1

/** « 1 234,50 € », séparateur de milliers en espace insécable ordinaire
 *  (U+00A0) : la police du tampon PDF ne connaît pas l'espace fine. */
export function formatMontant(n: number): string {
  const [ent, dec] = Math.abs(n).toFixed(2).split('.')
  const groupes = ent.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')
  return `${n < 0 ? '-' : ''}${groupes},${dec}\u00A0€`
}

/** Montant lu pour chaque code retenu (codes sans montant lisible omis), et total. */
export function montantsDes(
  codes: string[],
  saisies: Record<string, string> | undefined,
): { parCode: Record<string, number>; total: number; nb: number } {
  const parCode: Record<string, number> = {}
  let total = 0
  for (const code of codes) {
    const n = lireMontant(saisies?.[code])
    if (n === null) continue
    parCode[code] = n
    total += n
  }
  return {
    parCode,
    total: Math.round(total * 100) / 100,
    nb: Object.keys(parCode).length,
  }
}
