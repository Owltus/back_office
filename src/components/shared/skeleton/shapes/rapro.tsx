import { Skeleton } from '#/components/ui/skeleton.tsx'
import {
  CALE_LIGNE,
  CHAMBRES_PAR_ETAGE,
  TuileSquelette,
} from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * Rapprochement (`RaproBoard.tsx`, chargement) : six tuiles de synthèse
 * (toujours six, Bloquées veille comprise) puis la grille des étages. Les
 * tuiles reprennent `TuileSquelette` sans sous-texte. L'en-tête est posé par
 * `RouteSkeleton`. Étages : `CHAMBRES_PAR_ETAGE` (80 chambres), une pastille
 * par chambre.
 */
export function FormeRapro() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="rapro-stats">
        {Array.from({ length: 6 }).map((_, i) => (
          <TuileSquelette key={i} sub={false} />
        ))}
      </div>
      <div className="rapro-floors">
        {CHAMBRES_PAR_ETAGE.map((nb, i) => (
          <div key={i} className="rapro-floor">
            <div className="rapro-floor-head">
              <span className="rapro-floor-title">
                <Skeleton className="inline-block h-3 w-12 align-middle" />
                {CALE_LIGNE}
              </span>
            </div>
            <div className="rapro-rooms">
              {Array.from({ length: nb }).map((_, r) => (
                <div key={r} className="rapro-room">
                  <Skeleton className="mx-auto h-4 w-7" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
