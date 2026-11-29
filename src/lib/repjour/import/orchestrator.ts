import { supabase } from '#/lib/supabase.ts'
import { errorMessage } from '#/lib/errors.ts'
import { MONTHS, TOTAL_ROOMS } from '#/lib/repjour/constants.ts'
import { parseComparison } from '#/lib/repjour/parse/comparison.ts'
import { parseComparisonMetrics } from '#/lib/repjour/parse/metrics.ts'
import {
  parseForecast,
  parseForecastAll,
} from '#/lib/repjour/parse/forecast.ts'
import { extractReportDate } from '#/lib/repjour/parse/date.ts'
import { detectFileType } from '#/lib/repjour/parse/detect.ts'
import { upsertDailyMetrics } from '#/lib/repjour/services/metrics.ts'
import {
  computeRealiseJour,
  computeRealiseMTD,
  computeProjeteMois,
} from '#/lib/repjour/calc/kpi.ts'
import { computeEcart } from '#/lib/repjour/calc/ecart.ts'
import {
  buildTvaRef,
  buildTvaRefFrom,
  validateCoherence,
  validateForecast,
} from '#/lib/repjour/calc/validate.ts'
import type {
  Alert,
  DailyReport,
  KPIBlock,
  MonthBudget,
  Ecart,
  ReportDate,
} from '#/lib/repjour/types.ts'
import { log } from '#/lib/log.ts'

export interface ImportResult {
  success: boolean
  reportDate: ReportDate
  realiseJour: KPIBlock
  realiseMTD: KPIBlock
  projeteMois: KPIBlock
  budget: MonthBudget
  ecart: Ecart
  alerts: Alert[]
  error?: string
}

export interface PreValidationResult {
  errors: Alert[]
  warnings: Alert[]
}

/**
 * Pré-valide un fichier Forecast SANS écrire en base.
 * Compare avec les données existantes pour détecter un forecast resté en TTC.
 */
