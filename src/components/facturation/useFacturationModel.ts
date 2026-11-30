import { useQuery } from '@tanstack/react-query'

import {
  fetchBudgetLines,
  fetchClouds,
  fetchComptes,
  fetchIssuerCodes,
  fetchIssuerDenylist,
  fetchIssuerMemory,
  fetchIssuers,
  fetchJournal,
} from '#/lib/facturation/cloudService.ts'
import {
  setBudgetLines,
  setCompteLabels,
} from '#/lib/facturation/budgetRegistry.ts'
import type { WordPool } from '#/lib/facturation/wordpool.ts'
import type { IssuerCodes } from '#/lib/facturation/issuerCodes.ts'
import type { IssuerDenylist } from '#/lib/facturation/issuerDenylist.ts'
import type { IssuerMemory } from '#/lib/facturation/issuerMemory.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import type {
  BudgetLine,
  CompteLine,
  JournalEntry,
} from '#/lib/facturation/types.ts'
import { facturationKeys } from '#/lib/facturation/keys.ts'

/**
 * Lectures Supabase de la facturation, en cache (nuages de mots appris, dictionnaire
 * d'émetteurs, mémoire émetteur→compte, référentiel). Partagé par l'atelier et la page
 * galaxie. Dégradation gracieuse : `retry:false` et valeurs par défaut vides si la table
 * n'existe pas / réseau KO. La POLITIQUE d'usage reste à l'appelant (le board fusionne
 * avec la graine, la galaxie garde l'appris brut).
 */
/** Les lectures du modèle, nommées. */
export type LectureModele =
  | 'pool'
  | 'issuers'
  | 'issuerCodes'
  | 'issuerDenylist'
  | 'issuerMemory'
  | 'journal'
  | 'budgetLines'
  | 'comptes'

/**
 * Lectures de l'ÉCRAN PRINCIPAL (atelier) : tout, sauf le journal (le doublon
 * se vérifie fichier par fichier) et l'historique, qui n'est lu que par son
 * dialogue. Source unique pour le test de non-régression.
 */
export const LECTURES_ATELIER: readonly LectureModele[] = [
  'pool',
  'issuers',
  'issuerCodes',
  'issuerDenylist',
  'issuerMemory',
  'budgetLines',
  'comptes',
]

/**
 * `actif` : false = aucune lecture ne part (un dialogue fermé, qui monte
 * pourtant ce hook). `lire` : seules ces lectures partent ; absent = toutes.
 * Une lecture non demandée reste « en attente » (`chargement` vrai) tant
 * qu'elle n'a pas été lue : l'affichage n'en montre rien tant que le composant
 * ne la demande pas. Le registre synchrone (budgetRegistry) n'est réécrit
 * qu'avec des données lues : un consommateur qui ne demande pas une lecture
 * n'efface pas celle d'un autre.
 */
