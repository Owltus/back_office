import {
  CHAMBRES_PAR_ETAGE,
  CelluleSquelette,
  TuileSquelette,
} from '#/components/shared/skeleton/shapes/primitives.tsx'

/**
 * `/pdj` — rangée de six tuiles puis les tableaux par étage.
 *
 * ⚠ Renvoie un FRAGMENT de deux éléments, pas un `<div>` englobant. Le
 * conteneur réel (`.pdj-doc`) est un `flex flex-col gap-5` dont `.pdj-stats` et
 * `.pdj-floors` sont deux enfants DIRECTS : les enfermer dans un `<div>` nu
 * annulait le `gap-5` et réintroduisait 20 px de saut. Les appelants doivent
 * donc fournir un parent en `gap-5` (le board l'a déjà, le squelette de route
 * le pose explicitement).
 *
 * ⚠ ÉCART CONNU, tablette portrait (768-1023 px). Le vrai contenu n'affiche que
 * CINQ tuiles ET pose `pdj-stats-grid--tablet-portrait`, qui fait passer la
 * grille à 5 colonnes — soit un seul rang. Le squelette, à six tuiles sans la
 * classe, reste sur 3 colonnes, donc DEUX rangs : ~90 px de trop qui
 * disparaissent au chargement. Corriger cela demande de connaître la largeur au
 * rendu, ce que le squelette de route ne peut pas faire avant l'hydratation
 * sans rouvrir l'erreur React #418. `tabletPortrait` permet au BOARD (monté
 * après hydratation, donc libre) de rendre la bonne forme.
 */
export function FormePdj({
  tabletPortrait = false,
}: {
  tabletPortrait?: boolean
}) {
  return (
    <>
      <div className="pdj-stats" aria-hidden="true">
        <div
          className={`pdj-stats-grid${tabletPortrait ? ' pdj-stats-grid--tablet-portrait' : ''}`}
        >
          {Array.from({ length: tabletPortrait ? 5 : 6 }).map((_, i) => (
            <TuileSquelette key={i} />
          ))}
        </div>
      </div>
      <div className="pdj-floors" aria-hidden="true">
        {CHAMBRES_PAR_ETAGE.map((nb, i) => (
          <div key={i} className="pdj-floor">
            <table>
              <tbody>
                {Array.from({ length: nb }).map((_, r) => (
                  /* CINQ cellules, comme la vraie ligne. L'ancienne silhouette
                     n'en dessinait que quatre : elle omettait la colonne des
                     cases à cocher, qui est justement l'élément le plus HAUT de
                     la ligne. Mesuré le 2026-09-23 : vraie ligne 35,5 px,
                     silhouette 26,4 px — soit 215 px manquants sur la page. */
                  <tr key={r}>
                    <CelluleSquelette className="pdj-room" largeur="w-8" />
                    <CelluleSquelette className="pdj-name" largeur="w-24" />
                    <CelluleSquelette
                      className="pdj-c pdj-status"
                      largeur="w-4"
                    />
                    <CelluleSquelette
                      className="pdj-c pdj-stay-count"
                      largeur="w-6"
                    />
                    <CelluleSquelette className="pdj-c" largeur="w-6" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </>
  )
}
