/*
 * Clés d'imputation (demande utilisateur du 2026-12-17 : « un même code
 * analytique peut être imputé plusieurs fois, sur des comptes comptables
 * différents »). Logique PURE.
 *
 * Une facture porte des IMPUTATIONS, chacune un couple code + compte avec son
 * montant. La première imputation d'un code a pour clé le code seul
 * (`FMELEC`) ; les suivantes du même code, `FMELEC#2`, `FMELEC#3`… Ainsi :
 * - tout ce qui va par imputation (compte, montant, montants cliqués, couleur,
 *   ligne du tampon) est rangé sous la CLÉ ;
 * - tout ce qui va par code (apprentissage, propositions, règles, interdictions,
 *   refus, libellé du référentiel) lit le CODE (`codeDe`).
 * Le journal en base garde dans `codes` les codes PURS (`codesPurs`) : les
 * fonctions d'apprentissage ne voient jamais une clé. Les imputations en plus
 * ne vivent que dans les clés de `comptes` et `montants` (`clesDuJournal`).
 * Une facture enregistrée avant ce jour n'a aucune clé `#` : rien ne change.
 */

export const SEPARATEUR_CLE = '#'

/** Code analytique d'une clé d'imputation (`FMELEC#2` → `FMELEC`). */
export const codeDe = (cle: string): string => {
  const i = cle.indexOf(SEPARATEUR_CLE)
  return i < 0 ? cle : cle.slice(0, i)
}

/** Rang d'une clé dans son code : 1 pour le code seul, n pour `code#n`. */
export function rangDe(cle: string): number {
  const i = cle.indexOf(SEPARATEUR_CLE)
  if (i < 0) return 1
  const n = Number(cle.slice(i + 1))
  return Number.isInteger(n) && n >= 2 ? n : 1
}

/** Vrai pour une imputation en plus d'un code (`code#n`). */
export const estCleEnPlus = (cle: string): boolean =>
  cle.includes(SEPARATEUR_CLE)

/** Codes distincts d'une liste de clés, dans l'ordre de première apparition. */
export const codesPurs = (cles: readonly string[]): string[] => [
  ...new Set(cles.map(codeDe)),
]

/** Clés d'un même code dans la liste (`FMELEC`, `FMELEC#2`…). */
export const clesDuCode = (cles: readonly string[], code: string): string[] =>
  cles.filter((c) => codeDe(c) === code)

/** Clé d'une imputation de plus pour `code` : le code seul s'il n'est pas
 *  encore là, sinon `code#n` au plus petit n libre (n ≥ 2). */
export function nouvelleCle(code: string, cles: readonly string[]): string {
  const pris = new Set(cles)
  if (!pris.has(code)) return code
  let n = 2
  while (pris.has(`${code}${SEPARATEUR_CLE}${n}`)) n++
  return `${code}${SEPARATEUR_CLE}${n}`
}

/** Une clé `code#n` dont le n est valide (n ≥ 2, entier). */
const CLE_EN_PLUS = /^(.+)#([2-9]|[1-9]\d+)$/

/**
 * Imputations d'une facture enregistrée : chaque code du journal, puis ses
 * imputations en plus trouvées dans les clés de `comptes` et `montants`
 * (rangées par n). Une clé `code#n` dont le code n'est pas au journal est
 * ignorée (rien d'orphelin).
 */
export function clesDuJournal(e: {
  codes: readonly string[]
  comptes?: Record<string, unknown> | null
  montants?: Record<string, unknown> | null
}): string[] {
  const enPlus = new Map<string, number[]>()
  for (const k of [
    ...Object.keys(e.comptes ?? {}),
    ...Object.keys(e.montants ?? {}),
  ]) {
    const m = CLE_EN_PLUS.exec(k)
    if (!m) continue
    const rangs = enPlus.get(m[1]) ?? []
    const n = Number(m[2])
    if (!rangs.includes(n)) rangs.push(n)
    enPlus.set(m[1], rangs)
  }
  const out: string[] = []
  for (const code of new Set(e.codes)) {
    out.push(code)
    for (const n of (enPlus.get(code) ?? []).sort((a, b) => a - b))
      out.push(`${code}${SEPARATEUR_CLE}${n}`)
  }
  return out
}

/** Clés de deux imputations d'un même code qui ont le même compte (un couple
 *  saisi deux fois). Vide si chaque couple est unique. */
export function couplesEnDouble(
  cles: readonly string[],
  comptes: Record<string, string>,
): string[] {
  const vus = new Set<string>()
  const doubles: string[] = []
  for (const c of cles) {
    const compte = (comptes[c] ?? '').trim()
    if (!compte) continue
    const couple = `${codeDe(c)}|${compte}`
    if (vus.has(couple)) doubles.push(c)
    else vus.add(couple)
  }
  return doubles
}
