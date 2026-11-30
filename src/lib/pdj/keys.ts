/*
 * Clés TanStack Query du PDJ — SOURCE UNIQUE. Toutes commencent par 'pdj'.
 * `day` et `externals` portent des noms de clients (purge RGPD) : elles ne sont
 * jamais écrites sur disque (`PREFIXES_SENSIBLES` de `lib/queryPersist.ts`).
 * Valeurs figées par `keys.test.ts` : ne pas les renommer sans changer aussi les
 * invalidations et la liste blanche de persistance.
 */
export const pdjKeys = {
  all: ['pdj'] as const,
  /** Dates de service : UNE clé pour le PDJ, l'analytique PDJ et le rapro. */
  dates: () => ['pdj', 'dates'] as const,
  dayAll: () => ['pdj', 'day'] as const,
  day: (date: string) => ['pdj', 'day', date] as const,
  /** Lignes du jour RÉDUITES à la bande RepJour (cf. fetchDaySynthese). Clé à part :
   *  ne jamais la partager avec `day`, qui porte les colonnes nominatives. */
  daySynthese: (date: string) => ['pdj', 'synthese-day', date] as const,
  externals: (cle: string | number) => ['pdj', 'externals', cle] as const,
  addonAll: () => ['pdj', 'addon-all'] as const,
  addonDay: (date: string) => ['pdj', 'addon-day', date] as const,
  analytics: (year: number) => ['pdj', 'analytics', year] as const,
  /** Repères du tableau de bord (fonction pdj_reperes) : un jour et le repli de tarifs. */
  reperes: (asOf: string, fallback: string) =>
    ['pdj', 'reperes', asOf, fallback] as const,
  /** Vue mensuelle : lignes du seul mois (`month` de 1 à 12). */
  analyticsMonth: (year: number, month: number) =>
    ['pdj', 'analytics', 'month', year, month] as const,
  /** Repères bornés à une période (fenêtre de la bande RepJour). */
  reperesWindow: (from: string, to: string, fallback: string) =>
    ['pdj', 'reperes-window', from, to, fallback] as const,
  /** Seuil de rupture (tout l'historique, une seule valeur). */
  rupture: () => ['pdj', 'rupture'] as const,
  /** Prix de la carte par jour, pour un mois et un repli donnés. */
  prixParJour: (ym: string, fallback: string) =>
    ['pdj', 'prix-par-jour', ym, fallback] as const,
  aggRange: (from: string, to: string) =>
    ['pdj', 'agg-range', from, to] as const,
  oldestServiceDate: () => ['pdj', 'oldest-service-date'] as const,
}
