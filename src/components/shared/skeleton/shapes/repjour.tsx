import { Skeleton } from '#/components/ui/skeleton.tsx'
import {
  BlocBandeSquelette,
  TuileSquelette,
} from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * `/repjour` — la page d'accueil, et la plus composite.
 *
 * Structure RELEVÉE en production le 2026-09-23, section par section, au lieu
 * d'être devinée (ma première silhouette faisait 419 px pour 1 206 px de
 * contenu — elle omettait purement et simplement la bande transverse) :
 *
 *   cartes de synthèse                78 px   (grille de QUATRE, pas trois)
 *   barre de progression du mois      66 px
 *   tableau KPI                      293 px   (+ mention « Montants HT »)
 *   bande de synthèse transverse     346 px   (3 blocs de 105 px)
 *   pavé d'import                    194 px   volontairement NON dessiné
 *
 * ⚠ Aucune « barre de date » : elle n'existe pas dans le DOM réel. La date est
 * le `title` du `PageHeader`, déjà dessiné au-dessus. J'en avais mis une de
 * 32 px, relevée à l'œil sur une capture — une section fantôme de 48 px avec
 * son gap.
 *
 * ⚠ Le pavé d'import n'est PAS modélisé : il n'apparaît que le jour d'import et
 * seulement pour un compte qui en a le droit. Une section de 194 px qui
 * disparaîtrait à l'arrivée des données serait pire que son absence.
 *
 * ⚠ `bande` applique la MÊME règle à la bande transverse, qui est elle aussi
 * conditionnelle (`DayCrossSummary` : un bloc par droit accordé, `null` si
 * aucun). Le board, qui connaît les droits, passe la liste réelle ; le
 * squelette de route, qui tourne avant leur résolution, garde `[4, 3, 4]` —
 * le cas de tous les comptes de l'hôtel sauf exception.
 */
export function FormeRepjour({
  bande = [4, 3, 4],
}: {
  bande?: number[] | null
}) {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="space-y-3">
        {/* Cartes de synthèse : QUATRE colonnes, 78 px — mesuré. Les quatre
            `StatTile` de `SummaryCards` sont INCONDITIONNELLES (celle « Pris
            depuis la veille » affiche un tiret quand il n'y a rien à comparer,
            elle ne disparaît pas) : le squelette du board en dessinait trois
            sur `sm:grid-cols-3` en invoquant une option qui n'existe plus. */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <TuileSquelette key={i} />
          ))}
        </div>
        {/* Barre de progression du mois (66 px). */}
        <div className="space-y-2 rounded-xl border border-border bg-card px-4 py-2.5 shadow-sm sm:px-5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-2 flex-1 rounded-full" />
            <Skeleton className="h-4 w-12" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-3 w-16" />
            ))}
          </div>
        </div>
      </div>

      {/* Tableau KPI : cinq lignes de valeurs dans son cadre, puis la mention
          « Montants HT » (25 px) que la silhouette omettait. */}
      <div className="rounded-xl border border-border bg-card p-2 sm:p-3">
        <div className="flex items-center gap-4 px-1 py-2">
          <Skeleton className="h-3.5 w-24" />
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="ml-auto h-3.5 w-12" />
          ))}
        </div>
        <div className="divide-y divide-border/50">
          {Array.from({ length: 5 }).map((_, r) => (
            <div key={r} className="flex items-center gap-4 px-1 py-2.5">
              <Skeleton className="h-3.5 w-28" />
              {Array.from({ length: 5 }).map((_col, c) => (
                <Skeleton key={c} className="ml-auto h-3.5 w-12" />
              ))}
            </div>
          ))}
        </div>
        <Skeleton className="mt-2 h-3 w-28" />
      </div>

      {/* Bande de synthèse transverse : un bloc par droit accordé, avec
          respectivement 4, 3 et 4 tuiles — relevé en production. */}
      {bande && bande.length > 0 && (
        <section className="space-y-4">
          {bande.map((nb, b) => (
            <BlocBandeSquelette key={b} tuiles={nb} />
          ))}
        </section>
      )}
    </div>
  )
}
