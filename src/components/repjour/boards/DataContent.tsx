import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import {
  fetchUnifiedDays,
  updateReport,
  updateForecast,
  deleteDayData,
  deleteMonthData,
  type UnifiedDayRowMois,
} from '#/lib/repjour/services/data.ts'
import { SkeletonTable } from '#/components/shared/skeleton/SkeletonTable.tsx'
import { fmt } from '#/lib/repjour/format.ts'
import { MONTHS_LABELS } from '#/lib/repjour/constants.ts'
import type { DailyReport } from '#/lib/repjour/types.ts'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Button } from '#/components/ui/button.tsx'
import { repjourKeys } from '#/lib/repjour/keys.ts'

/*
 * Onglet « Données » de la gestion — porté de la source DataPage (DataContent).
 *
 * Édition jour par jour du mois : le tableau liste tous les jours (rapport
 * réalisé + prévision), et un clic ouvre une modale d'édition (shadcn Dialog)
 * qui met à jour `daily_reports` / `forecast_days`. Les suppressions
 * (deleteDayData pour un jour, deleteMonthData pour le mois entier) et l'édition
 * sont gardées par la prop `readOnly` — seul l'admin les voit, les autres rôles
 * consultent en lecture seule (cf. GestionBoard : readOnly = role !== 'admin').
 *
 * Restylé du thème CLAIR source vers le thème DARK du Back Office (tokens shadcn) :
 *   bg-white → bg-card, text-text → text-foreground, text-secondary →
 *   text-muted-foreground, primary (Réalisé) → text-primary, accent (Forecast) →
 *   text-cyan-400 (~--chart-2), success → emerald, error → destructive
 *   (cf. mapping en tête de styles/repjour.css).
 */

type ForecastUpdates = {
  occ: number
  rev_ht: number
  adr_ht: number
  occ_percent: number
}

