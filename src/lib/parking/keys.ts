/*
 * Clés TanStack Query du Parking — SOURCE UNIQUE. Toutes commencent par
 * 'parking' (préfixe persisté dans `lib/queryPersist.ts` pour les seules
 * réservations, voir PREFIXES_SENSIBLES). Valeurs figées par `keys.test.ts` :
 * ne pas les renommer sans changer aussi les invalidations et le cache.
 */
export const parkingKeys = {
  all: ['parking'] as const,
  /** Années ayant des arrivées (RPC `parking_annees_arrivees`). */
  years: () => ['parking', 'years'] as const,
  /** Arrivées d'une année civile (vue analytique annuelle). */
  arrivals: (year: number) => ['parking', 'arrivals', year] as const,
  /** Arrivées sur des bornes de date (vue analytique mensuelle). */
  arrivalsRange: (from: string, to: string) =>
    ['parking', 'arrivals', from, to] as const,
  /** Occupation jour par jour d'un mois (vue analytique mensuelle). */
  dailyOcc: (year: number, month: number) =>
    ['parking', 'daily-occ', year, month] as const,
  /** Réservations d'une fenêtre (planning). Bornes absentes = fenêtre non chargée. */
  reservations: (from?: string, to?: string) =>
    ['parking', 'reservations', from, to] as const,
}
