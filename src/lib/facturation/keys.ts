/*
 * Clés TanStack Query de la facturation — SOURCE UNIQUE. Toutes commencent par
 * 'facturation' (préfixe invalidé et écrit par `setQueryData` des curations).
 * Valeurs figées par `keys.test.ts` : ne pas les renommer sans changer aussi
 * les `setQueryData`, les invalidations et la liste blanche de persistance.
 */
export const facturationKeys = {
  all: ['facturation'] as const,
  clouds: () => ['facturation', 'clouds'] as const,
  /** Ce que l'apprentissage à la ligne sait d'UN émetteur (nuages, refus,
   *  montants). Rangé SOUS `clouds()` : une invalidation des nuages (oubli,
   *  correction, reconstruction) le relit aussi. */
  savoirEmetteur: (emetteur: string) =>
    ['facturation', 'clouds', 'emetteur', emetteur] as const,
  issuers: () => ['facturation', 'issuers'] as const,
  issuerCodes: () => ['facturation', 'issuerCodes'] as const,
  issuerDenylist: () => ['facturation', 'issuerDenylist'] as const,
  issuerMemory: () => ['facturation', 'issuerMemory'] as const,
  journal: () => ['facturation', 'journal'] as const,
  budgetLines: () => ['facturation', 'budgetLines'] as const,
  comptes: () => ['facturation', 'comptes'] as const,
}
