# Étape 3 — Re-export mort et façades de formatage

## Objectif

Supprimer le re-export inutilisé dans `restauration.ts`, et faire pointer les imports qui passent par les deux façades de formatage (parking, pdj) directement vers `lib/format`.

## Fichier(s) impacté(s)

- `src/lib/classeur/restauration.ts` (ligne 73 : re-export de `sansPointsAuto`)
- `src/lib/parking/format.ts` et `src/lib/pdj/format.ts` (façades à retirer)
- Les importeurs de ces façades (à lister par recherche, par exemple `ParkingBoard.tsx`, `BreakfastBoard.tsx`, `PdjAnalytiqueBoard.tsx`)

## Travail à réaliser

### 1. Re-export mort

Vérifier qu'aucun fichier n'importe `sansPointsAuto` depuis `restauration.ts`. Les importeurs réels (`merge/apply.ts`, `merge/history.ts`) passent déjà par `pointsAutoGarde.ts`. Retirer la ligne.

### 2. Façades de formatage

Lister tous les imports de `#/lib/parking/format.ts` et `#/lib/pdj/format.ts`. Les remplacer par `#/lib/format/index.ts` (même symbole, même valeur). Vérifier que chaque symbole importé existe bien dans `lib/format`. Supprimer ensuite les deux fichiers de façade.

## Ordre d'exécution

1. Recherche des usages de `restauration` et des deux façades.
2. Repointage des imports.
3. Suppression des fichiers de façade et du re-export.
4. Tests et typage.

## Critère de validation

- `pnpm exec tsc --noEmit` sans erreur.
- `pnpm exec vitest run` vert, en particulier les tests du dossier `classeur/merge` et des boards parking et pdj.
- `pnpm build` vert.
- Recherche finale : aucun import de `lib/parking/format` ni `lib/pdj/format`.

## Contrôle /borg

Non requis.
