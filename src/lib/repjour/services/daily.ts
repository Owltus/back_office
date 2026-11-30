import { supabase } from '#/lib/supabase.ts'
import { TOTAL_ROOMS } from '#/lib/repjour/constants.ts'
import { assertWriteRole } from '#/lib/repjour/services/data.ts'
import type { UnifiedDayRow } from '#/lib/repjour/services/data.ts'
import type { DailyReport, MonthBudget } from '#/lib/repjour/types.ts'

/*
 * Services du rapport journalier (Supabase partagé) — lecture + écritures budget.
 *
 * Étapes 5 et 6 : les fonctions de lecture (select) — le dashboard (étape 5) et
 * l'analytique annuelle (étape 6 : fetchYearAnalytics / fetchYearBudget /
 * fetchBudgetYears).
 * Étape 8 : les écritures budget (upsertBudget, deleteYearBudget). La garde
 * `assertWriteRole` est réutilisée depuis `services/data.ts` (source unique).
 *
 * Différence avec la source standalone : la source avalait les erreurs
 * silencieusement (`const { data } = await …`). Ici on remonte les erreurs
 * réelles (`if (error) throw error`) pour qu'elles soient visibles, tout en
 * restant tolérant à l'absence de ligne (`maybeSingle`).
 */

/**
 * Masque le bandeau « pas encore envoyé » d'un rapport (décision PARTAGÉE, en base).
 * Passe par la RPC `dismiss_send_reminder` (SECURITY DEFINER, gardée niveau écriture
 * sur repjour — admins inclus). Ne touche PAS `auto_sent_at` : l'envoi reste possible.
 */
export async function dismissSendReminder(date: string): Promise<void> {
  const { error } = await supabase.rpc('dismiss_send_reminder', {
    p_date: date,
  })
  if (error) throw error
}

/** Dates ayant un rapport, de la plus récente à la plus ancienne. Sert à griser
 *  les jours sans données dans les calendriers.
 *
 *  ⚠ Le `.limit()` n'est pas une optimisation, c'est un garde-fou de lisibilité
 *  (audit du 2026-09-20). Sans lui, PostgREST tronque SILENCIEUSEMENT à sa
 *  limite par défaut de 1 000 lignes : le calendrier se mettrait à griser des
 *  dates qui existent, sans la moindre erreur. `daily_reports` compte 170
 *  lignes aujourd'hui, le plafond est donc loin — mais il est explicite, et
 *  quiconque l'atteindra saura quoi chercher. À ce moment-là, la bonne réponse
 *  sera de borner la lecture à la période consultée, pas de relever le plafond. */
const AVAILABLE_DATES_MAX = 5_000

export async function fetchAvailableDates(): Promise<string[]> {
  const { data, error } = await supabase
    .from('daily_reports')
    .select('date')
    .order('date', { ascending: false })
    .limit(AVAILABLE_DATES_MAX)
  if (error) throw error
  return data?.map((d: { date: string }) => d.date) ?? []
}

/** Total des prévisions d'un mois (occupation, CA HT), ou `null` si aucune. */
export async function fetchForecastMonthTotal(
  year: number,
  month: number,
): Promise<{ occ: number; revHT: number } | null> {
  const { data, error } = await supabase
    .from('forecast_days')
    .select('occ, rev_ht')
    .eq('year', year)
    .eq('month', month)
  if (error) throw error
  if (!data || data.length === 0) return null
  return {
    occ: data.reduce((s: number, f: { occ: number }) => s + f.occ, 0),
    revHT: data.reduce((s: number, f: { rev_ht: number }) => s + f.rev_ht, 0),
  }
}

/**
 * Dernier `imported_at` des `forecast_days` d'un mois, ou `null` si aucun n'a
 * encore été importé. Sert au bandeau « fichiers PMS manquants » (pmsStatus.ts)
 * pour juger si le Forecast du cycle courant est arrivé — même lecture que la
 * garde de fraîcheur côté auto-envoi (supabase/functions/import-report/autoSend.ts).
 */
