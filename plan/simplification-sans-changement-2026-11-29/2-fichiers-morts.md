# Étape 2 — Composants et primitives jamais importés

## Objectif

Retirer les fichiers qu'aucun import n'atteint, et corriger le commentaire qui les décrivait.

## Fichier(s) impacté(s)

- `src/components/ComingSoon.tsx` (fichier entier)
- `src/components/shared/Sparkline.tsx` (fichier entier)
- `src/components/facturation/Tag.tsx` (fichier entier)
- `src/components/ui/tabs.tsx` (fichier entier, y compris `tabsListVariants`)
- `src/components/ui/table.tsx` (fichier entier)
- `src/routes/index.tsx` (commentaire ligne 6 : mention de `ComingSoon`)

## Travail à réaliser

### 1. Revérifier l'absence d'usage

Pour chaque fichier, recherche dans tout `src/` et les tests : nom du composant, chemin d'import, et chemin construit en chaîne. Attendu : aucune occurrence hors du fichier lui-même.

Note : `ui/tabs.tsx` et `ui/table.tsx` sont des primitives shadcn. Les retirer ne bloque pas une réintroduction future (`components.json` les régénère).

### 2. Supprimer les fichiers

Retirer les cinq fichiers. Ne pas toucher aux autres primitives `ui/`.

### 3. Corriger le commentaire

Dans `src/routes/index.tsx`, supprimer la mention de `ComingSoon` (elle pointe vers du code absent).

## Ordre d'exécution

1. Revérification des usages.
2. Suppression des fichiers et du commentaire.
3. Tests et typage.

## Critère de validation

- `pnpm exec tsc --noEmit` sans erreur (aucun import cassé).
- `pnpm exec vitest run` vert.
- `pnpm build` vert.
- Recherche finale : aucune occurrence de `ComingSoon`, `Sparkline`, `facturation/Tag`, `ui/tabs`, `ui/table` dans `src/`.

## Contrôle /borg

Non requis.
