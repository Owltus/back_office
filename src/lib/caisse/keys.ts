/*
 * Clés TanStack Query de la caisse — SOURCE UNIQUE. Toutes commencent par
 * 'caisse' : c'est ce préfixe qu'invalide `invaliderCaisse`, et les lectures de
 * cautions (noms de clients) ne sont jamais écrites sur disque (voir
 * `PREFIXES_SENSIBLES` de `lib/queryPersist.ts`). Valeurs figées par
 * `keys.test.ts` : ne pas les renommer sans changer aussi les invalidations.
 */
export const caisseKeys = {
  all: ['caisse'] as const,
  /** Feuilles clôturées d'une année (analytique, annuelle et mensuelle). Sans
   * argument : clé de la liste des années (jamais de feuilles). */
  analytics: (year?: number) =>
    year === undefined
      ? (['caisse', 'analytics'] as const)
      : (['caisse', 'analytics', year] as const),
  /** Feuilles clôturées d'UN mois (vue mensuelle). Sous le préfixe
   * `analytics(year)` : invalider l'année invalide aussi ses mois. */
  analyticsMonth: (year: number, month: number) =>
    ['caisse', 'analytics', year, 'mois', month] as const,
  /** Années ayant une feuille (une colonne, toutes les lignes). */
  analyticsYears: () => ['caisse', 'analytics-years'] as const,
  /** Cautions utiles à une période [from, to] (voir fetchCautionsPeriode). */
  cautions: (from?: string, to?: string) =>
    from === undefined || to === undefined
      ? (['caisse', 'cautions'] as const)
      : (['caisse', 'cautions', from, to] as const),
  oldest: () => ['caisse', 'oldest'] as const,
  validatedRecent: () => ['caisse', 'validated-recent'] as const,
  /** Feuille d'un jour et d'un shift. */
  sheet: (date: string, shift: string) =>
    ['caisse', 'sheet', date, shift] as const,
  /** Feuille précédente (report de fond de caisse). */
  prev: (date: string, shift: string) =>
    ['caisse', 'prev', date, shift] as const,
}

/**
 * Clés à invalider après une validation ou une réouverture réussie. La ligne
 * renvoyée par l'écriture est déjà posée dans le cache (`setQueryData`) : seules
 * les lectures qui dépendent du STATUT restent à périmer. Les bornes (`oldest`)
 * et le report de fond (`prev`) n'en dépendent pas : une validation ne crée ni ne
 * supprime de feuille. L'analytique n'est périmée que pour l'ANNÉE de la feuille
 * (son mois y est inclus par préfixe), pas pour toutes les années.
 */
export function clesApresDecision(reportDate: string) {
  const year = Number(reportDate.slice(0, 4))
  return [caisseKeys.validatedRecent(), caisseKeys.analytics(year)] as const
}
