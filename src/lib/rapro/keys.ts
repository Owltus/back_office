/*
 * Clés TanStack Query du rapprochement (rapro) — SOURCE UNIQUE. Toutes
 * commencent par 'rapro'. Valeurs figées par `keys.test.ts` : ne pas les
 * renommer sans changer aussi les invalidations (l'invalidation compare
 * élément par élément : `dailyAggAll()` n'attrape pas `dailyAggRange`).
 */
export const raproKeys = {
  all: ['rapro'] as const,
  oldest: () => ['rapro', 'oldest'] as const,
  dailyAggAll: () => ['rapro', 'daily-agg'] as const,
  dailyAgg: (year: number) => ['rapro', 'daily-agg', year] as const,
  // Un mois : sous le préfixe `dailyAgg(year)`, donc invalidée avec son année.
  dailyAggMonth: (year: number, month: number) =>
    ['rapro', 'daily-agg', year, 'mois', month] as const,
  dailyAggRangeAll: () => ['rapro', 'daily-agg-range'] as const,
  dailyAggRange: (from: string, to: string) =>
    ['rapro', 'daily-agg-range', from, to] as const,
  day: (date: string) => ['rapro', 'day', date] as const,
  sheet: (date: string) => ['rapro', 'sheet', date] as const,
  occControl: (date: string) => ['rapro', 'occ-control', date] as const,
  occupancy: (date: string) => ['rapro', 'occupancy', date] as const,
  daysRange: (from: string, to: string) =>
    ['rapro', 'days-range', from, to] as const,
}
