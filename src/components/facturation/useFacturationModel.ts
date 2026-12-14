import { useCallback } from 'react'
import { queryOptions, useQueries, useQuery } from '@tanstack/react-query'

import {
  fetchBudgetLines,
  fetchClouds,
  fetchComptes,
  fetchIssuerCodes,
  fetchIssuerDenylist,
  fetchIssuerMemory,
  fetchIssuers,
  fetchJournal,
  fetchMotsCles,
  fetchReglesEmetteur,
  fetchSavoirEmetteur,
  fetchSirensHotel,
  fetchSavoirGlobal,
} from '#/lib/facturation/cloudService.ts'
import type { SavoirGlobal } from '#/lib/facturation/motsPertinents.ts'
import type { MotsCles } from '#/lib/facturation/motsCles.ts'
import type { SavoirEmetteur } from '#/lib/facturation/connaissance.ts'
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
  | 'reglesEmetteur'
  | 'motsCles'
  | 'issuerMemory'
  | 'journal'
  | 'budgetLines'
  | 'comptes'
  | 'sirensHotel'
  | 'savoirGlobal'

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
  'reglesEmetteur',
  'motsCles',
  'issuerMemory',
  'budgetLines',
  'comptes',
  'sirensHotel',
  'savoirGlobal',
]

/**
 * Lecture du savoir d'UN émetteur (apprentissage à la ligne : nuages, refus,
 * montants), bornée à cet émetteur. Une clé par émetteur : une facture d'un
 * nouvel émetteur ne relit pas les autres, et la lecture d'un dépôt
 * (`ensureQueryData`, avant la détection) est celle que l'écran garde.
 */
export const optionsSavoirEmetteur = (emetteur: string) =>
  queryOptions({
    queryKey: facturationKeys.savoirEmetteur(emetteur),
    queryFn: () => fetchSavoirEmetteur(emetteur),
    retry: false,
  })

/** Mots courants et voix : même lecture pour l'écran et pour un dépôt. */
export const optionsSavoirGlobal = () =>
  queryOptions({
    queryKey: facturationKeys.savoirGlobal(),
    queryFn: fetchSavoirGlobal,
    retry: false,
  })

/** Résultats des lectures de savoir, rassemblés (identité stable par TanStack). */
function rassembler(
  resultats: { data?: SavoirEmetteur; isPending: boolean }[],
  emetteurs: readonly string[],
): { savoirs: Record<string, SavoirEmetteur>; enAttente: boolean } {
  const savoirs: Record<string, SavoirEmetteur> = {}
  resultats.forEach((r, i) => {
    if (r.data) savoirs[emetteurs[i]] = r.data
  })
  return { savoirs, enAttente: resultats.some((r) => r.isPending) }
}

/** Liste vide stable (identité gardée d'un rendu à l'autre). */
const SANS_SIREN: string[] = []
const SANS_REGLE: IssuerDenylist = { perIssuer: {} }
const SANS_MOT_CLE: MotsCles = {}

