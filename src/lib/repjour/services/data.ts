import { supabase } from '#/lib/supabase.ts'
import type { DailyReport, ForecastDay } from '#/lib/repjour/types.ts'

/*
 * Vue unifiée jour par jour (rapport réalisé + prévision) d'un mois donné, plus
 * les écritures/suppressions de la gestion des données (étape 8).
 *
 * Étape 5 : la LECTURE (`fetchUnifiedDays`) et son type de ligne.
 * Étape 8 : les écritures (updateReport, updateForecast), les suppressions
 * (deleteReport, deleteDayData, deleteMonthData) et le garde-fou
 * `assertWriteRole`. La vraie protection reste les RLS Supabase ; les triggers
 * BEFORE DELETE journalisent automatiquement dans `audit_log`.
 */

export interface UnifiedDayRow {
  date: string
  month: number
  year: number
  report: DailyReport | null
  forecast: ForecastDay | null
}

/** Colonnes d'un rapport lues pour l'écran d'édition : celles du formulaire
 *  et du tableau, rien d'autre (ni estampillage, ni colonnes non affichées). */
const RAPPORT_MOIS_CLES = [
  'id',
  'date',
  'year',
  'month',
  'rj_nuitees',
  'rj_to',
  'rj_pm',
  'rj_revpar',
  'rj_room_revenue',
  'rmtd_nuitees',
  'rmtd_to',
  'rmtd_pm',
  'rmtd_revpar',
  'rmtd_room_revenue',
  'pm_nuitees',
  'pm_to',
  'pm_pm',
  'pm_revpar',
  'pm_room_revenue',
] as const

/** Colonnes d'une prévision lues pour l'écran d'édition. */
const PREVISION_MOIS_CLES = [
  'id',
  'date',
  'year',
  'month',
  'occ',
  'rev_ht',
  'adr_ht',
  'occ_percent',
] as const

export type RapportMois = Pick<DailyReport, (typeof RAPPORT_MOIS_CLES)[number]>
export type PrevisionMois = Pick<
  ForecastDay,
  (typeof PREVISION_MOIS_CLES)[number]
>

const RAPPORT_MOIS_COLUMNS = RAPPORT_MOIS_CLES.join(',')
const PREVISION_MOIS_COLUMNS = PREVISION_MOIS_CLES.join(',')

/** Ligne du mois pour l'écran « Données » : mêmes champs que `UnifiedDayRow`,
 *  réduits à ce que l'écran lit. */
export interface UnifiedDayRowMois extends Omit<
  UnifiedDayRow,
  'report' | 'forecast'
> {
  report: RapportMois | null
  forecast: PrevisionMois | null
}

/**
 * Génère TOUS les jours du mois demandé, chaque ligne portant le rapport
 * réalisé et/ou la prévision du jour lorsqu'ils existent (sinon `null`).
 */
