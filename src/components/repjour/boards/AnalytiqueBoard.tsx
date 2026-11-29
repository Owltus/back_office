import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'

import { ForecastImportButton } from '#/components/repjour/ForecastImportButton.tsx'
import {
  RepjourAnalytiqueCards,
  RepjourStatCells,
  RepjourStatsHead,
} from '#/components/repjour/boards/RepjourAnalytiqueParts.tsx'
import { subText } from '#/components/analytique/AnalytiqueCards.tsx'
import {
  AnalytiqueShell,
  ToolbarCell,
} from '#/components/analytique/AnalytiqueShell.tsx'
import { AnalytiqueTable } from '#/components/analytique/AnalytiqueTable.tsx'
import { AnalytiqueCharts } from '#/components/analytique/AnalytiqueCharts.tsx'
import { AnalytiqueBackButton } from '#/components/analytique/AnalytiqueBackButton.tsx'
import { useYearNav } from '#/components/analytique/YearNav.tsx'
import { StepNav } from '#/components/shared/StepNav.tsx'
import { useAnnualYear } from '#/components/analytique/useAnnualYear.ts'
import { KpiLineChart } from '#/components/analytique/KpiLineChart.tsx'
import { fetchRepjourAnalytiqueAnnuelle } from '#/lib/repjour/services/daily.ts'
import {
  MONTHS_LABELS,
  MONTHS_SHORT,
  TOTAL_ROOMS,
} from '#/lib/repjour/constants.ts'
import { fmt } from '#/lib/repjour/format.ts'
import { repjourKeys } from '#/lib/repjour/keys.ts'

/*
 * Vue analytique annuelle — portée de la source AnalytiquePage.
 *
 * Charge en LECTURE (services/daily) l'agrégation mensuelle (réalisé / projeté /
 * forecast) + le budget de l'année, puis rend : cartes de synthèse annuelle,
 * tableau mois par mois (clic → détail du mois) et deux graphiques (CA/mois,
 * TO/mois).
 *
 * IMPORT FORECAST (admin) : un bouton à côté de l'impression permet de déposer un
 * CSV « Forecast By Date Range » couvrant une plage libre (plusieurs mois / l'année)
 * → upsert `forecast_days` via `ForecastImportButton` (parse/validation multi-mois
 * réutilisés, commit en masse `importForecastDays`). C'est la SEULE écriture de la
 * vue ; tout le reste est en lecture. Les non-admins n'ont pas le bouton mais lisent
 * la vue.
 */

const currentYear = new Date().getFullYear()

interface AnnualSummary {
  totalNuitees: number
  avgTO: number
  avgRevPAR: number
  totalRevenue: number
}