/** Émetteurs uniques, triés (clé stable d'un rendu à l'autre). */
export const emetteursTries = (emetteurs: readonly string[]): string[] =>
  [...new Set(emetteurs.filter((e) => e !== ''))].sort()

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
  /** Émetteurs dont lire le savoir (apprentissage à la ligne) ; aucun par défaut. */
  emetteurs?: readonly string[]
}): {
  serverPool: WordPool
  issuers: Issuer[]
  issuerCodes: IssuerCodes
  issuerDenylist: IssuerDenylist
  /** Imputations fixées par fournisseur (« toujours cette imputation »). */
  reglesEmetteur: IssuerDenylist
  /** Mots-clés écrits par imputation. */
  motsCles: MotsCles
  issuerMemory: IssuerMemory
  journal: { entries: JournalEntry[] }
  /** Référentiel des imputations (Supabase). Aussi injecté dans budgetRegistry pour les
   *  accès synchrones (budgetLabel/budgetHint). Vide tant que la query n'a pas résolu. */
  budgetLines: BudgetLine[]
  /** Dictionnaire des comptes (compte → nom humain). Aussi injecté dans budgetRegistry
   *  (compteLabel). Vide tant que la query n'a pas résolu. */
  comptes: CompteLine[]
  /** Savoir de chaque émetteur demandé et déjà lu (émetteur -> savoir). */
  savoirs: Record<string, SavoirEmetteur>
  /** SIREN vus chez au moins 3 fournisseurs différents : celui de l'hôtel
   *  (bloc client), jamais une clé d'émetteur. Vide tant que non lu ou en
   *  cas d'échec (rien n'est empêché). */
  sirensHotel: string[]
  /** Mots courants et voix par fournisseur ; `null` tant que non lu ou en échec
   *  (la détection se dit alors incomplète). */
  savoirGlobal: SavoirGlobal | null
  /** Fournisseurs, habitudes ou interdictions en ÉCHEC de lecture. */
  lecturesManquantes: boolean
  /** État de chargement PAR lecture — cf. le commentaire du `return`. */
  chargement: {
    pool: boolean
    issuers: boolean
    issuerCodes: boolean
    issuerDenylist: boolean
    reglesEmetteur: boolean
    motsCles: boolean
    issuerMemory: boolean
    journal: boolean
    budgetLines: boolean
    comptes: boolean
    sirensHotel: boolean
    savoirGlobal: boolean
    /** Au moins un savoir d'émetteur demandé n'est pas encore lu. */
    savoirs: boolean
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
  const reglesEmetteurQ = useQuery({
    queryKey: facturationKeys.reglesEmetteur(),
    queryFn: fetchReglesEmetteur,
    retry: false,
    enabled: lire('reglesEmetteur'),
  })
  const motsClesQ = useQuery({
    queryKey: facturationKeys.motsCles(),
    queryFn: fetchMotsCles,
    retry: false,
    enabled: lire('motsCles'),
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
  // Change rarement (il faut trois fournisseurs) : lu une fois par séance.
  const sirensHotelQ = useQuery({
    queryKey: facturationKeys.sirensHotel(),
    queryFn: fetchSirensHotel,
    retry: false,
    staleTime: 30 * 60_000,
    enabled: lire('sirensHotel'),
  })
  const savoirGlobalQ = useQuery({
    ...optionsSavoirGlobal(),
    enabled: lire('savoirGlobal'),
  })
  const emetteurs = emetteursTries(actif ? (options?.emetteurs ?? []) : [])
  const cleEmetteurs = emetteurs.join('\u0000')
  // `combine` STABLE tant que la liste ne change pas : TanStack garde alors le
  // même objet d'un rendu à l'autre (sinon la re-détection tournerait à chaque rendu).
  const combine = useCallback(
    (resultats: { data?: SavoirEmetteur; isPending: boolean }[]) =>
      rassembler(resultats, emetteurs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cleEmetteurs],
  )
  const savoirsQ = useQueries({
    queries: emetteurs.map((e) => optionsSavoirEmetteur(e)),
    combine,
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
    reglesEmetteur: reglesEmetteurQ.data ?? SANS_REGLE,
    motsCles: motsClesQ.data ?? SANS_MOT_CLE,
    issuerMemory: issuerMemoryQ.data ?? { perIssuer: {} },
    journal: journalQ.data ?? { entries: [] },
    budgetLines,
    comptes,
    savoirs: savoirsQ.savoirs,
    sirensHotel: sirensHotelQ.data ?? SANS_SIREN,
    savoirGlobal: savoirGlobalQ.data ?? null,
    lecturesManquantes: [
      issuersQ,
      issuerCodesQ,
      issuerDenylistQ,
      reglesEmetteurQ,
    ].some((q) => q.isError && q.data === undefined),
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
      reglesEmetteur: reglesEmetteurQ.isPending,
      motsCles: motsClesQ.isPending,
      issuerMemory: issuerMemoryQ.isPending,
      journal: journalQ.isPending,
      budgetLines: budgetLinesQ.isPending,
      comptes: comptesQ.isPending,
      sirensHotel: sirensHotelQ.isPending,
      savoirGlobal: savoirGlobalQ.isPending,
      savoirs: savoirsQ.enAttente,
    },
  }
}
