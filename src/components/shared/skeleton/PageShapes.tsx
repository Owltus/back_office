/*
 * Silhouettes de chargement PAR PAGE.
 *
 * POURQUOI — mesure du 2026-09-23. Le squelette de route dessinait la même
 * forme (4 cartes + tableau de 8 lignes) sur TOUTES les pages, soit 789 px
 * partout. Écart avec le contenu réel, mesuré page par page :
 *
 *   /pdj                  789 -> 1 243 px   (+58 %)
 *   /repjour/analytique   789 -> 1 249 px   (+58 %, en deux temps)
 *   /repjour              789 -> 1 044 px   (+32 %)
 *   /caisse               789 -> 1 015 px   (+29 %)
 *   /literie              789 ->   877 px   (+11 %)
 *   /rapro                789 ->   809 px   (+2 %)
 *   /parking              789 ->   789 px   (0)
 *
 * COMMENT — ces silhouettes réutilisent les VRAIES classes de mise en page
 * (`pdj-stats-grid`, `pdj-floors`, `literie-floors`, `caisse-denoms`…). C'est
 * possible parce que toutes les feuilles de `src/styles/` sont chaînées depuis
 * `styles.css`, donc présentes dans la feuille GLOBALE — pas dans le chunk de
 * la page. Le squelette obtient ainsi les mêmes paddings, les mêmes hauteurs de
 * ligne et la même grille que le contenu, sans importer une ligne de code de
 * board (ce qui annulerait le découpage par route).
 *
 * ⚠ UNE SEULE SILHOUETTE PAR PAGE — la règle qui a coûté le plus cher.
 * Chaque board avait son propre squelette local ET recevait celui de la route.
 * Les deux dérivaient en silence : sur /pdj, 4 cellules par ligne contre 5
 * (215 px manquants) ; sur /repjour, 3 cartes sur `sm:grid-cols-3` contre 4 sur
 * `sm:grid-cols-4`, de sorte que la rangée passait de 4 à 3 puis à 4 colonnes
 * sous les yeux de l'utilisateur. Les boards DÉLÈGUENT donc tous ici. Ne jamais
 * réécrire une silhouette dans un board : la corriger ici.
 *
 * ⚠ Ces silhouettes restent des RÉFLEXIONS : si un board change de structure,
 * elles dérivent. Le garde-fou est `PageShapes.test.tsx`, qui RÉALISE le rendu
 * et compte les éléments (tuiles, colonnes, lignes, étages) — un test qui peut
 * réellement échouer, contrairement au précédent qui ne vérifiait qu'une
 * partition de `ALL_ROOMS` par elle-même.
 */

export {
  TuileSquelette,
  BlocBandeSquelette,
  EnteteSquelette,
  CHAMBRES_PAR_ETAGE,
} from '#/components/shared/skeleton/shapes/primitives.tsx'
export { FormePdj } from '#/components/shared/skeleton/shapes/pdj.tsx'
export { FormeRepjour } from '#/components/shared/skeleton/shapes/repjour.tsx'
export { FormeCaisse } from '#/components/shared/skeleton/shapes/caisse.tsx'
export {
  FormeLiterieFidele,
  FormeLiterie,
} from '#/components/shared/skeleton/shapes/literie.tsx'
export {
  FormeProfil,
  FormeComptes,
} from '#/components/shared/skeleton/shapes/comptes.tsx'
export {
  TABLEAU_CLASSEURS,
  FormeClasseurListe,
  PANNEAU_ACCUEIL_CLASSEUR,
  SECTIONS_ACCUEIL_CLASSEUR,
  INTITULE_SECTION_CLASSEUR,
  LIGNES_SECTION_CLASSEUR,
  LigneActionSquelette,
  FormeClasseurDashboard,
  FormeChapitre,
  FormeDetail,
  ColonneChapitresSquelette,
  ClasseurAvecColonne,
} from '#/components/shared/skeleton/shapes/classeur.tsx'
export {
  FormePlanningMois,
  FormePlanningSemaine,
  FormeReglagesPlanning,
  FormeEquipePlanning,
} from '#/components/shared/skeleton/shapes/planning.tsx'
export { FormeAffichage } from '#/components/shared/skeleton/shapes/affichage.tsx'
export { FormeParking } from '#/components/shared/skeleton/shapes/parking.tsx'
export {
  FormeEasterEggs,
  FormeGestion,
} from '#/components/shared/skeleton/shapes/divers.tsx'
export { FormeRapro } from '#/components/shared/skeleton/shapes/rapro.tsx'
export {
  FormeFacturation,
  FormeGalaxie,
} from '#/components/shared/skeleton/shapes/facturation.tsx'
