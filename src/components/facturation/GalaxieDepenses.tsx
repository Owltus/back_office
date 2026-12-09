import { useCallback, useRef, useState } from 'react'

import { GalaxieDepenses2D } from '#/components/facturation/GalaxieDepenses2D.tsx'
import type { VueGalaxieProps } from '#/components/facturation/galaxieVue.ts'
import {
  montantCourt,
  nbFactures,
} from '#/components/facturation/galaxieFormat.ts'
import { formatMontant } from '#/lib/facturation/montant.ts'
import { formatPart } from '#/lib/facturation/systemeDepenses.ts'

/*
 * Coquille de la galaxie des dépenses : le plan en Canvas 2D et l'infobulle
 * (positionnée par référence : aucun rendu React tant que l'astre survolé ne
 * change pas).
 */
export type GalaxieDepensesProps = Omit<VueGalaxieProps, 'onSurvol'>

export function GalaxieDepenses(vue: GalaxieDepensesProps) {
  const [survol, setSurvol] = useState(-1)
  const bulle = useRef<HTMLDivElement>(null)
  const hote = useRef<HTMLDivElement>(null)

  const onSurvol = useCallback((i: number, x: number, y: number) => {
    setSurvol(i)
    const b = bulle.current
    const h = hote.current
    if (!b || !h || i < 0) return
    // Au-dessus à droite du pointeur (le libellé de l'astre est dessous),
    // retournée près des bords.
    const l = b.offsetWidth
    const ht = b.offsetHeight
    const px = x + 16 + l > h.clientWidth ? x - 16 - l : x + 16
    const haut = y - ht - 14
    const py = Math.min(haut >= 8 ? haut : y + 18, h.clientHeight - ht - 8)
    b.style.transform = `translate3d(${px}px,${py}px,0)`
  }, [])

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
      <GalaxieDepenses2D {...vue} onSurvol={onSurvol} />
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