// ── Modale d'édition d'un jour ──
function DayModal({
  row,
  onClose,
  onSave,
  onDelete,
}: {
  row: UnifiedDayRowMois
  onClose: () => void
  onSave: (
    reportUpdates: Partial<DailyReport> | null,
    forecastUpdates: ForecastUpdates | null,
  ) => void
  onDelete: () => void
}) {
  const r = row.report
  const f = row.forecast

  const [reportForm, setReportForm] = useState({
    rj_nuitees: r?.rj_nuitees ?? 0,
    rj_to: r?.rj_to ?? 0,
    rj_pm: r?.rj_pm ?? 0,
    rj_revpar: r?.rj_revpar ?? 0,
    rj_room_revenue: r?.rj_room_revenue ?? 0,
    rmtd_nuitees: r?.rmtd_nuitees ?? 0,
    rmtd_to: r?.rmtd_to ?? 0,
    rmtd_pm: r?.rmtd_pm ?? 0,
    rmtd_revpar: r?.rmtd_revpar ?? 0,
    rmtd_room_revenue: r?.rmtd_room_revenue ?? 0,
    pm_nuitees: r?.pm_nuitees ?? 0,
    pm_to: r?.pm_to ?? 0,
    pm_pm: r?.pm_pm ?? 0,
    pm_revpar: r?.pm_revpar ?? 0,
    pm_room_revenue: r?.pm_room_revenue ?? 0,
  })

  const [forecastForm, setForecastForm] = useState<ForecastUpdates>({
    occ: f?.occ ?? 0,
    rev_ht: f?.rev_ht ?? 0,
    adr_ht: f?.adr_ht ?? 0,
    occ_percent: f?.occ_percent ?? 0,
  })

  const reportSections = [
    {
      label: 'Réalisé Jour',
      fields: [
        { key: 'rj_nuitees', label: 'Nuitées' },
        { key: 'rj_to', label: 'TO %', step: '0.01' },
        { key: 'rj_pm', label: 'Prix moyen', step: '0.01' },
        { key: 'rj_revpar', label: 'RevPAR', step: '0.01' },
        { key: 'rj_room_revenue', label: 'CA', step: '0.01' },
      ],
    },
    {
      label: 'Réalisé Cumul Mois',
      fields: [
        { key: 'rmtd_nuitees', label: 'Nuitées' },
        { key: 'rmtd_to', label: 'TO %', step: '0.01' },
        { key: 'rmtd_pm', label: 'Prix moyen', step: '0.01' },
        { key: 'rmtd_revpar', label: 'RevPAR', step: '0.01' },
        { key: 'rmtd_room_revenue', label: 'CA', step: '0.01' },
      ],
    },
    {
      label: 'Projeté Mois',
      fields: [
        { key: 'pm_nuitees', label: 'Nuitées' },
        { key: 'pm_to', label: 'TO %', step: '0.01' },
        { key: 'pm_pm', label: 'Prix moyen', step: '0.01' },
        { key: 'pm_revpar', label: 'RevPAR', step: '0.01' },
        { key: 'pm_room_revenue', label: 'CA', step: '0.01' },
      ],
    },
  ]

  const forecastFields = [
    { key: 'occ', label: 'Nuitées' },
    { key: 'rev_ht', label: 'Rev HT', step: '0.01' },
    { key: 'adr_ht', label: 'ADR HT', step: '0.01' },
    { key: 'occ_percent', label: 'Occ %', step: '0.01' },
  ]

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose()
      }}
    >
      <DialogContent className="max-h-[90vh] gap-5 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Modifier — {fmt.dateFr(row.date)}</DialogTitle>
        </DialogHeader>

        {/* RAPPORT */}
        <div className="space-y-3">
          <h3 className="border-b border-primary/20 pb-1 text-sm font-semibold text-primary">
            Rapport (Comparison By Date)
          </h3>
          {reportSections.map((s) => (
            <div key={s.label}>
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                {s.label}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {s.fields.map(({ key, label, step }) => (
                  <div key={key}>
                    <label className="mb-0.5 block text-xs text-muted-foreground">
                      {label}
                    </label>
                    <Input
                      type="number"
                      step={step || '1'}
                      value={(reportForm as Record<string, number>)[key] || ''}
                      placeholder="0"
                      onChange={(e) =>
                        setReportForm({
                          ...reportForm,
                          [key]: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-8 text-right text-sm tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* FORECAST */}
        <div className="space-y-3">
          <h3 className="border-b border-cyan-400/20 pb-1 text-sm font-semibold text-cyan-400">
            Prévision (Forecast By Date Range)
          </h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {forecastFields.map(({ key, label, step }) => (
              <div key={key}>
                <label className="mb-0.5 block text-xs text-muted-foreground">
                  {label}
                </label>
                <Input
                  type="number"
                  step={step || '1'}
                  value={(forecastForm as Record<string, number>)[key] || ''}
                  placeholder="0"
                  onChange={(e) =>
                    setForecastForm({
                      ...forecastForm,
                      [key]: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="h-8 text-right text-sm tabular-nums"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Actions */}
        <DialogFooter className="items-center justify-between border-t border-border pt-4 sm:justify-between">
          <button
            onClick={onDelete}
            className="text-sm font-medium text-destructive/70 transition-colors hover:text-destructive"
          >
            Supprimer cette date
          </button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Annuler
            </Button>
            <Button onClick={() => onSave(reportForm, forecastForm)}>
              Enregistrer
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Contenu de l'onglet Données ──
export function DataContent({ readOnly = false }: { readOnly?: boolean }) {
  const now = new Date()
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [year, setYear] = useState(now.getFullYear())
  const [message, setMessage] = useState('')
  const [selectedRow, setSelectedRow] = useState<UnifiedDayRowMois | null>(null)
  const queryClient = useQueryClient()
  const cleMois = repjourKeys.donneesMois(year, month)

  // Le mois est lu une fois (puis mis en cache) et n'est PLUS relu après une
  // écriture : `patchJour` met à jour le cache avec ce qui a été écrit.
  const donneesQ = useQuery({
    queryKey: cleMois,
    queryFn: () => fetchUnifiedDays({ year, month }),
  })
  const allRows = donneesQ.data ?? []
  const loading = donneesQ.isPending

  useEffect(() => {
    if (donneesQ.error) {
      setMessage(
        'Erreur : ' +
          (donneesQ.error instanceof Error
            ? donneesQ.error.message
            : 'inconnue'),
      )
    }
  }, [donneesQ.error])

  /** Met à jour localement les lignes d'un jour du mois affiché. */
  const patchJour = (
    date: string,
    f: (r: UnifiedDayRowMois) => Partial<UnifiedDayRowMois>,
  ) => {
    queryClient.setQueryData<UnifiedDayRowMois[]>(cleMois, (rows) =>
      rows?.map((r) => (r.date === date ? { ...r, ...f(r) } : r)),
    )
  }

  // Après une écriture (même partielle, même en échec : une première table a
  // pu être écrite), les AUTRES vues RepJour (tableau de bord, analytiques,
  // budget) relisent la base. Ce mois-ci est déjà à jour (`patchJour`).
  const invaliderRepjour = () => {
    void queryClient.invalidateQueries({
      queryKey: repjourKeys.all,
      predicate: (q) => q.queryKey[1] !== 'donnees-mois',
    })
  }

  const daysWithData = allRows.filter((r) => r.report || r.forecast).length

  const handleSave = async (
    reportUpdates: Partial<DailyReport> | null,
    forecastUpdates: ForecastUpdates | null,
  ) => {
    try {
      // Les lignes rendues par la base (arrondis compris) remplacent celles
      // du cache : aucune relecture du mois.
      const rapport =
        reportUpdates && selectedRow?.report
          ? await updateReport(selectedRow.report.id, reportUpdates)
          : undefined
      const prevision =
        forecastUpdates && selectedRow?.forecast
          ? await updateForecast(selectedRow.forecast.id, forecastUpdates)
          : undefined
      if (selectedRow) {
        patchJour(selectedRow.date, (r) => ({
          report: rapport ?? r.report,
          forecast: prevision ?? r.forecast,
        }))
      }
      setSelectedRow(null)
      setMessage('Données mises à jour')
    } catch (err) {
      setMessage(
        'Erreur : ' + (err instanceof Error ? err.message : 'inconnue'),
      )
    } finally {
      invaliderRepjour()
    }
  }

  const handleDeleteDay = async () => {
    if (!selectedRow) return
    if (
      !confirm(
        `Supprimer toutes les données du ${fmt.dateFr(selectedRow.date)} ?`,
      )
    )
      return
    try {
      await deleteDayData(selectedRow.date)
      const label = fmt.dateFr(selectedRow.date)
      patchJour(selectedRow.date, () => ({ report: null, forecast: null }))
      setSelectedRow(null)
      setMessage(`Données du ${label} supprimées`)
    } catch (err) {
      setMessage(
        'Erreur : ' + (err instanceof Error ? err.message : 'inconnue'),
      )
    } finally {
      invaliderRepjour()
    }
  }

  const cell = (v: number | undefined | null, fn: (n: number) => string) =>
    v != null ? (
      <span className="tabular-nums">{fn(v)}</span>
    ) : (
      <span className="text-muted-foreground/40">—</span>
    )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-foreground">Données importées</h2>
        <div className="flex items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            aria-label="Choisir un mois"
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
          >
            {MONTHS_LABELS.map((m, i) => (
              <option key={i + 1} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            aria-label="Choisir une année"
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
          >
            {[2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {message && (
        <div
          className={`rounded-lg px-4 py-3 text-sm ${
            message.includes('Erreur')
              ? 'bg-destructive/10 text-destructive'
              : 'bg-emerald-500/10 text-emerald-500'
          }`}
        >
          {message}
        </div>
      )}

      {loading ? (
        <SkeletonTable cols={8} rows={10} bounded={false} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr
                  className={`border-b border-border ${readOnly ? 'hidden sm:table-row' : ''}`}
                >
                  <th colSpan={2} className="bg-muted/50 px-3 py-2"></th>
                  <th
                    colSpan={4}
                    className="border-l border-r border-border bg-primary/5 px-2 py-2 text-center text-xs font-semibold text-primary"
                  >
                    Rapport (Réalisé)
                  </th>
                  <th
                    colSpan={3}
                    className="border-r border-border bg-cyan-400/5 px-2 py-2 text-center text-xs font-semibold text-cyan-400"
                  >
                    Prévision (Forecast)
                  </th>
                </tr>
                <tr className="border-b border-border bg-muted/50">
                  <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground">
                    Date
                  </th>
                  <th
                    className={`w-10 px-2 py-1.5 text-left text-xs font-medium text-muted-foreground ${readOnly ? 'hidden sm:table-cell' : ''}`}
                  >
                    Jour
                  </th>
                  <th className="border-l border-border px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">
                    <span className={readOnly ? 'hidden sm:inline' : ''}>
                      Nuitées
                    </span>
                    {readOnly && <span className="sm:hidden">Nuit.</span>}
                  </th>
                  <th className="px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">
                    TO
                  </th>
                  <th
                    className={`px-2 py-1.5 text-right text-xs font-medium text-muted-foreground ${readOnly ? 'hidden sm:table-cell' : ''}`}
                  >
                    PM
                  </th>
                  <th className="border-r border-border px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">
                    CA
                  </th>
                  <th className="px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">
                    <span className={readOnly ? 'hidden sm:inline' : ''}>
                      Nuitées
                    </span>
                    {readOnly && <span className="sm:hidden">Nuit.</span>}
                  </th>
                  <th className="px-2 py-1.5 text-right text-xs font-medium text-muted-foreground">
                    <span className={readOnly ? 'hidden sm:inline' : ''}>
                      Rev HT
                    </span>
                    {readOnly && <span className="sm:hidden">Rev</span>}
                  </th>
                  <th
                    className={`border-r border-border px-2 py-1.5 text-right text-xs font-medium text-muted-foreground ${readOnly ? 'hidden sm:table-cell' : ''}`}
                  >
                    ADR
                  </th>
                </tr>
              </thead>
              <tbody>
                {allRows.map((row) => {
                  const r = row.report
                  const f = row.forecast
                  const hasData = !!r || !!f
                  return (
                    <tr
                      key={row.date}
                      onClick={() =>
                        !readOnly && hasData && setSelectedRow(row)
                      }
                      className={`border-b border-border/50 transition-colors ${
                        hasData && !readOnly
                          ? 'cursor-pointer hover:bg-accent/40'
                          : hasData
                            ? ''
                            : 'bg-muted/20'
                      }`}
                    >
                      <td
                        className={`px-3 py-1.5 text-xs ${hasData ? 'font-medium text-foreground' : 'text-muted-foreground/60'}`}
                      >
                        {fmt.dateFr(row.date)}
                      </td>
                      <td
                        className={`px-2 py-1.5 text-xs capitalize ${hasData ? 'text-muted-foreground' : 'text-muted-foreground/60'} ${readOnly ? 'hidden sm:table-cell' : ''}`}
                      >
                        {fmt.dayName(row.date)}
                      </td>
                      <td className="border-l border-border/50 px-2 py-1.5 text-right text-xs">
                        {cell(r?.rj_nuitees, fmt.nuitees)}
                      </td>
                      <td className="px-2 py-1.5 text-right text-xs">
                        {cell(r?.rj_to, fmt.pct)}
                      </td>
                      <td
                        className={`px-2 py-1.5 text-right text-xs ${readOnly ? 'hidden sm:table-cell' : ''}`}
                      >
                        {cell(r?.rj_pm, fmt.eur)}
                      </td>
                      <td className="border-r border-border/50 px-2 py-1.5 text-right text-xs">
                        {cell(r?.rj_room_revenue, fmt.eurInt)}
                      </td>
                      <td className="px-2 py-1.5 text-right text-xs">
                        {cell(f?.occ, fmt.nuitees)}
                      </td>
                      <td className="px-2 py-1.5 text-right text-xs">
                        {cell(f?.rev_ht, fmt.eurInt)}
                      </td>
                      <td
                        className={`border-r border-border/50 px-2 py-1.5 text-right text-xs ${readOnly ? 'hidden sm:table-cell' : ''}`}
                      >
                        {cell(f?.adr_ht, fmt.eur)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!readOnly && daysWithData > 0 && (
        <button
          onClick={async () => {
            const monthName = MONTHS_LABELS[month - 1]
            if (
              !confirm(
                `Supprimer toutes les données de ${monthName} ${year} (rapports + forecasts) ? Cette action est irréversible.`,
              )
            )
              return
            try {
              await deleteMonthData(year, month)
              setMessage(`Données de ${monthName} ${year} supprimées`)
              queryClient.setQueryData<UnifiedDayRowMois[]>(cleMois, (rows) =>
                rows?.map((r) => ({ ...r, report: null, forecast: null })),
              )
            } catch (err) {
              setMessage(
                'Erreur : ' + (err instanceof Error ? err.message : 'inconnue'),
              )
            } finally {
              invaliderRepjour()
            }
          }}
          className="text-sm font-medium text-destructive/70 transition-colors hover:text-destructive"
        >
          Tout supprimer — {MONTHS_LABELS[month - 1]} {year}
        </button>
      )}

      {selectedRow && (
        <DayModal
          key={selectedRow.date}
          row={selectedRow}
          onClose={() => setSelectedRow(null)}
          onSave={handleSave}
          onDelete={handleDeleteDay}
        />
      )}
    </div>
  )
}
