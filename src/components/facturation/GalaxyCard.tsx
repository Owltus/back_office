import { Link } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'

import { Button } from '#/components/ui/button.tsx'
import type { WordPool } from '#/lib/facturation/wordpool.ts'
import { galaxieDisponible } from '#/lib/facturation/chargement.ts'

/*
 * Card « Prévisualisation graphique » (haut du rail droit). Lien vers la page pleine
 * `/facturation/galaxie` (galaxie ECharts). Désactivée tant qu'aucune donnée apprise
 * n'est disponible, ET pendant le chargement de ces données (`pending`) : un
 * pool non lu ressemble à un pool vide, on ne l'affirme donc pas.
 * La revue/curation vit ailleurs (bouton engrenage de l'émetteur).
 */
export function GalaxyCard({
  pool,
  pending = false,
}: {
  pool: WordPool
  pending?: boolean
}) {
  const disponible = galaxieDisponible(pool, pending)

  return (
    <div className="shrink-0 rounded-xl border border-border bg-card p-3">
      {!disponible ? (
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          disabled
          aria-busy={pending || undefined}
        >
          <Sparkles className="size-4" />
          Prévisualisation graphique
        </Button>
      ) : (
        <Button asChild variant="outline" size="sm" className="w-full">
          <Link to="/facturation/galaxie">
            <Sparkles className="size-4" />
            Prévisualisation graphique
          </Link>
        </Button>
      )}
    </div>
  )
}
