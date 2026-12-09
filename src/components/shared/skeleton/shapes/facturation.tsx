import { Skeleton } from '#/components/ui/skeleton.tsx'

/**
 * Facturation (`FacturationBoard.tsx`) : colonne des factures à gauche
 * (`lg:w-80`), aperçu au centre, galaxie et imputation à droite (`lg:w-80`).
 * Pas d'en-tête : la page n'a pas de PageHeader.
 */
export function FormeFacturation() {
  return (
    <div
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-6"
      aria-hidden="true"
    >
      <aside className="flex min-h-0 w-full shrink-0 flex-col gap-3 rounded-xl border border-border bg-card p-3 lg:max-h-full lg:w-80">
        <Skeleton className="min-h-[240px] flex-1 rounded-2xl" />
        <Skeleton className="h-9 w-full rounded-md" />
      </aside>
      <section className="order-last flex min-h-[55vh] min-w-0 flex-1 flex-col gap-3 lg:order-none lg:min-h-0">
        <div className="flex min-h-0 flex-1 rounded-xl border border-border bg-muted/30 p-3">
          <Skeleton className="h-full w-full rounded-lg" />
        </div>
      </section>
      <div className="flex min-h-0 w-full shrink-0 flex-col gap-3 lg:max-h-full lg:w-80">
        <div className="rounded-xl border border-border bg-card p-3">
          <Skeleton className="h-40 w-full rounded-lg" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 rounded-xl border border-border bg-card p-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
      </div>
    </div>
  )
}

/**
 * Galaxie des imputations (`FacturationGalaxie.tsx`) : la toile sombre pleine
 * hauteur, la pastille centrale qui pulse pendant le chargement, et le panneau
 * de gauche (`w-64`). Pas d'en-tête.
 */
export function FormeGalaxie() {
  // Relevé sur FacturationGalaxie : toile sombre, carte du total en haut à
  // gauche (retour, total, ligne de compte, 4 périodes, légende de date),
  // barre de commandes en haut à droite, système qui se dessine au centre.
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-[#03050c]"
      aria-hidden="true"
    >
      <div className="absolute inset-0 z-[2] flex items-center justify-center">
        <div className="size-40 animate-pulse rounded-full bg-white/5" />
      </div>
      <div className="absolute top-4 left-4 z-10 w-72 max-w-[calc(100%-2rem)] space-y-2 rounded-2xl border border-white/10 bg-[#0a0d1c] p-4 shadow-xl">
        <Skeleton className="h-3 w-14 bg-white/10" />
        <Skeleton className="h-2.5 w-20 bg-white/10" />
        <Skeleton className="h-7 w-40 bg-white/10" />
        <Skeleton className="h-3 w-48 bg-white/10" />
        <div className="mt-3 grid grid-cols-4 gap-0.5 rounded-lg bg-white/5 p-0.5">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-8 bg-white/10" />
          ))}
        </div>
        <Skeleton className="h-2.5 w-52 bg-white/10" />
      </div>
      <div className="absolute top-4 right-4 z-10 flex gap-1 rounded-xl border border-white/10 bg-[#0a0d1c] p-1">
        <Skeleton className="h-7 w-24 bg-white/10" />
        <Skeleton className="h-7 w-7 bg-white/10" />
        <Skeleton className="h-7 w-7 bg-white/10" />
        <Skeleton className="h-7 w-20 bg-white/10" />
      </div>
    </div>
  )
}