export async function preValidateForecast(
  forecastFile: File,
): Promise<PreValidationResult> {
  const text = await forecastFile.text()
  const allRows = parseForecastAll(text)

  if (allRows.length === 0) {
    return {
      errors: [
        {
          type: 'error',
          message:
            'Ce fichier de prévisions est vide. Vérifie que tu as exporté le bon fichier.',
        },
      ],
      warnings: [],
    }
  }

  // Grouper par {year, month}
  const monthGroups = new Map<string, typeof allRows>()
  for (const row of allRows) {
    const key = `${row.year}-${row.month}`
    if (!monthGroups.has(key)) monthGroups.set(key, [])
    monthGroups.get(key)!.push(row)
  }

  // Référence HT = RÉALISÉ des années concernées (daily_reports, en HT). On en
  // tire l'ADR réalisé par mois pour juger si le forecast est bien en HT. Pas
  // de lecture forecast_days ni budget ici : la détection ne s'appuie QUE sur le
  // réalisé (cf. calc/validate.ts).
  const years = [...new Set(allRows.map((r) => r.year))]

  const { data: reportsAll } = await supabase
    .from('daily_reports')
    .select('*')
    .in('year', years)

  // Dernier rapport (jour le plus avancé) par {year, month} → porte le MTD réalisé.
  const latestByMonth = new Map<string, DailyReport>()
  for (const r of (reportsAll || []) as DailyReport[]) {
    const key = `${r.year}-${r.month}`
    const cur = latestByMonth.get(key)
    if (!cur || r.day_of_month > cur.day_of_month) latestByMonth.set(key, r)
  }

  const allAlerts: Alert[] = []

  for (const [key, rows] of monthGroups) {
    const [yearStr, monthStr] = key.split('-')
    const year = parseInt(yearStr, 10)
    const month = parseInt(monthStr, 10)
    const daysInMonth = new Date(year, month, 0).getDate()
    const ref = buildTvaRef(latestByMonth.get(key) ?? null)
    allAlerts.push(...validateForecast(rows, daysInMonth, ref))
  }

  // UN seul message par souci : les alertes sont sans chiffre et identiques d'un
  // mois à l'autre → on dédoublonne par (type, message). Plusieurs mois « pas de
  // en TTC » ne donnent donc qu'UNE ligne.
  const seen = new Set<string>()
  const deduped = allAlerts.filter((a) => {
    const k = `${a.type}::${a.message}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })

  return {
    errors: deduped.filter((a) => a.type === 'error'),
    warnings: deduped.filter((a) => a.type === 'warning'),
  }
}

export interface ForecastImportSummary {
  /** Nombre de jours (lignes) écrits. */
  rows: number
  /** Nombre de mois distincts couverts. */
  months: number
  /** Années couvertes, triées. */
  years: number[]
}

/**
 * Import STANDALONE d'un Forecast (page analytique, admin) : écrit TOUTES les
 * lignes du CSV dans `forecast_days`, quels que soient le nombre de mois et
 * d'années — `parseForecastAll` ne filtre rien, l'upsert (`onConflict: 'date'`)
 * est idempotent. Ne touche NI `daily_reports` NI le budget : c'est une injection
 * de projeté sur une plage libre (plusieurs mois, l'année). La pré-validation
 * (`preValidateForecast`) est à jouer AVANT côté appelant.
 */
export async function importForecastDays(
  file: File,
): Promise<ForecastImportSummary> {
  const text = await file.text()
  const rows = parseForecastAll(text)
  if (rows.length === 0) {
    throw new Error(
      'Ce fichier de prévisions est vide. Vérifie que tu as exporté le bon fichier.',
    )
  }
  // `imported_at` estampillé à CHAQUE import, même valeur pour tout le lot, comme
  // l'Edge Function (import-report/repjour.ts). Sans lui, un upsert sur des
  // dates déjà présentes gardait l'ancien horodatage (le DEFAULT ne joue qu'à
  // l'insertion) : l'import de secours ne rendait pas le Forecast « frais », et
  // l'envoi automatique comme le bandeau PMS le jugeaient périmé.
  const importedAt = new Date().toISOString()
  const data = rows.map((r) => ({
    date: r.date,
    month: r.month,
    year: r.year,
    occ: r.occ,
    rev_ht: r.revHT,
    adr_ht: r.occ > 0 ? r.revHT / r.occ : 0,
    occ_percent: (r.occ / TOTAL_ROOMS) * 100,
    imported_at: importedAt,
  }))
  const { error } = await supabase
    .from('forecast_days')
    .upsert(data, { onConflict: 'date' })
  if (error) {
    log.error('repjour', 'Sauvegarde des prévisions échouée :', error.message)
    throw new Error(
      "Les prévisions n'ont pas pu être enregistrées. Réessaie dans un instant.",
    )
  }
  const monthKeys = new Set(rows.map((r) => `${r.year}-${r.month}`))
  const years = [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b)
  return { rows: rows.length, months: monthKeys.size, years }
}

/**
 * Convertit tout le CSV Comparison en lignes de `pms_daily_metrics` (aucun
 * fichier stocké). Volontairement NON BLOQUANT : l'import du rapport journalier
 * reste la fonction critique et doit aboutir même si la table n'est pas encore
 * déployée. L'échec remonte en alerte visible — pas en silence, contrairement à
 * l'archivage Storage historique dont le bucket n'a jamais existé.
 */
async function saveComparisonMetrics(
  comparisonText: string,
  dateStr: string,
  alerts: Alert[],
): Promise<void> {
  try {
    await upsertDailyMetrics(dateStr, parseComparisonMetrics(comparisonText))
  } catch (err) {
    // Détail technique en console, message simple à l'écran (jamais la cause brute).
    log.error(
      'repjour',
      'Archivage du détail du rapport échoué :',
      errorMessage(err),
    )
    alerts.push({
      type: 'warning',
      message:
        "Le détail du rapport n'a pas pu être enregistré, mais ton rapport du jour est bien sauvegardé.",
    })
  }
}

export async function processComparisonOnly(
  comparisonFile: File,
  userId: string,
): Promise<ImportResult> {
  const comparisonText = await comparisonFile.text()
  const reportDate = extractReportDate(comparisonFile.name)
  const comparison = parseComparison(comparisonText)

  const alerts: Alert[] = []

  const realiseJour = computeRealiseJour(comparison)
  const realiseMTD = computeRealiseMTD(comparison, reportDate.dayOfMonth)

  // Pas de forecast → projeté à zéro
  const projeteMois: KPIBlock = {
    nuitees: 0,
    to: 0,
    pm: 0,
    revpar: 0,
    roomRevenue: 0,
  }

  // Fetch budget
  const { data: budget, error: budgetError } = await supabase
    .from('budget')
    .select('*')
    .eq('year', reportDate.year)
    .eq('month', reportDate.month)
    .single()

  if (budgetError || !budget) {
    throw new Error(
      `Aucun objectif n'est défini pour ${MONTHS[reportDate.month]} ${reportDate.year}. Ajoute-le dans la gestion budgétaire avant d'importer.`,
    )
  }

  // Essayer de récupérer le projeté depuis un import forecast existant.
  const { data: existingForecasts, error: forecastErr } = await supabase
    .from('forecast_days')
    .select('*')
    .eq('year', reportDate.year)
    .eq('month', reportDate.month)

  // Lecture en échec : on NE PEUT PAS calculer le projeté. On échoue clairement
  // plutôt que d'écrire des zéros dans pm_*, qui écraseraient un projeté correct au
  // ré-import d'une date déjà rapportée. Le Comparison se relit du fichier — un
  // simple réessai suffit. (Miroir des gardes `existingErr` de processImport.)
  if (forecastErr) {
    throw new Error(
      "Impossible de lire les prévisions du mois pour l'instant. Réessaie dans un instant.",
    )
  }

  let finalProjeteMois = projeteMois
  if (existingForecasts.length > 0) {
    const totalOCC = existingForecasts.reduce(
      (s: number, f: { occ: number }) => s + f.occ,
      0,
    )
    const totalRevHT = existingForecasts.reduce(
      (s: number, f: { rev_ht: number }) => s + f.rev_ht,
      0,
    )
    finalProjeteMois = {
      nuitees: totalOCC,
      roomRevenue: totalRevHT,
      to: (totalOCC / (TOTAL_ROOMS * reportDate.daysInMonth)) * 100,
      pm: totalOCC > 0 ? totalRevHT / totalOCC : 0,
      revpar: totalRevHT / (TOTAL_ROOMS * reportDate.daysInMonth),
    }
  } else {
    alerts.push({
      type: 'warning',
      message:
        "Aucune prévision n'a encore été chargée pour ce mois : les chiffres prévus ne peuvent pas s'afficher.",
    })
  }

  const ecart = computeEcart(finalProjeteMois, budget)
  const coherenceAlerts = validateCoherence(realiseJour)
  alerts.push(...coherenceAlerts)
  // Une impossibilité PHYSIQUE du réalisé bloque l'import : sinon on écrirait un
  // rapport faux affiché quand même en « réussi ».
  const coherenceErrors = coherenceAlerts.filter((a) => a.type === 'error')
  if (coherenceErrors.length > 0) {
    throw new Error(
      `Ce rapport ne peut pas être enregistré :\n${coherenceErrors.map((a) => `• ${a.message}`).join('\n')}`,
    )
  }

  const dateStr = `${reportDate.year}-${String(reportDate.month).padStart(2, '0')}-${String(reportDate.dayOfMonth).padStart(2, '0')}`

  // Avant l'upsert du rapport : une alerte éventuelle est ainsi persistée avec lui.
  await saveComparisonMetrics(comparisonText, dateStr, alerts)

  const reportData = {
    date: dateStr,
    month: reportDate.month,
    year: reportDate.year,
    day_of_month: reportDate.dayOfMonth,
    days_in_month: reportDate.daysInMonth,
    rj_nuitees: realiseJour.nuitees,
    rj_to: realiseJour.to,
    rj_pm: realiseJour.pm,
    rj_revpar: realiseJour.revpar,
    rj_room_revenue: realiseJour.roomRevenue,
    rmtd_nuitees: realiseMTD.nuitees,
    rmtd_to: realiseMTD.to,
    rmtd_pm: realiseMTD.pm,
    rmtd_revpar: realiseMTD.revpar,
    rmtd_room_revenue: realiseMTD.roomRevenue,
    pm_nuitees: finalProjeteMois.nuitees,
    pm_to: finalProjeteMois.to,
    pm_pm: finalProjeteMois.pm,
    pm_revpar: finalProjeteMois.revpar,
    pm_room_revenue: finalProjeteMois.roomRevenue,
    imported_by: userId,
    alerts,
  }

  const { error: upsertError } = await supabase
    .from('daily_reports')
    .upsert(reportData, { onConflict: 'date' })

  if (upsertError) {
    log.error('repjour', 'Sauvegarde du rapport échouée :', upsertError.message)
    throw new Error(
      "Le rapport n'a pas pu être enregistré. Réessaie dans un instant.",
    )
  }

  /*
   * PAS D'ARCHIVAGE DES CSV — décision du 2026-07-21, ne pas le réintroduire.
   *
   * Un upload vers un bucket `csv-archive` figurait ici. Il n'a jamais rien
   * archivé : le bucket n'a jamais existé (404, constaté au pentest du
   * 2026-07-20), et l'échec était invisible — `supabase.storage.upload()` ne
   * lève pas d'exception sur erreur applicative, il résout avec
   * `{ data, error }`, si bien que le try/catch qui l'entourait ne pouvait pas
   * se déclencher. Chaque import se rapportait donc `success: true` en n'ayant
   * rien archivé du tout.
   *
   * Plutôt que de créer le bucket, l'archivage est abandonné : personne ne
   * relisait ces fichiers (aucun `getPublicUrl` ni `createSignedUrl` dans le
   * code), et les CSV du PMS contiennent des données clients — les conserver
   * créait une obligation RGPD sans usage identifié. Les données utiles sont
   * de toute façon persistées, minimisées, dans `daily_reports` et
   * `pms_daily_metrics`.
   */

  return {
    success: true,
    reportDate,
    realiseJour,
    realiseMTD,
    projeteMois: finalProjeteMois,
    budget,
    ecart,
    alerts,
  }
}

export async function processImport(
  file1: File,
  file2: File,
  userId: string,
): Promise<ImportResult> {
  // Lire les contenus
  const text1 = await file1.text()
  const text2 = await file2.text()

  // Détecter les types
  const type1 = detectFileType(file1.name, text1)
  const type2 = detectFileType(file2.name, text2)

  let comparisonText: string
  let comparisonFilename: string
  let forecastText: string

  if (type1 === 'comparison' && type2 === 'forecast') {
    comparisonText = text1
    comparisonFilename = file1.name
    forecastText = text2
  } else if (type1 === 'forecast' && type2 === 'comparison') {
    comparisonText = text2
    comparisonFilename = file2.name
    forecastText = text1
  } else {
    throw new Error(
      'Impossible de reconnaître les fichiers. Il faut le fichier des chiffres du jour (Comparison By Date) et celui des prévisions (Forecast By Date Range).',
    )
  }

  // Extraire la date du rapport
  const reportDate = extractReportDate(comparisonFilename)

  // Parser les CSV
  const comparison = parseComparison(comparisonText)
  const forecastRows = parseForecast(
    forecastText,
    reportDate.month,
    reportDate.year,
  )

  const alerts: Alert[] = []

  // Calculer les KPI
  const realiseJour = computeRealiseJour(comparison)
  const realiseMTD = computeRealiseMTD(comparison, reportDate.dayOfMonth)
  const projeteMois = computeProjeteMois(forecastRows, reportDate.daysInMonth)

  // Fetch budget
  const { data: budget, error: budgetError } = await supabase
    .from('budget')
    .select('*')
    .eq('year', reportDate.year)
    .eq('month', reportDate.month)
    .single()

  if (budgetError || !budget) {
    throw new Error(
      `Aucun objectif n'est défini pour ${MONTHS[reportDate.month]} ${reportDate.year}. Ajoute-le dans la gestion budgétaire avant d'importer.`,
    )
  }

  // Écart
  const ecart = computeEcart(projeteMois, budget)

  // Contrôles de cohérence — réalisé. Une impossibilité PHYSIQUE bloque l'import
  // (sinon un rapport faux s'écrirait puis s'afficherait quand même en « réussi »).
  const coherenceAlerts = validateCoherence(realiseJour)
  alerts.push(...coherenceAlerts)
  const coherenceErrors = coherenceAlerts.filter((a) => a.type === 'error')
  if (coherenceErrors.length > 0) {
    throw new Error(
      `Ce rapport ne peut pas être enregistré :\n${coherenceErrors.map((a) => `• ${a.message}`).join('\n')}`,
    )
  }

  // Contrôles de cohérence — forecast. Référence HT = ADR réalisé MTD, pris
  // directement du Comparison qu'on importe (le plus frais, déjà en mémoire) : un
  // forecast resté en TTC ressort ~10 % au-dessus de ce réalisé. `null` si trop peu de jours
  // réalisés (début de mois) → pas de détection (cf. validateForecast).
  const ref = buildTvaRefFrom(
    realiseMTD.roomRevenue,
    realiseMTD.nuitees,
    reportDate.dayOfMonth,
  )
  const forecastAlerts = validateForecast(
    forecastRows,
    reportDate.daysInMonth,
    ref,
  )
  const blockingErrors = forecastAlerts.filter((a) => a.type === 'error')
  if (blockingErrors.length > 0) {
    throw new Error(
      `Ces prévisions ne peuvent pas être enregistrées :\n${blockingErrors.map((a) => `• ${a.message}`).join('\n')}`,
    )
  }
  alerts.push(...forecastAlerts)

  // Formater la date en YYYY-MM-DD
  const dateStr = `${reportDate.year}-${String(reportDate.month).padStart(2, '0')}-${String(reportDate.dayOfMonth).padStart(2, '0')}`

  // Avant l'upsert du rapport : une alerte éventuelle est ainsi persistée avec lui.
  await saveComparisonMetrics(comparisonText, dateStr, alerts)

  // UPSERT daily_report
  const reportData = {
    date: dateStr,
    month: reportDate.month,
    year: reportDate.year,
    day_of_month: reportDate.dayOfMonth,
    days_in_month: reportDate.daysInMonth,
    rj_nuitees: realiseJour.nuitees,
    rj_to: realiseJour.to,
    rj_pm: realiseJour.pm,
    rj_revpar: realiseJour.revpar,
    rj_room_revenue: realiseJour.roomRevenue,
    rmtd_nuitees: realiseMTD.nuitees,
    rmtd_to: realiseMTD.to,
    rmtd_pm: realiseMTD.pm,
    rmtd_revpar: realiseMTD.revpar,
    rmtd_room_revenue: realiseMTD.roomRevenue,
    pm_nuitees: projeteMois.nuitees,
    pm_to: projeteMois.to,
    pm_pm: projeteMois.pm,
    pm_revpar: projeteMois.revpar,
    pm_room_revenue: projeteMois.roomRevenue,
    imported_by: userId,
    alerts,
  }

  const { error: upsertError } = await supabase
    .from('daily_reports')
    .upsert(reportData, { onConflict: 'date' })

  if (upsertError) {
    log.error('repjour', 'Sauvegarde du rapport échouée :', upsertError.message)
    throw new Error(
      "Le rapport n'a pas pu être enregistré. Réessaie dans un instant.",
    )
  }

  // UPSERT forecast_days — `imported_at` rafraîchi (voir importForecastDays).
  const forecastImportedAt = new Date().toISOString()
  const forecastData = forecastRows.map((r) => ({
    date: r.date,
    month: r.month,
    year: r.year,
    occ: r.occ,
    rev_ht: r.revHT,
    adr_ht: r.occ > 0 ? r.revHT / r.occ : 0,
    occ_percent: (r.occ / TOTAL_ROOMS) * 100,
    imported_at: forecastImportedAt,
  }))

  if (forecastData.length > 0) {
    const { error: forecastError } = await supabase
      .from('forecast_days')
      .upsert(forecastData, { onConflict: 'date' })

    if (forecastError) {
      log.error(
        'repjour',
        'Sauvegarde des prévisions échouée :',
        forecastError.message,
      )
      alerts.push({
        type: 'warning',
        message:
          "Les prévisions n'ont pas pu être enregistrées, mais ton rapport du jour est bien sauvegardé.",
      })
    }
  }

  // Pas d'archivage des CSV ici non plus — voir le commentaire du premier site
  // d'import (décision du 2026-07-21).

  return {
    success: true,
    reportDate,
    realiseJour,
    realiseMTD,
    projeteMois,
    budget,
    ecart,
    alerts,
  }
}
