import { Link } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'

import { Button } from '#/components/ui/button.tsx'
import { galaxieDisponible } from '#/lib/facturation/chargement.ts'

/*
 * Bouton « Prévisualisation graphique » (haut du rail droit). Lien vers la page pleine
 * `/facturation/galaxie` (galaxie des dépenses). Désactivé tant qu'aucune dépense
 * n'est lue, ET pendant leur lecture (`pending`) : une liste non lue ressemble à
 * une liste vide, on ne l'affirme donc pas.
 * La revue/curation vit ailleurs (bouton engrenage de l'émetteur).
 */
export function GalaxyCard({
  depenses,
  pending = false,
}: {
  depenses: readonly unknown[] | undefined
  pending?: boolean
}) {
  const disponible = galaxieDisponible(depenses, pending)

  return !disponible ? (
    <Button
      variant="outline"
      size="sm"
      className="w-full shrink-0"
      disabled
      aria-busy={pending || undefined}
    >
      <Sparkles className="size-4" />
      Prévisualisation graphique
    </Button>
  ) : (
    <Button asChild variant="outline" size="sm" className="w-full shrink-0">
      <Link to="/facturation/galaxie">
        <Sparkles className="size-4" />
        Prévisualisation graphique
      </Link>
    </Button>
  )
}
