/*
 * Clés TanStack Query du reporting journalier (repjour) — SOURCE UNIQUE.
 * Toutes commencent par 'repjour' : `invalidateQueries({ queryKey: repjourKeys.all })`
 * après un import couvre donc toutes les vues. Valeurs figées par `keys.test.ts`.
 */
export const repjourKeys = {
  all: ['repjour'] as const,
  dashboard: (date: string) => ['repjour', 'dashboard', date] as const,
  analytiqueAnnuelle: (year: number) =>
    ['repjour', 'analytique-annuelle', year] as const,
  yearAnalytics: () => ['repjour', 'year-analytics'] as const,
  analytiqueMensuelle: (year: number, month: number) =>
    ['repjour', 'analytique-mensuelle', year, month] as const,
}
