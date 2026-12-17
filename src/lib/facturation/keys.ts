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
  /** Mots courants et voix par fournisseur (`motsPertinents.ts`). À PART de
   *  `clouds()` : relu seul après chaque tampon, sans relire les savoirs. */
  savoirGlobal: () => ['facturation', 'savoirGlobal'] as const,
  issuers: () => ['facturation', 'issuers'] as const,
  issuerCodes: () => ['facturation', 'issuerCodes'] as const,
  issuerDenylist: () => ['facturation', 'issuerDenylist'] as const,
  /** Imputations fixées par fournisseur (« toujours cette imputation »). */
  reglesEmetteur: () => ['facturation', 'reglesEmetteur'] as const,
  /** Mots-clés écrits par imputation (pistes quand rien n'est proposé). */
  motsCles: () => ['facturation', 'motsCles'] as const,
  issuerMemory: () => ['facturation', 'issuerMemory'] as const,
  journal: () => ['facturation', 'journal'] as const,
  /** Versions d'UNE facture (chaque passage au tampon, `versions.ts`). */
  versions: (hash: string) => ['facturation', 'versions', hash] as const,
  /** Numéros des factures déjà tamponnées d'un fournisseur (`doublonNumero.ts`). */
  numeros: (issuer: string) => ['facturation', 'numeros', issuer] as const,
  /** En-tête de la dernière version de chaque facture (recherche de l'historique). */
  entetes: () => ['facturation', 'numeros', 'entetes'] as const,
  budgetLines: () => ['facturation', 'budgetLines'] as const,
  comptes: () => ['facturation', 'comptes'] as const,
  /** Emplacements du tampon : préfixe de toutes les lectures (patch après un
   *  tampon, `setQueriesData`). */
  emplacementsTous: () => ['facturation', 'tampon'] as const,
  /** Emplacements du tampon des SEULS fournisseurs donnés (triés, uniques). */
  emplacements: (emetteurs: readonly string[]) =>
    ['facturation', 'tampon', ...emetteurs] as const,
  /** SIREN vus chez au moins 3 fournisseurs (celui de l'hôtel). */
  sirensHotel: () => ['facturation', 'sirensHotel'] as const,
  /** Totaux HT par compte, code et fournisseur sur la période (null = sans borne). */
  /** Toutes les périodes de dépenses (invalidation après un tampon). */
  depensesToutes: () => ['facturation', 'depenses'] as const,
  depenses: (du: string | null, au: string | null) =>
    ['facturation', 'depenses', du, au] as const,
}
