import { Skeleton } from '#/components/ui/skeleton.tsx'

/**
 * Affiche (`AffichageBoard.tsx`) : panneau des textes à gauche (`lg:w-80`),
 * aperçu A3 au centre (ratio 1123 / 1587), colonne d'impression à droite
 * (`lg:w-80`). Pas de PageHeader sur cette page : pas d'en-tête.
 */
export function FormeAffichage({
  apercuSeul = false,
}: {
  /** Seulement l'aperçu A3 centré : pour le chargement interne d'`AffichageBoard`. */
  apercuSeul?: boolean
} = {}) {
  if (apercuSeul)
    return (
      <div
        className="flex h-full w-full items-center justify-center"
        aria-hidden="true"
      >
        <Skeleton className="h-full w-auto max-w-full rounded-xl aspect-[1123/1587]" />
      </div>
    )
  return (
    <div
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-6"
      aria-hidden="true"
    >
      <aside className="flex min-h-0 w-full shrink-0 flex-col gap-5 rounded-xl border border-border bg-card p-5 lg:max-h-full lg:w-80">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-9 w-full rounded-md" />
            <Skeleton className="h-20 w-full rounded-md" />
          </div>
        ))}
      </aside>
      <div className="order-last flex min-w-0 flex-1 flex-col gap-3 lg:order-none lg:min-h-0">
        <div className="min-h-0 min-w-0 flex-1">
          <div className="flex h-full w-full items-center justify-center">
            <Skeleton className="h-full w-auto max-w-full rounded-xl aspect-[1123/1587]" />
          </div>
        </div>
      </div>
      <div className="flex min-h-0 w-full shrink-0 flex-col gap-4 lg:max-h-full lg:w-80">
        <div className="hidden shrink-0 rounded-xl border border-border bg-card p-4 lg:block">
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Skeleton className="h-40 w-full rounded-md" />
        </div>
      </div>
    </div>
  )
}
