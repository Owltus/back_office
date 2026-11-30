import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'

import {
  AnalytiqueShell,
  ToolbarCell,
} from '#/components/analytique/AnalytiqueShell.tsx'
import { AnalytiqueTable } from '#/components/analytique/AnalytiqueTable.tsx'
import { AnalytiqueCharts } from '#/components/analytique/AnalytiqueCharts.tsx'
import { useYearNav } from '#/components/analytique/YearNav.tsx'
import { useAnnualYear } from '#/components/analytique/useAnnualYear.ts'
import { subText } from '#/components/analytique/AnalytiqueCards.tsx'
import { KpiLineChart } from '#/components/analytique/KpiLineChart.tsx'
import { StepNav } from '#/components/shared/StepNav.tsx'
import {
  CaisseAnalytiqueCards,
  chargementAnalytiqueCaisse,
  CaisseStatCells,
  CaisseStatsHead,
} from '#/components/caisse/CaisseAnalytiqueParts.tsx'
import {
  fetchCautionsPeriode,
  fetchSheetYears,
  fetchSheetsAnnee,
} from '#/lib/caisse/service.ts'
import { aggregateCaisseMonthly, summarize } from '#/lib/caisse/analytics.ts'
import { fmtEurCent } from '#/lib/caisse/format.ts'
import { MONTHS_LABELS, MONTHS_SHORT } from '#/lib/repjour/constants.ts'
import { caisseKeys } from '#/lib/caisse/keys.ts'

/*
 * Vue analytique Caisse — gabarit calqué sur pdj/PdjAnalytiqueBoard.
 *
 * Charge en LECTURE les feuilles CLÔTURÉES de l'année sélectionnée (fetchSheetsAnnee)
 * et la liste des années (fetchSheetYears), puis agrège l'année par mois
 * (aggregateCaisseMonthly). Rend : cartes de synthèse annuelle, tableau mois par
 * mois et un graphique (total encaissé). Aucune écriture Supabase —
 * uniquement des `select`. Ouverte à tous les rôles connectés en lecture (garde
 * `ProtectedRoute` sur la route).
 */

const currentYear = new Date().getFullYear()