export async function fetchUnifiedDays(monthFilter: {
  year: number
  month: number
}): Promise<UnifiedDayRowMois[]> {
  const { year, month } = monthFilter

  const [reportsRes, forecastsRes] = await Promise.all([
    supabase
      .from('daily_reports')
      .select(RAPPORT_MOIS_COLUMNS)
      .eq('year', year)
      .eq('month', month),
    supabase
      .from('forecast_days')
      .select(PREVISION_MOIS_COLUMNS)
      .eq('year', year)
      .eq('month', month),
  ])

  if (reportsRes.error) throw reportsRes.error
  if (forecastsRes.error) throw forecastsRes.error

  const reports = (reportsRes.data ?? []) as unknown as RapportMois[]
  const forecasts = (forecastsRes.data ?? []) as unknown as PrevisionMois[]

  // Indexer par date
  const reportMap = new Map(reports.map((r) => [r.date, r]))
  const forecastMap = new Map(forecasts.map((f) => [f.date, f]))

  // Générer tous les jours du mois
  const daysInMonth = new Date(year, month, 0).getDate()
  const rows: UnifiedDayRowMois[] = []

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(
      day,
    ).padStart(2, '0')}`
    rows.push({
      date: dateStr,
      month,
      year,
      report: reportMap.get(dateStr) ?? null,
      forecast: forecastMap.get(dateStr) ?? null,
    })
  }

  return rows
}

/*
 * ---------------------------------------------------------------------------
 * Écritures & suppressions (étape 8 — gestion des données).
 *
 * Portées à l'identique de la source `services/data.ts`. `assertWriteRole` est
 * un filet de sécurité côté client (le vrai contrôle est la RLS Supabase) et
 * est ré-exporté pour être réutilisé par `services/daily.ts` (garde budget).
 *
 * Différence de forme (cohérence avec les lectures ci-dessus) : les
 * suppressions groupées remontent désormais les erreurs Supabase
 * (`if (error) throw error`) au lieu de les avaler — aucune opération DB
 * supplémentaire n'est introduite.
 * ---------------------------------------------------------------------------
 */

/**
 * Filet de sécurité ERGONOMIQUE : vérifie qu'une session existe. L'autorisation
 * FINE est désormais assurée par la RLS Supabase, table par table (daily_reports
 * / forecast_days = niveau `repjour` ; budget = grade admin — voir
 * supabase/page_permissions_rls*.sql). L'UI masque déjà ces actions aux comptes
 * non habilités ; ce garde-fou n'empêche que l'appel sans session.
 */
export async function assertWriteRole(): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    throw new Error('Tu dois être connecté pour faire ça.')
  }
}

// ── Édition d'un rapport / d'une prévision ──

/**
 * Un `update` refusé par la RLS ne LÈVE PAS d'erreur : il touche 0 ligne et
 * répond `data: []`. Sans ce contrôle, l'écran annonçait « Données mises à
 * jour » alors que rien n'avait été écrit. Même garde si la ligne a disparu
 * entre la lecture et l'écriture.
 */
export function assertLigneEcrite(data: unknown[] | null): void {
  if (!data || data.length === 0) {
    throw new Error(
      "Rien n'a été enregistré : tu n'as pas le droit de modifier ces données, ou elles ont été supprimées entre-temps.",
    )
  }
}

/** Met à jour un rapport et rend la LIGNE TELLE QUE LA BASE L'A ENREGISTRÉE
 *  (arrondis des colonnes numeric compris) : l'écran la reprend sans relire. */
export async function updateReport(
  id: number,
  updates: Partial<DailyReport>,
): Promise<RapportMois> {
  const { data, error } = await supabase
    .from('daily_reports')
    .update(updates)
    .eq('id', id)
    .select(RAPPORT_MOIS_COLUMNS)
  if (error) throw error
  assertLigneEcrite(data)
  return (data as unknown as RapportMois[])[0]
}

export async function updateForecast(
  id: number,
  updates: {
    occ: number
    rev_ht: number
    adr_ht: number
    occ_percent: number
  },
): Promise<PrevisionMois> {
  const { data, error } = await supabase
    .from('forecast_days')
    .update(updates)
    .eq('id', id)
    .select(PREVISION_MOIS_COLUMNS)
  if (error) throw error
  assertLigneEcrite(data)
  return (data as unknown as PrevisionMois[])[0]
}

// ── Suppressions (toutes gardées par assertWriteRole) ──

/** Supprime le rapport réalisé d'une date. */
export async function deleteReport(date: string): Promise<void> {
  await assertWriteRole()
  const { error } = await supabase
    .from('daily_reports')
    .delete()
    .eq('date', date)
  if (error) throw error
}

/** Supprime toutes les données (rapport + prévision) d'une date. */
export async function deleteDayData(date: string): Promise<void> {
  await assertWriteRole()
  const [reportsRes, forecastsRes] = await Promise.all([
    supabase.from('daily_reports').delete().eq('date', date),
    supabase.from('forecast_days').delete().eq('date', date),
  ])
  if (reportsRes.error) throw reportsRes.error
  if (forecastsRes.error) throw forecastsRes.error
}

/** Supprime toutes les données (rapports + prévisions) d'un mois. */
export async function deleteMonthData(
  year: number,
  month: number,
): Promise<void> {
  await assertWriteRole()
  const [reportsRes, forecastsRes] = await Promise.all([
    supabase.from('daily_reports').delete().eq('year', year).eq('month', month),
    supabase.from('forecast_days').delete().eq('year', year).eq('month', month),
  ])
  if (reportsRes.error) throw reportsRes.error
  if (forecastsRes.error) throw forecastsRes.error
}
