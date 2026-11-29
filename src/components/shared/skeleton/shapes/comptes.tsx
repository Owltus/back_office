import { Skeleton } from '#/components/ui/skeleton.tsx'
import { EnteteSquelette } from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * `/profil` — colonne étroite : carte d'identité puis TROIS cartes de
 * formulaire, et le bouton d'enregistrement.
 *
 * ⚠ La page ne rend AUCUN `PageHeader` : le squelette de route lui en dessinait
 * un, soit une ligne fantôme de 36 px plus 24 px d'espacement. Et les deux
 * silhouettes existantes (route et board) omettaient des cartes — la route deux
 * sur trois, le board celle « Ordre de mes pages ». Une seule ici, complète.
 */
export function FormeProfil() {
  return (
    <div className="mx-auto w-full max-w-lg space-y-6" aria-hidden="true">
      {/* Identité : avatar, nom, e-mail, pastille de rôle. */}
      <div className="flex items-center gap-4 rounded-xl border border-border bg-card p-6">
        <Skeleton className="size-14 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-52" />
          <Skeleton className="h-4 w-20 rounded-full" />
        </div>
      </div>

      {/* Informations personnelles : titre + Prénom / Nom. */}
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <Skeleton className="h-4 w-44" />
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="space-y-1">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-9 w-full rounded-md" />
            </div>
          ))}
        </div>
      </div>

      {/* Ordre de mes pages : titre + paragraphe + liste ordonnable. */}
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full rounded-md" />
          ))}
        </div>
      </div>

      {/* Mot de passe : titre + deux champs + rappel + 5 critères. */}
      <div className="space-y-4 rounded-xl border border-border bg-card p-6">
        <Skeleton className="h-4 w-48" />
        <div className="space-y-2">
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-3 w-52" />
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-3 w-32" />
            ))}
          </div>
        </div>
      </div>

      <Skeleton className="h-11 w-full rounded-md" />
    </div>
  )
}

/* ------------------------------------------------------------------------- *
 * Classeur — quatre pages, quatre silhouettes (2026-09-25).                  *
 *                                                                           *
 * Relevées sur le DOM réel des boards (`components/classeur/*`) : mêmes      *
 * classes de grille et de carte, même rapport 210/297 des miniatures A4.    *
 * Les boards DÉLÈGUENT ici (règle « une silhouette par page ») ; la route    *
 * (`RouteSkeleton`, variante `classeur`) choisit la forme d'après le chemin. *
 * ------------------------------------------------------------------------- */

/** Grille de la liste des classeurs et des chapitres du tableau de bord. */

/**
 * Comptes (`ComptesBoard.tsx`) : en-tête avec un seul bouton « Ajouter un
 * compte » (size sm), puis UNE carte à séparateurs de six lignes de 70 px.
 * ⚠ Le chargement réel du board est un `SkeletonList` (lignes de 60 px). La
 * route, elle, dessinait déjà cette carte ; on la garde à l'identique pour ne
 * rien changer à l'écran avant hydratation.
 */
export function FormeComptes({
  corpsSeul = false,
}: {
  corpsSeul?: boolean
} = {}) {
  // Ligne RÉELLE de la liste (`ComptesBoard.tsx`, bouton `px-5 py-4`) : nom en
  // `text-sm` (ligne de 20 px), e-mail en `mt-0.5 text-xs` (16 px) = 38 px de
  // texte + 32 px de padding = 70 px, badge de grade `text-xs` (24 px) à droite.
  // Relevée sur la liste, pas sur l'ancienne forme de cette route (74 px).
  const carte = (
    <div
      className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
      aria-hidden="true"
    >
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-center justify-between px-5 py-4">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="mt-0.5 h-4 w-36" />
          </div>
          <Skeleton className="ml-3 h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  )
  if (corpsSeul) return carte
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6" aria-hidden="true">
      <EnteteSquelette actions={<Skeleton className="h-8 w-44 rounded-md" />} />
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-1.5 px-5 py-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-36" />
          </div>
        ))}
      </div>
    </div>
  )
}
