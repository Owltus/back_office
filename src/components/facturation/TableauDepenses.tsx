import { Fragment } from 'react'

import { formatMontant } from '#/lib/facturation/montant.ts'
import {
  formatPart,
  type SystemeDepenses,
} from '#/lib/facturation/systemeDepenses.ts'

/*
 * Vérité de la galaxie en tableau : compte > code > fournisseur, montants HT,
 * parts, factures. Pour les lecteurs d'écran (toujours présent) et à l'écran
 * à la demande (bouton « Tableau »).
 */
export function TableauDepenses({
  sys,
  visible,
  onChoisir,
}: {
  sys: SystemeDepenses
  visible: boolean
  onChoisir: (i: number) => void
}) {
  const soleils = sys.astres.slice(0, sys.nbSoleils)
  return (
    <div
      className={
        visible
          ? 'absolute inset-x-4 top-44 bottom-4 z-10 overflow-auto rounded-2xl border border-white/10 bg-[#0a0d1c]/95 shadow-2xl backdrop-blur sm:right-auto sm:w-[34rem]'
          : 'sr-only'
      }
    >
      <table className="w-full text-sm">
        <caption className="sr-only">
          Dépenses HT par compte comptable, code analytique et fournisseur
        </caption>
        <thead className="sticky top-0 bg-[#0a0d1c] text-[10px] tracking-[0.18em] text-slate-500 uppercase">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Compte · code · fournisseur
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Montant HT
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Part
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Factures
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {soleils.map((s, si) => (
            <Fragment key={s.id}>
              <Ligne
                sys={sys}
                index={si}
                profondeur={0}
                onChoisir={onChoisir}
              />
              {s.enfants.map((pi) => (
                <Fragment key={sys.astres[pi].id}>
                  <Ligne
                    sys={sys}
                    index={pi}
                    profondeur={1}
                    onChoisir={onChoisir}
                  />
                  {sys.astres[pi].enfants.map((li) => (
                    <Ligne
                      key={sys.astres[li].id}
                      sys={sys}
                      index={li}
                      profondeur={2}
                      onChoisir={onChoisir}
                    />
                  ))}
                </Fragment>
              ))}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-white/10 text-slate-100">
            <th scope="row" className="px-3 py-2 text-left font-semibold">
              Total
            </th>
            <td className="px-3 py-2 text-right font-semibold">
              {formatMontant(sys.total)}
            </td>
            <td className="px-3 py-2 text-right">100 %</td>
            <td className="px-3 py-2 text-right">{sys.factures}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function Ligne({
  sys,
  index,
  profondeur,
  onChoisir,
}: {
  sys: SystemeDepenses
  index: number
  profondeur: 0 | 1 | 2
  onChoisir: (i: number) => void
}) {
  const a = sys.astres[index]
  const ton = [
    'font-semibold text-slate-100',
    'text-slate-200',
    'text-xs text-slate-400',
  ][profondeur]
  return (
    <tr className={profondeur === 0 ? 'border-t border-white/10' : ''}>
      <th scope="row" className={`px-3 py-1 text-left font-normal ${ton}`}>
        <button
          type="button"
          onClick={() => onChoisir(index)}
          className="flex items-center gap-2 text-left hover:text-white"
          style={{ paddingLeft: profondeur * 14 }}
        >
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ background: a.couleur }}
            aria-hidden="true"
          />
          <span className={profondeur === 0 ? 'font-semibold' : ''}>
            {a.nom}
          </span>
          {a.niveau === 'code' && (
            <span className="font-mono text-[11px] text-slate-500">
              {a.detail}
            </span>
          )}
        </button>
      </th>
      <td className={`px-3 py-1 text-right ${ton}`}>
        {formatMontant(a.montant)}
      </td>
      <td className={`px-3 py-1 text-right ${ton}`}>{formatPart(a.part)}</td>
      <td className={`px-3 py-1 text-right ${ton}`}>
        {a.factures}
        {a.sansMontant > 0 && (
          <span className="text-slate-500">
            {' '}
            ({a.sansMontant} sans montant)
          </span>
        )}
      </td>
    </tr>
  )
}
