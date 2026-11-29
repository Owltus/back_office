/*
 * Clés TanStack Query de la caisse — SOURCE UNIQUE. Toutes commencent par
 * 'caisse' : c'est ce préfixe qu'invalide `invaliderCaisse`, et les lectures de
 * cautions (noms de clients) ne sont jamais écrites sur disque (voir
 * `PREFIXES_SENSIBLES` de `lib/queryPersist.ts`). Valeurs figées par
 * `keys.test.ts` : ne pas les renommer sans changer aussi les invalidations.
 */
export const caisseKeys = {
  all: ['caisse'] as const,
  analytics: () => ['caisse', 'analytics'] as const,
  cautions: () => ['caisse', 'cautions'] as const,
  oldest: () => ['caisse', 'oldest'] as const,
  validatedRecent: () => ['caisse', 'validated-recent'] as const,
  /** Feuille d'un jour et d'un shift. */
  sheet: (date: string, shift: string) =>
    ['caisse', 'sheet', date, shift] as const,
  /** Feuille précédente (report de fond de caisse). */
  prev: (date: string, shift: string) =>
    ['caisse', 'prev', date, shift] as const,
}
