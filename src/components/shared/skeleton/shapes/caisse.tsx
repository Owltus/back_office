import { Skeleton } from '#/components/ui/skeleton.tsx'
import { CALE_LIGNE } from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * `/caisse` — feuille de caisse.
 *
 * ⚠ RELEVÉE sur le DOM réel le 2026-09-24. La version précédente était dessinée
 * à vue et ne ressemblait à rien de la page : un bandeau d'état pleine largeur
 * qui n'existe pas (le `LockBadge` est un badge DANS l'en-tête), deux colonnes
 * de saisie à la place d'une table unique, et des cases de comptage de 36 px
 * pour des cellules qui en font 88 — sans la carte Commentaires, pourtant
 * extensible en `flex-1`.
 *
 * Structure réelle, trois enfants flex du conteneur `gap-4` :
 *   1. table des montants : `thead` + 3 lignes de saisie + 1 ligne d'écarts
 *   2. carte de comptage : `caisse-denoms`, 15 cellules de `h-[5.5rem]`
 *   3. carte Commentaires : `flex-1`, plancher `min-h-16`
 *
 * `cols` = nombre de colonnes de paiement. La colonne « Carte web / Adyen »
 * n'existe que le matin et le soir (`paymentColumns`), d'où 4 par défaut (le
 * cas des deux tiers des shifts) et 3 pour la nuit. Le board, qui connaît le
 * shift affiché, passe la vraie valeur.
 *
 * La carte Cautions n'est PAS dessinée : elle n'apparaît que s'il existe une
 * caution active — même règle que le pavé d'import de RepJour.
 */
export function FormeCaisse({ cols = 4 }: { cols?: number }) {
  return (
    <>
      <div
        className="caisse-table overflow-x-auto rounded-xl border border-border bg-card"
        aria-hidden="true"
      >
        <table className="w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-xs uppercase text-muted-foreground">
              <th className="w-32 px-3 py-1.5 text-left font-medium">
                <Skeleton className="inline-block h-3 w-14 align-middle" />
                {CALE_LIGNE}
              </th>
              {Array.from({ length: cols }).map((_, c) => (
                <th key={c} className="px-3 py-1.5 text-center font-medium">
                  <Skeleton className="inline-block h-3 w-16 align-middle" />
                  {CALE_LIGNE}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 3 }).map((_, r) => (
              <tr key={r} className="border-b border-border/60">
                <td className="px-3 py-2">
                  <Skeleton className="h-4 w-24" />
                </td>
                {Array.from({ length: cols }).map((_col, c) => (
                  <td key={c} className="px-2 py-1">
                    <Skeleton className="h-9 w-full rounded-md" />
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-border bg-muted/30">
              <td className="px-3 py-1.5">
                <Skeleton className="h-4 w-16" />
              </td>
              {Array.from({ length: cols }).map((_, c) => (
                <td key={c} className="px-3 py-1.5">
                  <Skeleton className="ml-auto h-4 w-12" />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div
        className="rounded-xl border border-border bg-card p-3"
        aria-hidden="true"
      >
        {/* 15 coupures (`DENOMINATIONS`), cellules de 5,5rem — pas 15 barres de
            36 px. Le 500 € occupe deux colonnes sur mobile, comme en vrai. */}
        <div className="caisse-denoms grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-flow-col lg:grid-cols-5 lg:grid-rows-3">
          {Array.from({ length: 15 }).map((_, i) => (
            <Skeleton
              key={i}
              className={`h-[5.5rem] rounded-lg${i === 0 ? ' col-span-2 sm:col-span-1' : ''}`}
            />
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-24" />
        </div>
      </div>

      {/* Zone commentaire FLEXIBLE : même bornage que le contenu réel
          (`flex-1` + plancher) pour ne rien décaler au passage au contenu. */}
      <div
        className="flex flex-1 flex-col rounded-xl border border-border bg-card p-3"
        aria-hidden="true"
      >
        <Skeleton className="mb-2 h-4 w-28" />
        <Skeleton className="min-h-16 w-full flex-1 rounded-md" />
      </div>
    </>
  )
}