export function AnalytiqueBoard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  /* L'année RÉELLEMENT lue. Elle vaut l'année courante au premier rendu, puis
     l'année choisie dès que `useAnnualYear` a tranché — y compris après un
     recalage. Séparée de `year` pour que le `useQuery` puisse être déclaré
     AVANT le hook qui dépend de sa réponse : c'est ce qui casse la cascade. */
  const [yearDemande, setYearDemande] = useState(currentYear)

  /*
   * UNE lecture pour toute la page (2026-09-23), et elle casse la cascade.
   *
   * Avant : quatre allers-retours en DEUX vagues. Les années disponibles
   * étaient lues d'abord, elles alimentaient `useAnnualYear`, qui fixait
   * l'année, qui entrait dans la clé de la seconde requête. Pire, quand
   * l'année courante n'était pas dans la liste, un `useEffect` recalait
   * l'année et relançait TROIS requêtes en jetant les premières.
   *
   * Maintenant : la RPC rend les années DANS sa réponse. La première lecture
   * part sur l'année courante, et si elle doit être recalée, c'est une seconde
   * lecture — pas quatre.
   *
   * La clé reste sous `['repjour', …]` : les cinq
   * `invalidateQueries({ queryKey: ['repjour'] })` du tableau de bord et celle
   * de l'import Forecast (plus bas) continuent de l'attraper sans
   * modification.
   */
  const { data, isPending: loading } = useQuery({
    queryKey: repjourKeys.analytiqueAnnuelle(yearDemande),
    queryFn: () => fetchRepjourAnalytiqueAnnuelle(yearDemande),
  })

  /* Repli `[annéeCourante]` quand le budget est vide : conservé ICI, tel quel.
     Le déplacer dans la RPC changerait son contrat — `years = []` casse
     `useYearNav`, et ce n'est pas à une fonction SQL d'en décider. */
  const years = useMemo(() => {
    const yrs = data?.annees ?? []
    return yrs.length > 0 ? yrs : [currentYear]
  }, [data?.annees])

  // Année sélectionnée + recalage si absente de la liste (hook partagé).
  const { year, setYear } = useAnnualYear(years, currentYear)
  useEffect(() => {
    // Une seule lecture de plus quand l'année change (ou après un recalage),
    // là où l'ancien chemin en relançait trois.
    if (year !== yearDemande) setYearDemande(year)
  }, [year, yearDemande])

  // Agrégation annuelle + budget de l'année.
  //
  // `refetchOnMount: 'always'` a été RETIRÉ le 2026-09-20. Il annulait le
  // `staleTime` et relisait l'année entière à chaque ouverture, même deux
  // secondes après la précédente. Son intention — refléter un import récent —
  // est déjà servie : tout import appelle
  // `invalidateQueries({ queryKey: ['repjour'] })`, qui couvre cette clé
  // puisqu'elle en porte le préfixe. Une requête invalidée pendant qu'elle est
  // démontée est marquée périmée et se recharge au montage suivant : le
  // comportement observé est identique, sans le coût dans tous les autres cas.
  const analytics = data?.mois ?? []
  const budgets = data?.budgets ?? []

  // Mois PASSÉS ou EN COURS uniquement (on exclut les mois futurs — purement
  // prévisionnels — pour ne pas gonfler les cartes avec du forecast), et portant
  // des données. Alimente les CARTES ; le tableau, lui, affiche tous les mois.
  const coveredMonths = useMemo(() => {
    const cm = new Date().getMonth() + 1
    return analytics.filter(
      (m) =>
        m.daysWithData > 0 &&
        (year < currentYear || (year === currentYear && m.month <= cm)),
    )
  }, [analytics, year])

  const summary: AnnualSummary = useMemo(() => {
    const totalNuitees = coveredMonths.reduce((s, m) => s + m.nuitees, 0)
    const totalRevenue = coveredMonths.reduce((s, m) => s + m.revenue, 0)
    // TO et RevPAR annuels PONDÉRÉS par la capacité (80 ch. × jours des mois
    // couverts) — PAS une moyenne simple des taux mensuels (un mois de 28 j ne
    // pèse pas comme un mois de 31 j). = réalisé/projeté total ÷ capacité totale.
    const capacity =
      TOTAL_ROOMS *
      coveredMonths.reduce(
        (s, m) => s + new Date(year, m.month, 0).getDate(),
        0,
      )
    return {
      totalNuitees,
      totalRevenue,
      avgTO: capacity > 0 ? (totalNuitees / capacity) * 100 : 0,
      avgRevPAR: capacity > 0 ? totalRevenue / capacity : 0,
    }
  }, [coveredMonths, year])

  // Cadence mensuelle (2e info des cartes Nuitées / CA) : total rapporté aux mois
  // couverts. « moy. X / mois ».
  const activeMonths = coveredMonths.length
  const nuiteesSub =
    activeMonths > 0
      ? subText(
          `moy. ${fmt.nuitees(Math.round(summary.totalNuitees / activeMonths))} / mois`,
        )
      : undefined
  const caSub =
    activeMonths > 0
      ? subText(`moy. ${fmt.keur(summary.totalRevenue / activeMonths)} / mois`)
      : undefined

  const currentMonth = new Date().getMonth() + 1

  const budgetByMonth = useMemo(
    () => new Map(budgets.map((b) => [b.month, b])),
    [budgets],
  )

  const chartData = useMemo(() => {
    // Dernier mois réalisé/projeté (pas forecast) pour la jonction de courbes.
    let lastRealMonth = 0
    for (const m of analytics) {
      if (m.source === 'realise' || m.source === 'projete')
        lastRealMonth = m.month
    }

    return analytics.map((m) => {
      const b = budgetByMonth.get(m.month)
      const hasData = m.source !== 'vide'
      const isReal = m.source === 'realise' || m.source === 'projete'
      return {
        mois: MONTHS_SHORT[m.month - 1],
        revenueReal: isReal && hasData ? m.revenue : null,
        revenueProj:
          m.source === 'forecast' && hasData
            ? m.revenue
            : isReal && m.month === lastRealMonth
              ? m.revenue
              : null,
        budgetRevenue: b?.room_revenue ?? 0,
        toReal: isReal && hasData ? m.to : null,
        toProj:
          m.source === 'forecast' && hasData
            ? m.to
            : isReal && m.month === lastRealMonth
              ? m.to
              : null,
        budgetTO: b?.taux_occupation ?? 0,
      }
    })
  }, [analytics, budgetByMonth])

  // En-tête d'infobulle des graphes : « Fév » → « Février 2026 » (plus lisible au
  // survol que l'abréviation de l'axe).
  const monthTooltipLabel = (label: string) => {
    const i = MONTHS_SHORT.indexOf(label)
    return i >= 0 ? `${MONTHS_LABELS[i]} ${year}` : label
  }

  // Appelé DIRECTEMENT (pas `<YearNav>`) : le mobileToolbar a besoin des
  // callbacks bruts (goPrev/goNext/prevDisabled/nextDisabled) pour ses propres
  // cellules — `useYearNav` pose déjà `useStepNavKeys`, `<YearNav>` en
  // reposerait une seconde fois sur le même composant.
  const { goPrev, goNext, prevDisabled, nextDisabled } = useYearNav({
    year,
    setYear,
    years,
    currentYear,
  })

  return (
    <AnalytiqueShell
      title="Analytique"
      mobileIdentity={`Analytique ${year}`}
      actions={
        <>
          {/* Import Forecast (admin) accolé à l'impression : dépôt d'un CSV
              couvrant une plage libre (plusieurs mois / l'année) → upsert
              forecast_days. Invalide toutes les années pour refléter l'ajout. */}
          <ForecastImportButton
            onImported={() =>
              queryClient.invalidateQueries({
                queryKey: repjourKeys.yearAnalytics(),
              })
            }
          />
          {/* enlargeOnNarrow={false} sur les deux : ce groupe n'est JAMAIS
              montré sur écran tactile (barre basse dédiée dès qu'un doigt est
              détecté, cf. mobileToolbar ci-dessous) — l'agrandir à un simple
              rétrécissement de fenêtre désaccorderait sa taille de celle du
              bouton Imprimer/import voisin, resté fixe. */}
          <AnalytiqueBackButton
            to="/repjour"
            label="Retour au rapport"
            enlargeOnNarrow={false}
          />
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
        </>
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
            ariaLabel="Retour au rapport"
            onClick={() => navigate({ to: '/repjour' })}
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
      loading={loading}
      printTitle={`RepJour · ${year}`}
      skeleton={{ cols: 7, charts: 2, rows: 12 }}
    >
      {/* Synthèse annuelle — cartes partagées avec le détail mensuel : valeur =
          total (ou taux), 2e info = cadence « moy. X / mois ». */}
      <RepjourAnalytiqueCards
        summary={summary}
        coverage="mois en cours et passés"
        nuiteesSub={nuiteesSub}
        caSub={caSub}
      />

      {/* Tableau mois par mois — en-tête et cellules partagés avec le détail
          mensuel (colonnes strictement identiques, seule « Mois » diffère). */}
      <AnalytiqueTable head={<RepjourStatsHead firstLabel="Mois" />}>
        <tbody>
          {analytics.map((m) => {
            const b = budgetByMonth.get(m.month)
            const hasData = m.source !== 'vide'
            const isFuture =
              (year === currentYear && m.month > currentMonth) ||
              year > currentYear
            return (
              <tr
                key={m.month}
                onClick={() =>
                  navigate({
                    to: '/repjour/analytique/$year/$month',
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
                  <span className="hidden sm:inline">
                    {MONTHS_LABELS[m.month - 1]}
                  </span>
                  <span className="sm:hidden">{MONTHS_SHORT[m.month - 1]}</span>
                </td>
                <RepjourStatCells
                  nuitees={hasData ? m.nuitees : null}
                  to={hasData ? m.to : null}
                  pm={hasData ? m.pm : null}
                  revpar={hasData ? m.revpar : null}
                  ca={hasData ? m.revenue : null}
                  budget={b ? b.room_revenue : null}
                  ecart={hasData && b ? m.revenue - b.room_revenue : null}
                  future={isFuture}
                  overcapacity={m.hasOvercapacity}
                />
              </tr>
            )
          })}
        </tbody>
      </AnalytiqueTable>

      {/* Graphiques */}
      <AnalytiqueCharts>
        <KpiLineChart
          title="Chiffre d'affaires par mois"
          data={chartData}
          xKey="mois"
          realKey="revenueReal"
          projKey="revenueProj"
          budgetKey="budgetRevenue"
          projName="Projeté"
          yTickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
          tooltipFormatter={fmt.eurInt}
          labelFormatter={monthTooltipLabel}
        />
        <KpiLineChart
          title="Taux d'occupation par mois"
          data={chartData}
          xKey="mois"
          realKey="toReal"
          projKey="toProj"
          budgetKey="budgetTO"
          projName="Projeté"
          yDomain={[0, 100]}
          tooltipFormatter={fmt.pct}
          labelFormatter={monthTooltipLabel}
        />
      </AnalytiqueCharts>
    </AnalytiqueShell>
  )
}
