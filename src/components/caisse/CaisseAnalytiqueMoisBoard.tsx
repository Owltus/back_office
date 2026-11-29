import { useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'

import {
  AnalytiqueShell,
  ToolbarCell,
} from '#/components/analytique/AnalytiqueShell.tsx'
import { AnalytiqueTable } from '#/components/analytique/AnalytiqueTable.tsx'
import { AnalytiqueCharts } from '#/components/analytique/AnalytiqueCharts.tsx'
import { AnalytiqueBackButton } from '#/components/analytique/AnalytiqueBackButton.tsx'
import { KpiLineChart } from '#/components/analytique/KpiLineChart.tsx'
import { subText } from '#/components/analytique/AnalytiqueCards.tsx'
import {
  CaisseAnalytiqueCards,
  chargementAnalytiqueCaisse,
  CaisseStatCells,
  CaisseStatsHead,
} from '#/components/caisse/CaisseAnalytiqueParts.tsx'
import { fetchAllCautions, fetchSheets } from '#/lib/caisse/service.ts'
import { aggregateCaisseDaily, summarize } from '#/lib/caisse/analytics.ts'
import { fmtEurCent } from '#/lib/caisse/format.ts'
import { DAY_NAMES, MONTHS_LABELS } from '#/lib/repjour/constants.ts'
import { caisseKeys } from '#/lib/caisse/keys.ts'

/*
 * Détail analytique Caisse d'un MOIS, jour par jour — gabarit calqué sur
 * repjour/AnalytiqueMoisBoard, alimenté par les feuilles de caisse (fetchSheets)
 * agrégées par jour (aggregateCaisseDaily). Rend : cartes de synthèse du mois,
 * tableau jour par jour et un graphique (encaissé). Aucune écriture
 * Supabase — uniquement des `select`. `year` / `month` viennent des params de
 * route ; retour à la vue annuelle par la flèche.
 */

const DAY_NAMES_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']

export function CaisseAnalytiqueMoisBoard({
  year,
  month,
}: {
  year: number
  month: number
}) {
  const mm = String(month).padStart(2, '0')
  const lastDay = new Date(year, month, 0).getDate()

  // MÊME clé que la vue annuelle (`['caisse','analytics']`) : les feuilles sont
  // lues une seule fois et partagées entre les deux vues (hit de cache instantané
  // au passage annuel → mois, et entre mois). L'agrégation par jour est un calcul
  // client négligeable, dérivé du cache.
  const { data: sheets = [], isPending: loading } = useQuery({
    queryKey: caisseKeys.analytics(),
    queryFn: fetchSheets,
    /*
     * ⚠ MÊME `staleTime` que la vue annuelle (`CaisseAnalytiqueBoard.tsx`) : en
     * TanStack Query v5 il est évalué PAR OBSERVATEUR, donc l'absence de
     * réglage ici ramenait la clé partagée à 60 s et périmait les 10 minutes
     * que l'annuel garde. Or `fetchSheets` lit TOUTE la table en pagination
     * séquentielle. Corrigé le 2026-09-23.
     *
     * Ces 10 minutes ne protègent de toute façon qu'entre deux actions de
     * saisie : `CaisseBoard.tsx:644` invalide `['caisse']` en entier à chaque
     * clôture, en succès comme en échec. C'est VOULU — les chiffres doivent
     * suivre la saisie — et ce n'est donc pas à corriger.
     */
    staleTime: 10 * 60_000,
  })
  // MÊME clé que le board /caisse et la vue annuelle (cache partagé) — voir
  // CaisseAnalytiqueBoard.tsx pour la raison (D4, correction rétroactive).
  const { data: cautions = [], isPending: cautionsPending } = useQuery({
    queryKey: caisseKeys.cautions(),
    queryFn: fetchAllCautions,
  })
  const days = useMemo(
    () => aggregateCaisseDaily(sheets, year, month, cautions),
    [sheets, year, month, cautions],
  )

  // Index par numéro de jour pour peupler un tableau plein mois (1..lastDay),
  // les jours sans feuille restant en tirets grisés.
  const byDay = useMemo(() => {
    const map = new Map<number, (typeof days)[number]>()
    for (const d of days) map.set(d.day, d)
    return map
  }, [days])

  const dayNums = useMemo(
    () => Array.from({ length: lastDay }, (_, i) => i + 1),
    [lastDay],
  )

  const summary = useMemo(() => summarize(days), [days])

  // Tous les jours du mois (1..lastDay), pas seulement ceux qui portent des
  // données : l'axe couvre le mois entier, les jours sans feuille sont des trous
  // (`null` + connectNulls=false), comme la vue annuelle affiche les 12 mois.
  const chartData = useMemo(
    () =>
      dayNums.map((day) => ({
        jour: day,
        encaisse: byDay.get(day)?.encaisse ?? null,
      })),
    [dayNums, byDay],
  )

  const monthLabel = MONTHS_LABELS[month - 1] || ''

  // En-tête d'infobulle du graphe : « 5 » → « Mardi 5 février ».
  const dayTooltipLabel = (label: string) => {
    const day = Number(label)
    if (!Number.isFinite(day) || day < 1) return label
    const wd = DAY_NAMES[new Date(year, month - 1, day).getDay()]
    return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${day} ${monthLabel.toLowerCase()}`
  }

  // 2e info de la carte Total encaissé : moyenne par jour de caisse.
  const totalSub =
    days.length > 0
      ? subText(`moy. ${fmtEurCent(summary.encaisse / days.length)} / jour`)
      : undefined

  const navigate = useNavigate()

  return (
    <AnalytiqueShell
      title={`${monthLabel} ${year}`}
      mobileIdentity={`Analytique ${monthLabel}`}
      actions={
        // enlargeOnNarrow={false} : ce bouton n'est JAMAIS montré sur écran
        // tactile (barre basse dédiée dès qu'un doigt est détecté, cf.
        // mobileToolbar plus bas) — l'agrandir à un simple rétrécissement de
        // fenêtre désaccorderait sa taille de celle du bouton Imprimer voisin,
        // resté fixe.
        <AnalytiqueBackButton to="/caisse/analytique" enlargeOnNarrow={false} />
      }
      mobileToolbar={(printCell) => (
        <>
          <ToolbarCell
            icon={<ArrowLeft className="size-5" />}
            label="Retour"
            ariaLabel="Retour à l'analytique"
            onClick={() => navigate({ to: '/caisse/analytique' })}
            bordered={false}
          />
          {printCell}
        </>
      )}
      loading={chargementAnalytiqueCaisse({
        feuillesEnCours: loading,
        cautionsEnCours: cautionsPending,
      })}
      skeleton={{
        cols: 6,
        charts: 1,
        rows: new Date(year, month, 0).getDate(),
      }}
      printTitle={`Caisse · ${monthLabel} ${year}`}
    >
      {/* Synthèse du mois — cartes partagées avec la vue annuelle. */}
      <CaisseAnalytiqueCards summary={summary} totalSub={totalSub} />

      {/* Tableau jour par jour */}
      <AnalytiqueTable head={<CaisseStatsHead firstLabel="Jour" />}>
        <tbody>
          {dayNums.map((day) => {
            const d = byDay.get(day)
            const hasData = !!d
            const dayName =
              DAY_NAMES_SHORT[new Date(year, month - 1, day).getDay()]
            const date = `${year}-${mm}-${String(day).padStart(2, '0')}`
            return (
              <tr
                key={day}
                onClick={() => navigate({ to: '/caisse', search: { date } })}
                className={`cursor-pointer border-b border-border/50 transition-colors hover:bg-accent/40 ${
                  hasData ? '' : 'bg-muted/20'
                }`}
              >
                <td
                  className={`whitespace-nowrap px-3 py-2 text-xs font-medium ${
                    hasData ? 'text-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {dayName} {day}
                </td>
                <CaisseStatCells stats={d} />
              </tr>
            )
          })}
        </tbody>
      </AnalytiqueTable>

      {/* Graphique unique, pleine largeur */}
      <AnalytiqueCharts cols={1}>
        <KpiLineChart
          title="Encaissé par jour"
          data={chartData}
          xKey="jour"
          realKey="encaisse"
          realName="Encaissé"
          realDotRadius={2}
          yTickFormatter={(v) =>
            v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
          }
          tooltipFormatter={fmtEurCent}
          labelFormatter={dayTooltipLabel}
        />
      </AnalytiqueCharts>
    </AnalytiqueShell>
  )
}