export function CaisseAnalytiqueBoard() {
  const navigate = useNavigate()

  // Années ayant une feuille : une colonne lue, en parallèle des feuilles de
  // l'année affichée (la liste n'a pas besoin d'attendre les montants).
  const { data: anneesAvecFeuilles = [] } = useQuery({
    queryKey: caisseKeys.analyticsYears(),
    queryFn: fetchSheetYears,
    staleTime: 10 * 60_000,
  })
  const years = useMemo(
    () =>
      [...new Set([...anneesAvecFeuilles, currentYear])].sort((a, b) => a - b),
    [anneesAvecFeuilles],
  )

  // Année sélectionnée + recalage si absente de la liste (hook partagé).
  const { year, setYear } = useAnnualYear(years, currentYear)

  // Feuilles CLÔTURÉES de l'année affichée seulement (plage de dates). Clé par
  // année : la vue mensuelle de la même année la partage.
  const { data: sheets = [], isPending: loading } = useQuery({
    queryKey: caisseKeys.analytics(year),
    queryFn: () => fetchSheetsAnnee(year),
    // Fraîcheur allongée le 2026-09-20 : une feuille clôturée ne bouge plus.
    staleTime: 10 * 60_000,
  })
  // Cautions utiles à l'année (même clé que le board /caisse pour la période
  // exacte : ici, la plage annuelle) : le fond effectif évalué pour chaque
  // feuille (hasAnomaly) doit refléter la correction rétroactive (D4).
  const { data: cautions = [], isPending: cautionsPending } = useQuery({
    queryKey: caisseKeys.cautions(`${year}-01-01`, `${year}-12-31`),
    queryFn: () => fetchCautionsPeriode(`${year}-01-01`, `${year}-12-31`),
  })
  // Navigation d'année, extraite du composant `YearNav` (au lieu de le poser
  // tel quel en `actions`) : `mobileToolbar` a besoin des mêmes goPrev/goNext
  // pour ses propres cellules, comme sur RaproAnalytiqueBoard.
  const { goPrev, goNext, prevDisabled, nextDisabled } = useYearNav({
    year,
    setYear,
    years,
    currentYear,
  })

  const months = useMemo(
    () => aggregateCaisseMonthly(sheets, year, cautions),
    [sheets, year, cautions],
  )

  const summary = useMemo(() => summarize(months), [months])

  const chartData = useMemo(
    () =>
      months.map((m) => ({
        mois: MONTHS_SHORT[m.month - 1],
        encaisse: m.sheets > 0 ? m.encaisse : null,
      })),
    [months],
  )

  // En-tête d'infobulle du graphe : « Fév » → « Février 2026 ».
  const monthTooltipLabel = (label: string) => {
    const i = MONTHS_SHORT.indexOf(label)
    return i >= 0 ? `${MONTHS_LABELS[i]} ${year}` : label
  }

  // 2e info de la carte Total encaissé : moyenne par mois encaissé.
  const activeMonths = months.filter((m) => m.sheets > 0).length
  const totalSub =
    activeMonths > 0
      ? subText(`moy. ${fmtEurCent(summary.encaisse / activeMonths)} / mois`)
      : undefined

  return (
    <AnalytiqueShell
      title="Analytique"
      mobileIdentity={`Analytique ${year}`}
      actions={
        // enlargeOnNarrow={false} : ce groupe n'est JAMAIS montré sur écran
        // tactile (barre basse dédiée dès qu'un doigt est détecté, cf.
        // mobileToolbar plus bas) — l'agrandir à un simple rétrécissement de
        // fenêtre désaccorderait sa taille de celle du bouton Imprimer voisin,
        // resté fixe.
        <StepNav
          onPrev={goPrev}
          onNext={goNext}
          prevLabel="Année précédente"
          nextLabel="Année suivante"
          prevDisabled={prevDisabled}
          nextDisabled={nextDisabled}
          enlargeOnNarrow={false}
        >
          <span className="inline-flex h-8 items-center justify-center border bg-background px-3 text-sm font-medium tabular-nums shadow-xs dark:border-input dark:bg-input/30">
            {year}
          </span>
        </StepNav>
      }
      mobileToolbar={(printCell) => (
        <>
          <ToolbarCell
            icon={<ChevronLeft className="size-5" />}
            label="Préc."
            ariaLabel="Année précédente"
            onClick={goPrev}
            disabled={prevDisabled}
            bordered={false}
          />
          <ToolbarCell
            icon={<ArrowLeft className="size-5" />}
            label="Retour"
            ariaLabel="Retour à la caisse"
            onClick={() => navigate({ to: '/caisse' })}
          />
          {printCell}
          <ToolbarCell
            icon={<ChevronRight className="size-5" />}
            label="Suiv."
            ariaLabel="Année suivante"
            onClick={goNext}
            disabled={nextDisabled}
          />
        </>
      )}
      loading={chargementAnalytiqueCaisse({
        feuillesEnCours: loading,
        cautionsEnCours: cautionsPending,
      })}
      skeleton={{ cols: 6, charts: 1, rows: 12 }}
      printTitle={`Caisse · ${year}`}
    >
      {/* Synthèse annuelle — cartes partagées avec le détail mensuel. */}
      <CaisseAnalytiqueCards summary={summary} totalSub={totalSub} />

      {/* Tableau mois par mois */}
      <AnalytiqueTable head={<CaisseStatsHead firstLabel="Mois" />}>
        <tbody>
          {months.map((m) => {
            const hasData = m.sheets > 0
            return (
              <tr
                key={m.month}
                onClick={() =>
                  navigate({
                    to: '/caisse/analytique/$year/$month',
                    params: {
                      year: String(year),
                      month: String(m.month),
                    },
                  })
                }
                className={`cursor-pointer border-b border-border/50 transition-colors hover:bg-accent/40 ${
                  hasData ? '' : 'bg-muted/20'
                }`}
              >
                <td
                  className={`whitespace-nowrap px-3 py-2 text-xs font-medium ${
                    hasData ? 'text-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {MONTHS_SHORT[m.month - 1]}
                </td>
                <CaisseStatCells stats={hasData ? m : undefined} />
              </tr>
            )
          })}
        </tbody>
      </AnalytiqueTable>

      {/* Graphique unique, pleine largeur */}
      <AnalytiqueCharts cols={1}>
        <KpiLineChart
          title="Total encaissé par mois"
          data={chartData}
          xKey="mois"
          realKey="encaisse"
          realName="Encaissé"
          yTickFormatter={(v) =>
            v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
          }
          tooltipFormatter={fmtEurCent}
          labelFormatter={monthTooltipLabel}
        />
      </AnalytiqueCharts>
    </AnalytiqueShell>
  )
}
