import { Skeleton } from '#/components/ui/skeleton.tsx'
import { SkeletonTable } from '#/components/shared/skeleton/SkeletonTable.tsx'
import { EnteteSquelette } from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * Easter eggs (`EasterEggsBoard.tsx`) : en-tête sans action, bande de chips,
 * formulaire d'ajout (deux champs et un bouton), deux lignes de liste à
 * h-[74px].
 */
export function FormeEasterEggs({
  corpsSeul = false,
}: {
  corpsSeul?: boolean
} = {}) {
  // Liste seule : le board affiche déjà son PageHeader, la bande de chips et le
  // formulaire (réels, hors chargement). Seule la liste attend ses données.
  if (corpsSeul) {
    return (
      <div className="space-y-3" aria-hidden="true">
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-[74px] rounded-xl" />
        ))}
      </div>
    )
  }
  return (
    <div className="mx-auto w-full max-w-2xl space-y-6" aria-hidden="true">
      <EnteteSquelette actions={null} />
      <div className="space-y-2.5">
        <Skeleton className="h-3 w-64" />
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-28 rounded-lg" />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3 w-14" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
        <Skeleton className="h-9 w-24 rounded-md" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-[74px] rounded-xl" />
        ))}
      </div>
    </div>
  )
}

/**
 * Gestion budgétaire (`GestionBoard.tsx`) : en-tête avec le sélecteur
 * d'onglets (Données / Budget, fond `bg-muted`), puis le tableau de 12
 * lignes et 5 colonnes de `BudgetContent`.
 */
export function FormeGestion() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6" aria-hidden="true">
      <EnteteSquelette
        actions={
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            <Skeleton className="h-8 w-20 rounded-md" />
            <Skeleton className="h-8 w-20 rounded-md" />
          </div>
        }
      />
      <SkeletonTable cols={5} rows={12} bounded={false} />
    </div>
  )
}
