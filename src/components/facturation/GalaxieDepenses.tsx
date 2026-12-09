import { Suspense, lazy, useCallback, useRef, useState } from 'react'

import { GalaxieDepenses2D } from '#/components/facturation/GalaxieDepenses2D.tsx'
import type { VueGalaxieProps } from '#/components/facturation/galaxieVue.ts'
import {
  montantCourt,
  nbFactures,
} from '#/components/facturation/galaxieFormat.ts'
import { formatMontant } from '#/lib/facturation/montant.ts'
import { formatPart } from '#/lib/facturation/systemeDepenses.ts'

/*
 * Coquille de la galaxie des dépenses : choisit le rendu (three.js chargé à
 * la demande, ou le plan en Canvas 2D), bascule sur le plan si WebGL manque
 * ou se perd, et porte l'infobulle (positionnée par référence : aucun rendu
 * React tant que l'astre survolé ne change pas).
 *
 * ⚠ Ce module ne doit JAMAIS importer `three` : il est chargé avec la page.
 */
const GalaxieDepenses3D = lazy(() =>
  import('#/components/facturation/GalaxieDepenses.render.tsx').then((m) => ({
    default: m.GalaxieDepenses3D,
  })),
)

export type ModeGalaxie = '3d' | 'plan'

export interface GalaxieDepensesProps extends Omit<
  VueGalaxieProps,
  'onSurvol' | 'onEchec'
> {
  mode: ModeGalaxie
  /** Le rendu 3D est impossible (raison écrite pour l'utilisateur). */
  onEchec3D: (raison: string) => void
}

const ATTENTE = (
  <div className="flex h-full w-full items-center justify-center">
    <div className="size-40 animate-pulse rounded-full bg-white/5" />
  </div>
)

export function GalaxieDepenses({
  mode,
  onEchec3D,
  ...vue
}: GalaxieDepensesProps) {
  const [survol, setSurvol] = useState(-1)
  const bulle = useRef<HTMLDivElement>(null)
  const hote = useRef<HTMLDivElement>(null)

  const onSurvol = useCallback((i: number, x: number, y: number) => {
    setSurvol(i)
    const b = bulle.current
    const h = hote.current
    if (!b || !h || i < 0) return
    // À droite du pointeur, retournée près des bords.
    const l = b.offsetWidth
    const ht = b.offsetHeight
    const px = x + 16 + l > h.clientWidth ? x - 16 - l : x + 16
    const py = Math.min(Math.max(8, y - ht / 2), h.clientHeight - ht - 8)
    b.style.transform = `translate3d(${px}px,${py}px,0)`
  }, [])

  const onEchec = useCallback(
    (raison: string) =>
      onEchec3D(
        raison === 'contexte'
          ? 'Le rendu 3D s’est interrompu : vue en plan.'
          : 'Le rendu 3D n’est pas disponible sur ce poste : vue en plan.',
      ),
    [onEchec3D],
  )

  const a = survol >= 0 ? vue.systeme.astres[survol] : undefined
  const niveau =
    a?.niveau === 'compte'
      ? 'Compte comptable'
      : a?.niveau === 'code'
        ? 'Code analytique'
        : 'Fournisseur'

  return (
    <div
      ref={hote}
      className="absolute inset-0"
      onPointerLeave={() => setSurvol(-1)}
    >
      {mode === '3d' ? (
        <Suspense fallback={ATTENTE}>
          <GalaxieDepenses3D {...vue} onSurvol={onSurvol} onEchec={onEchec} />
        </Suspense>
      ) : (
        <GalaxieDepenses2D {...vue} onSurvol={onSurvol} />
      )}
      <div
        ref={bulle}
        role="tooltip"
        className={`pointer-events-none absolute top-0 left-0 z-20 max-w-64 rounded-lg border border-white/10 bg-[#0a0d1c]/95 px-3 py-2 shadow-xl transition-opacity duration-100 ${a ? 'opacity-100' : 'opacity-0'}`}
      >
        {a && (
          <>
            <p className="text-[10px] tracking-[0.18em] text-slate-500 uppercase">
              {niveau}
            </p>
            <p className="text-sm leading-snug font-semibold text-slate-100">
              {a.nom}
            </p>
            {a.detail && (
              <p className="font-mono text-[11px] text-slate-500">{a.detail}</p>
            )}
            <p className="mt-1 text-sm text-slate-100 tabular-nums">
              {formatMontant(a.montant)}{' '}
              <span className="text-xs text-slate-400">HT</span>
            </p>
            <p className="text-xs text-slate-400 tabular-nums">
              {formatPart(a.part)} du total · {nbFactures(a.factures)}
              {a.sansMontant > 0 && ` · ${a.sansMontant} sans montant`}
            </p>
          </>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {a ? `${a.nom}, ${montantCourt(a.montant)}` : ''}
      </span>
    </div>
  )
}