export async function fetchForecastFreshness(
  year: number,
  month: number,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('forecast_days')
    .select('imported_at')
    .eq('year', year)
    .eq('month', month)
    .not('imported_at', 'is', null)
    .order('imported_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data?.imported_at ?? null
}

/**
 * Tout le tableau de bord d'un jour, en UN SEUL aller-retour.
 *
 * POURQUOI — mesure du 2026-09-22 puis du 2026-09-23. Les huit lectures
 * ci-dessus partaient ensemble et revenaient ensemble à 6 461 ms, le rapport du
 * jour compris, alors qu'il ne dépend que de lui-même. Ce n'est ni le volume
 * (11,6 Mo de base, 187 lignes dans `daily_reports`) ni la vitesse du SQL :
 * c'est le NOMBRE d'allers-retours. Un aller-retour coûte ~170 ms à chaud et
 * jusqu'à 1,37 s à froid ; huit coûtent donc entre 1,4 s et 11 s de latence
 * pure, pour **13,8 ms de calcul réel** côté base (réponse : 17 ko).
 *
 * Les huit fonctions qu'elle remplace ont été RETIRÉES (2026-11-30, aucun appelant
 * hors tests) : la RPC est désormais l'unique chemin de cette lecture.
 *
 * ⚠ La RPC est `security invoker` : les RLS de `daily_reports`, `budget` et
 * `forecast_days` s'appliquent à l'appelant EXACTEMENT comme avant. Elle ne
 * peut rien montrer que le compte ne pouvait déjà lire une requête à la fois.
 * Autorité : `supabase/repjour_dashboard_rpc_2026-09-23.sql`, équivalence
 * prouvée champ par champ sur 189 dates (0 écart).
 */
export interface RepjourDashboard {
  rapport: DailyReport | null
  budget: MonthBudget | null
  forecastTotal: { occ: number; revHT: number } | null
  forecastFraicheur: string | null
  dernierDuMois: DailyReport | null
  rapportPrecedent: DailyReport | null
  /**
   * Jours du mois jusqu'au jour affiché : seul le sparkline les lit, avec deux
   * champs. La RPC ne doit rendre que ceux-là (migration 20261130103000) ; une
   * ancienne RPC renvoyant la ligne entière reste lisible (sous-ensemble).
   */
  rapportsDuMois: PointCumulMois[]
  datesDisponibles: string[]
}

export async function fetchRepjourDashboard(
  date: string,
): Promise<RepjourDashboard> {
  const { data, error } = await supabase.rpc('repjour_dashboard', {
    p_date: date,
  })
  if (error) throw error
  /*
   * `rapportsDuMois` et `datesDisponibles` sont garantis non nuls côté SQL
   * (`coalesce(..., '[]')`) ; les replis ici ne servent qu'au cas où la RPC
   * serait absente et la réponse vide — mieux vaut un tableau vide qu'un
   * plantage de rendu.
   */
  const d = (data ?? {}) as Partial<RepjourDashboard>
  return {
    rapport: d.rapport ?? null,
    budget: d.budget ?? null,
    forecastTotal: d.forecastTotal ?? null,
    forecastFraicheur: d.forecastFraicheur ?? null,
    dernierDuMois: d.dernierDuMois ?? null,
    rapportPrecedent: d.rapportPrecedent ?? null,
    rapportsDuMois: d.rapportsDuMois ?? [],
    datesDisponibles: d.datesDisponibles ?? [],
  }
}

/*
 * ---------------------------------------------------------------------------
 * Analytique annuelle (étape 6) — LECTURE seule.
 *
 * Portées de la source `services/daily.ts` (fetchYearAnalytics /
 * fetchYearBudget / fetchBudgetYears). La source avalait les erreurs ; ici on
 * les remonte (`if (error) throw error`). Aucune écriture.
 * ---------------------------------------------------------------------------
 */

/** Résultat agrégé d'un mois pour la vue analytique annuelle. */
export interface MonthAnalytics {
  month: number
  nuitees: number
  to: number
  pm: number
  revpar: number
  revenue: number
  daysWithData: number
  source: 'realise' | 'projete' | 'forecast' | 'vide'
  hasOvercapacity: boolean
}

/** Années disponibles dans la table budget (pour le sélecteur d'année). */
export async function fetchBudgetYears(): Promise<number[]> {
  const { data, error } = await supabase
    .from('budget')
    .select('year')
    .order('year', { ascending: true })
  if (error) throw error
  if (!data) return []
  return [...new Set(data.map((d: { year: number }) => d.year))]
}

/** Ce que la courbe « pris depuis le début du mois » lit : le jour et son projeté. */
export type PointCumulMois = Pick<
  DailyReport,
  'day_of_month' | 'pm_room_revenue'
>

/** Colonnes de `MonthBudget` : rien d'autre n'est lu ni affiché. */
export const BUDGET_COLUMNS =
  'id,year,month,nuitees,taux_occupation,prix_moyen,revpar,room_revenue'

/** Budget de tous les mois d'une année, trié par mois. */
export async function fetchYearBudget(year: number): Promise<MonthBudget[]> {
  const { data, error } = await supabase
    .from('budget')
    .select(BUDGET_COLUMNS)
    .eq('year', year)
    .order('month', { ascending: true })
  if (error) throw error
  return data ?? []
}

/**
 * Analytique ANNUELLE en un seul aller-retour.
 *
 * POURQUOI — relevé du 2026-09-23, préchauffage actif : la page faisait QUATRE
 * lectures en DEUX vagues (les années conditionnaient l'année affichée, qui
 * conditionnait les données), pour des données prêtes à 2 051 / 1 719 ms. Ce
 * n'est ni le volume (187 lignes dans `daily_reports`) ni la vitesse du SQL,
 * mais le NOMBRE d'allers-retours — ~170 ms pièce à chaud, jusqu'à 1,37 s à
 * froid. Renvoyer les années DANS la réponse supprime la cascade d'un coup.
 *
 * ⚠ LA RPC NE CALCULE AUCUN INDICATEUR. Elle décide de la SOURCE et livre les
 * valeurs brutes ; `to`, `pm` et `revpar` sont calculés ICI, par les formules
 * d'origine, inchangées.
 *
 * Ce n'est pas un détail de style. Une première version calculait en SQL :
 * confrontation au TypeScript réel, 12 mois × 9 champs, **31 écarts** de
 * l'ordre de 1e-13 — `jsonb` n'a pas de type flottant, il range les nombres en
 * `numeric`, et un `double precision` y perd ses derniers bits. Invisibles à
 * l'écran, mais ils interdisaient de PROUVER l'équivalence. Garder
 * l'arithmétique ici supprime le problème, et laisse `TOTAL_ROOMS` à un seul
 * endroit.
 *
 * ÉQUIVALENCE PROUVÉE avant bascule (2026-09-23, année 2026, seule en base) :
 * 108 champs confrontés un à un à `fetchYearAnalytics`. **6 écarts résiduels**,
 * tous sur des mois en prévision, écart absolu maximal **1,46e-11**, relatif
 * **1,93e-16** — soit l'epsilon du flottant 64 bits. Les six sont IDENTIQUES à
 * l'affichage (euros, une décimale, deux décimales). Et ils vont dans le bon
 * sens : l'ancien chemin sommait les recettes en flottant JavaScript et
 * accumulait l'erreur, la RPC les somme en `numeric` exact. Reproduire cet
 * écart aurait été enshriner un bug pour atteindre un zéro cosmétique.
 *
 * Autorité : `supabase/repjour_analytique_rpc_2026-09-23.sql`.
 * `fetchBudgetYears` et `fetchYearBudget` restent EXPORTÉES : `BudgetContent.tsx`
 * les lit sous `useQuery`. `fetchYearAnalytics` a été retirée (2026-11-30) : son
 * rôle est tenu par la RPC et par `moisDepuisBrut`.
 */
export interface RepjourAnalytiqueAnnuelle {
  annees: number[]
  budgets: MonthBudget[]
  mois: MonthAnalytics[]
}

/** Ligne brute rendue par la RPC, avant application des formules. */
interface MoisBrut {
  month: number
  source: MonthAnalytics['source']
  nuitees: number
  revenue: number
  joursDuMois: number
  daysWithData: number
  hasOvercapacity: boolean
  pmTo?: number
  pmPm?: number
  pmRevpar?: number
}

/** Applique les formules d'origine. Copie stricte de `fetchYearAnalytics`. */
function moisDepuisBrut(b: MoisBrut): MonthAnalytics {
  const capacite = TOTAL_ROOMS * b.joursDuMois
  if (b.source === 'projete') {
    // Les champs `pm_*` sont REPRIS TELS QUELS, sans aucun recalcul.
    return {
      month: b.month,
      nuitees: b.nuitees,
      to: b.pmTo ?? 0,
      pm: b.pmPm ?? 0,
      revpar: b.pmRevpar ?? 0,
      revenue: b.revenue,
      daysWithData: b.daysWithData,
      source: 'projete',
      hasOvercapacity: b.hasOvercapacity,
    }
  }
  if (b.source === 'vide') {
    return {
      month: b.month,
      nuitees: 0,
      to: 0,
      pm: 0,
      revpar: 0,
      revenue: 0,
      daysWithData: 0,
      source: 'vide',
      hasOvercapacity: false,
    }
  }
  // `realise` et `forecast` partagent les mêmes formules.
  return {
    month: b.month,
    nuitees: b.nuitees,
    revenue: b.revenue,
    to: (b.nuitees / capacite) * 100,
    // 0 et NON null quand il n'y a aucune nuitée — comportement d'origine.
    pm: b.nuitees > 0 ? b.revenue / b.nuitees : 0,
    revpar: b.revenue / capacite,
    daysWithData: b.daysWithData,
    source: b.source,
    hasOvercapacity: b.hasOvercapacity,
  }
}

export async function fetchRepjourAnalytiqueAnnuelle(
  annee: number,
): Promise<RepjourAnalytiqueAnnuelle> {
  const { data, error } = await supabase.rpc('repjour_analytique_annuelle', {
    p_annee: annee,
  })
  if (error) throw error
  const d = (data ?? {}) as {
    annees?: number[]
    budgets?: MonthBudget[]
    mois?: MoisBrut[]
  }
  return {
    annees: d.annees ?? [],
    budgets: d.budgets ?? [],
    mois: (d.mois ?? []).map(moisDepuisBrut),
  }
}

/**
 * Analytique MENSUELLE en un seul aller-retour.
 *
 * Remplace `fetchUnifiedDays` (deux `select('*')` de ~30 colonnes pour huit
 * champs affichés), `fetchBudget` et `fetchAvailableDates`.
 *
 * ⚠ `premiereDate` remplace à elle seule `fetchAvailableDates`, qui rapatriait
 * jusqu'à 5 000 dates pour n'en exploiter QU'UNE : la plus ancienne, qui borne
 * le chevron « précédent ». `null` quand la table est vide — le composant
 * distingue ce cas de « requête en vol ».
 *
 * ⚠ `jours` contient TOUS les jours du mois (28 à 31), `report` et `forecast` à
 * `null` quand absents. C'est ce qui garantit que
 * `budget.room_revenue / rows.length` ne divise jamais par zéro.
 *
 * Autorité : `supabase/repjour_analytique_rpc_2026-09-23.sql`.
 * `fetchUnifiedDays` reste EXPORTÉE (`DataContent.tsx` l'appelle hors
 * react-query) et sert de chemin de repli.
 */
export interface RepjourAnalytiqueMensuelle {
  jours: UnifiedDayRow[]
  budget: MonthBudget | null
  premiereDate: string | null
}

export async function fetchRepjourAnalytiqueMensuelle(
  annee: number,
  mois: number,
): Promise<RepjourAnalytiqueMensuelle> {
  const { data, error } = await supabase.rpc('repjour_analytique_mensuelle', {
    p_annee: annee,
    p_mois: mois,
  })
  if (error) throw error
  const d = (data ?? {}) as Partial<RepjourAnalytiqueMensuelle>
  return {
    jours: d.jours ?? [],
    budget: d.budget ?? null,
    premiereDate: d.premiereDate ?? null,
  }
}

/*
 * ---------------------------------------------------------------------------
 * Écritures budget (étape 8 — gestion). Portées de la source `services/daily.ts`.
 *
 * `deleteYearBudget` reçoit une garde `assertWriteRole` ABSENTE de la source
 * (correction D17) : la suppression d'un budget annuel est désormais barrée
 * côté client comme les autres suppressions, en plus de la RLS Supabase. Les
 * triggers BEFORE DELETE journalisent dans `audit_log` automatiquement.
 * ---------------------------------------------------------------------------
 */

/** Upsert du budget mensuel — idempotent sur la clé (year, month). */
export async function upsertBudget(
  budget: Omit<MonthBudget, 'id'>[],
): Promise<void> {
  const { error } = await supabase
    .from('budget')
    .upsert(budget, { onConflict: 'year,month' })
  if (error) throw error
}

/**
 * Supprime tout le budget d'une année — gardé par `assertWriteRole` (D17).
 *
 * Un `delete` REFUSÉ par la RLS ne lève PAS d'erreur : PostgREST répond 200
 * avec zéro ligne (règle de l'audit du 2026-09-28). On demande donc les lignes
 * supprimées (`.select('id')`). Zéro ligne a deux sens, départagés par une
 * relecture :
 *   - des lignes de l'année restent visibles → suppression refusée : erreur ;
 *   - aucune ligne → l'année n'avait pas de budget en base (l'écran le
 *     permet : une année « ajoutée » mais jamais sauvegardée, ou l'année en
 *     cours vide, ont aussi leur bouton « Supprimer ») : rien à supprimer,
 *     ce n'est PAS un échec.
 */
export async function deleteYearBudget(year: number): Promise<void> {
  await assertWriteRole()
  const { data, error } = await supabase
    .from('budget')
    .delete()
    .eq('year', year)
    .select('id')
  if (error) throw error
  if (data.length > 0) return

  const relu = await supabase
    .from('budget')
    .select('id')
    .eq('year', year)
    .limit(1)
  if (relu.error) throw relu.error
  if (relu.data.length > 0) {
    throw new Error(
      `Erreur : le budget ${year} n'a pas été supprimé (droit insuffisant).`,
    )
  }
}
