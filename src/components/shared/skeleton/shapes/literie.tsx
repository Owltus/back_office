import { Skeleton } from '#/components/ui/skeleton.tsx'
import {
  CALE_LIGNE,
  CHAMBRES_PAR_ETAGE,
} from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * `/literie` — literie anti-allergène.
 *
 * ⚠ ENTIÈREMENT RÉÉCRITE le 2026-09-24. La version précédente dessinait quatre
 * cartes de stock et un tableau de huit lignes : **aucun des deux n'existe sur
 * cette page**. Le suivi de stock a été retiré du board, et le contenu réel est
 * une grille `literie-floors` de six cartes d'étage portant les 80 pastilles de
 * chambre, une légende, puis le planning des lits bébé ENTIER — plusieurs
 * centaines de pixels qui n'étaient pas modélisés du tout.
 *
 * Le planning des lits bébé est dimensionné comme le sien propre :
 * `HEADER_H + max(4, lits) × ROW_H`, soit 44 + 4 × 44 = 220 px au plancher.
 */
const BABYCOT_HEADER_H = 44

const BABYCOT_ROW_H = 44

const BABYCOT_LABEL_W = 48

const BABYCOT_LITS_PLANCHER = 4

/**
 * Planning des lits bébé, dans sa forme CHARGÉE (carte `rounded-2xl`, colonne
 * « Lit » de LABEL_W, en-tête HEADER_H, lignes ROW_H), pour ne pas la montrer
 * autrement que le board la montre une fois ses données arrivées. Constantes
 * recopiées de `BabyCotBoard.tsx` (LABEL_W 48, HEADER_H 44, ROW_H 44).
 */
export function FormeLiterieFidele({
  lits = BABYCOT_LITS_PLANCHER,
  grilleSeule = false,
}: {
  lits?: number
  grilleSeule?: boolean
}) {
  // Zone de grille seule : le board garde sa colonne « Lit » et sa carte.
  const zoneGrille = (
    <div className="min-w-0 flex-1 overflow-hidden" aria-hidden="true">
      <div
        className="p-3"
        style={{ height: BABYCOT_HEADER_H + lits * BABYCOT_ROW_H }}
      >
        <Skeleton className="h-full rounded-xl" />
      </div>
    </div>
  )
  if (grilleSeule) return zoneGrille
  return (
    <div
      className="flex overflow-hidden rounded-2xl border border-border bg-card"
      aria-hidden="true"
    >
      <div
        className="shrink-0 border-r border-border"
        style={{ width: BABYCOT_LABEL_W }}
      >
        <div
          className="flex items-center justify-center border-b border-border"
          style={{ height: BABYCOT_HEADER_H }}
        >
          <Skeleton className="h-3 w-6" />
        </div>
        {Array.from({ length: lits }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-center border-t border-border"
            style={{ height: BABYCOT_ROW_H }}
          >
            <Skeleton className="h-3.5 w-6" />
          </div>
        ))}
      </div>
      {zoneGrille}
    </div>
  )
}

export function FormeLiterie() {
  return (
    <>
      <div className="literie-floors" aria-hidden="true">
        {CHAMBRES_PAR_ETAGE.map((nb, i) => (
          <div key={i} className="literie-floor">
            <div className="literie-floor-head">
              <span className="literie-floor-title">
                <Skeleton className="inline-block h-3 w-12 align-middle" />
                {CALE_LIGNE}
              </span>
            </div>
            <div className="literie-rooms">
              {Array.from({ length: nb }).map((_, r) => (
                <span key={r} className="literie-room">
                  <Skeleton className="h-3 w-8" />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Légende (souris + plume/synthétique). */}
      <div
        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs"
        aria-hidden="true"
      >
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-40" />
      </div>

      {/* Planning des lits bébé : en-tête, grille, légende. */}
      <div className="flex min-w-0 flex-1 flex-col gap-4" aria-hidden="true">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-7 w-52" />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="h-8 w-24 rounded-md" />
          </div>
        </div>
        <FormeLiterieFidele />
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
          <Skeleton className="h-3 w-56" />
          <Skeleton className="h-3 w-28" />
        </div>
      </div>
    </>
  )
}
