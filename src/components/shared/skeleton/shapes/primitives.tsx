import type { ReactNode } from 'react'
import { Skeleton } from '#/components/ui/skeleton.tsx'
import { ALL_ROOMS } from '#/lib/hotel/rooms.ts'

/**
 * Espace de chasse nulle (U+200B), placé dans chaque cellule du squelette.
 *
 * ⚠ Ce n'est pas une coquetterie : c'est lui qui donne sa HAUTEUR à la ligne.
 * Une vraie cellule contient du TEXTE, donc une boîte de ligne à l'interligne
 * hérité. Une cellule qui ne contient qu'une barre de squelette de 12 px
 * produit une boîte de 12 px — d'où 27,2 px de ligne contre 35,5 px en vrai, et
 * 215 px manquants sur la page PDJ.
 *
 * Un caractère invisible rétablit la boîte de ligne du texte ; la barre, rendue
 * `inline-block`, s'y aligne sans la dépasser. La hauteur suit donc toute
 * évolution de la police ou de l'interligne, ce qu'un `h-[35px]` codé en dur
 * n'aurait pas fait.
 *
 * ⚠ ÉCRIT ÉCHAPPÉ, jamais en littéral. Un U+200B brut dans la source est
 * invisible en revue, s'affiche comme une chaîne vide dans `git diff`, et
 * disparaît sans bruit au premier « trim on save », coup de `prettier` mal
 * configuré ou `sed` de nettoyage — emportant avec lui 215 px de fidélité.
 */
export const CALE_LIGNE = '\u200B'

/** Cellule de tableau en squelette : barre + cale de ligne (cf. `CALE_LIGNE`). */
export function CelluleSquelette({
  className,
  largeur,
}: {
  className: string
  largeur: string
}) {
  return (
    <td className={className}>
      <Skeleton className={`inline-block h-3 align-middle ${largeur}`} />
      {CALE_LIGNE}
    </td>
  )
}

/**
 * Une tuile de statistique en squelette, aux VRAIES classes (`stat-tile`,
 * `stat-tile__body`, `stat-tile__label`).
 *
 * ⚠ `stat-tile__label` n'a AUCUNE règle écran (sa seule définition est dans un
 * `@media print`) : les utilitaires de typographie repris ici de `StatTile`
 * sont ce qui donne réellement sa hauteur au label. Reprendre la classe seule
 * ne garantirait rien.
 *
 * Exportée parce qu'elle sert partout : silhouettes PDJ et RepJour, bande de
 * synthèse transverse, cartes analytiques. Les avoir écrites séparément est
 * exactement ce qui a laissé diverger les squelettes (mesuré : 60 px contre
 * 77,8 px pour la vraie tuile).
 */
export function TuileSquelette({ sub = true }: { sub?: boolean }) {
  return (
    <div className="stat-tile flex items-stretch overflow-hidden rounded-xl border border-border bg-card">
      <span className="w-2 shrink-0 bg-muted" />
      <div className="stat-tile__body flex min-w-0 flex-1 flex-col gap-1 px-3 py-[0.55rem]">
        <span className="stat-tile__label text-[0.6rem] font-semibold uppercase leading-[1.15] tracking-[0.03em] text-muted-foreground">
          <Skeleton className="inline-block h-2.5 w-16 align-middle" />
          {CALE_LIGNE}
        </span>
        <div className="flex flex-1 flex-col justify-center gap-1">
          <Skeleton className="h-6 w-12" />
          {sub && <Skeleton className="h-3 w-20" />}
        </div>
      </div>
    </div>
  )
}

/**
 * Un bloc de la bande de synthèse transverse : un titre puis une rangée de
 * tuiles. Relevé en production le 2026-09-23 : 105 px par bloc.
 *
 * ⚠ Sert au squelette de route ET à `DayCrossSummary` lui-même, qui rendait
 * `null` pendant le chargement de ses dix lectures — d'où une section de
 * 346 px qui surgissait APRÈS que la page semblait finie.
 */
export function BlocBandeSquelette({ tuiles = 4 }: { tuiles?: number }) {
  return (
    <div className="space-y-2">
      <Skeleton className="h-3 w-32" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {Array.from({ length: tuiles }).map((_, i) => (
          <TuileSquelette key={i} />
        ))}
      </div>
    </div>
  )
}

/**
 * Barre d'en-tête PageHeader en squelette : titre à gauche, actions à droite.
 *
 * `actions` absent = deux boutons (h-8 w-24 et size-8), la barre standard.
 * `actions={null}` = titre seul, pour une page sans action dans son en-tête.
 *
 * ⚠ Les actions font `h-8` / `size-8` (les pages utilisent `size="sm"` et
 * `size="icon-sm"`, 32 px). À 36 px, c'était le squelette, et non le titre, qui
 * pilotait la hauteur de la ligne.
 */
export function EnteteSquelette({ actions }: { actions?: ReactNode | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3" aria-hidden="true">
      <div className="min-w-0 flex-1">
        <Skeleton className="h-7 w-44" />
      </div>
      {actions !== null && (
        <div className="flex shrink-0 items-center gap-2">
          {actions === undefined ? (
            <>
              <Skeleton className="h-8 w-24 rounded-md" />
              <Skeleton className="size-8 rounded-md" />
            </>
          ) : (
            actions
          )}
        </div>
      )}
    </div>
  )
}

/** Chambres par étage, dérivées de l'inventaire réel — jamais codées en dur. */
export const CHAMBRES_PAR_ETAGE = [
  ...new Set(ALL_ROOMS.map((r) => Math.floor(r / 100))),
].map((etage) => ALL_ROOMS.filter((r) => Math.floor(r / 100) === etage).length)
