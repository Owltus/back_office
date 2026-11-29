import { Skeleton } from '#/components/ui/skeleton.tsx'
import { EnteteSquelette } from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * Mois du planning : la carte de jours, huit barres (`VueMois.tsx`,
 * chargement). L'en-tête est posé par `RouteSkeleton` (`EnteteSquelette`).
 */
export function FormePlanningMois() {
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
      aria-hidden="true"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl border bg-card p-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    </div>
  )
}

/**
 * Semaine du planning : barre d'en-tête (navigation de semaine), puis la carte
 * de la semaine (`VueSemaine.tsx`, chargement : une barre d'en-tête de
 * colonne, puis huit lignes de personnes).
 * ⚠ Les actions de la barre sont une approximation : la barre réelle n'a pas
 * de classe propre dans le chargement ; trois boutons de 32 px.
 */
export function FormePlanningSemaine({
  sansEntete = false,
}: {
  sansEntete?: boolean
} = {}) {
  // Carte seule : le board affiche déjà `EnTeteSemaine` au-dessus.
  const carte = (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl border bg-card p-3"
      aria-hidden="true"
    >
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  )
  if (sansEntete) return carte
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
      aria-hidden="true"
    >
      <EnteteSquelette
        actions={
          <>
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="h-8 w-40 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
          </>
        }
      />
      {carte}
    </div>
  )
}

/**
 * Écrans de réglages du planning (Postes, Horaires, Besoins) : grille de trois
 * blocs de 16 rem (`reglages/cadre.tsx`, chargement). L'en-tête est posé par
 * `RouteSkeleton`.
 */
export function FormeReglagesPlanning() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-64 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

/** Équipe du planning (`EquipePage.tsx`, chargement) : un intitulé, une liste. */
export function FormeEquipePlanning() {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  )
}