export function useFacturationModel(options?: {
  actif?: boolean
  lire?: readonly LectureModele[]
}): {
  serverPool: WordPool
  issuers: Issuer[]
  issuerCodes: IssuerCodes
  issuerDenylist: IssuerDenylist
  issuerMemory: IssuerMemory
  journal: { entries: JournalEntry[] }
  /** Référentiel des imputations (Supabase). Aussi injecté dans budgetRegistry pour les
   *  accès synchrones (budgetLabel/budgetHint). Vide tant que la query n'a pas résolu. */
  budgetLines: BudgetLine[]
  /** Dictionnaire des comptes (compte → nom humain). Aussi injecté dans budgetRegistry
   *  (compteLabel). Vide tant que la query n'a pas résolu. */
  comptes: CompteLine[]
  /** État de chargement PAR lecture — cf. le commentaire du `return`. */
  chargement: {
    pool: boolean
    issuers: boolean
    issuerCodes: boolean
    issuerDenylist: boolean
    issuerMemory: boolean
    journal: boolean
    budgetLines: boolean
    comptes: boolean
  }
} {
  const actif = options?.actif ?? true
  const lire = (nom: LectureModele) =>
    actif && (options?.lire === undefined || options.lire.includes(nom))
  const poolQ = useQuery({
    queryKey: facturationKeys.clouds(),
    queryFn: fetchClouds,
    retry: false,
    enabled: lire('pool'),
  })
  const issuersQ = useQuery({
    queryKey: facturationKeys.issuers(),
    queryFn: fetchIssuers,
    retry: false,
    enabled: lire('issuers'),
  })
  const issuerCodesQ = useQuery({
    queryKey: facturationKeys.issuerCodes(),
    queryFn: fetchIssuerCodes,
    retry: false,
    enabled: lire('issuerCodes'),
  })
  const issuerDenylistQ = useQuery({
    queryKey: facturationKeys.issuerDenylist(),
    queryFn: fetchIssuerDenylist,
    retry: false,
    enabled: lire('issuerDenylist'),
  })
  const issuerMemoryQ = useQuery({
    queryKey: facturationKeys.issuerMemory(),
    queryFn: fetchIssuerMemory,
    retry: false,
    enabled: lire('issuerMemory'),
  })
  const journalQ = useQuery({
    queryKey: facturationKeys.journal(),
    queryFn: fetchJournal,
    retry: false,
    enabled: lire('journal'),
  })
  const budgetLinesQ = useQuery({
    queryKey: facturationKeys.budgetLines(),
    queryFn: fetchBudgetLines,
    retry: false,
    enabled: lire('budgetLines'),
  })
  const comptesQ = useQuery({
    queryKey: facturationKeys.comptes(),
    queryFn: fetchComptes,
    retry: false,
    enabled: lire('comptes'),
  })
  // Peuple le registre synchrone (budgetLabel/budgetHint/budgetTag/compteLabel) AU RENDU —
  // avant les useMemo enfants (buildGalaxy…) → aucune course. Idempotent. Seulement avec
  // des données lues : un consommateur qui ne demande pas une lecture ne vide pas le registre.
  const budgetLines = budgetLinesQ.data ?? []
  const comptes = comptesQ.data ?? []
  if (budgetLinesQ.data) setBudgetLines(budgetLinesQ.data)
  if (comptesQ.data) setCompteLabels(comptesQ.data)
  return {
    serverPool: poolQ.data ?? { perCode: {} },
    issuers: issuersQ.data ?? [],
    issuerCodes: issuerCodesQ.data ?? { perIssuer: {} },
    issuerDenylist: issuerDenylistQ.data ?? { perIssuer: {} },
    issuerMemory: issuerMemoryQ.data ?? { perIssuer: {} },
    journal: journalQ.data ?? { entries: [] },
    budgetLines,
    comptes,
    /*
     * ⚠ AJOUTÉ le 2026-09-24. Ce hook exposait HUIT lectures et AUCUN état de
     * chargement : chaque consommateur recevait un tableau vide sans pouvoir
     * distinguer « pas encore chargé » de « rien à afficher ». Toute la page
     * affirmait donc du FAUX pendant son chargement — « Aucune facture apprise
     * pour l'instant », « 0 émetteurs · 0 postes · 0 mots », « Aucun compte ne
     * correspond ». Ce n'est pas un saut de mise en page, c'est une affirmation
     * inexacte : l'utilisateur pouvait croire ses données perdues.
     *
     * Chaque drapeau est exposé séparément, car les consommateurs ne lisent pas
     * tous les mêmes tables : la galaxie n'attend pas le référentiel des
     * comptes, l'historique n'attend que le journal et les émetteurs.
     *
     * `isPending` et non `isFetching` : un rafraîchissement d'arrière-plan sur
     * des données déjà affichées ne doit RIEN masquer.
     */
    chargement: {
      pool: poolQ.isPending,
      issuers: issuersQ.isPending,
      issuerCodes: issuerCodesQ.isPending,
      issuerDenylist: issuerDenylistQ.isPending,
      issuerMemory: issuerMemoryQ.isPending,
      journal: journalQ.isPending,
      budgetLines: budgetLinesQ.isPending,
      comptes: comptesQ.isPending,
    },
  }
}
