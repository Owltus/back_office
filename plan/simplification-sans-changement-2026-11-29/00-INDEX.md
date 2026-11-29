# Plan — Simplification sans changement de comportement

## Contexte

Audit de simplification du dépôt (2026-11-29) : trois passes en lecture seule (src/lib et supabase/functions, src/components et src/routes, configuration et outillage). Ce plan ne reprend que les points jugés sûrs (points 1 à 6 du bilan). Les doublons et les points à vérifier restent hors plan, en attente de décision.

Contrainte : aucun changement de comportement observable (mêmes entrées, sorties, effets, messages d'erreur, API publique). Chaque étape est un commit séparé, testé avant et après.

## Angles à clarifier

- Le chemin `stryker.config.json` pointe vers `src/lib/classeur/llmDemandes.ts`, absent du dépôt. Renommé ou supprimé ? Le plan ne le corrige qu'après vérification de l'intention.

## Phases

| #   | Fichier                                        | Phase                                         | Dépend de | Priorité | Effort | Livrable                                     | Critique |
| --- | ---------------------------------------------- | --------------------------------------------- | --------- | -------- | ------ | -------------------------------------------- | -------- |
| 1   | [1-dependances.md](./1-dependances.md)         | Dépendances et plugin Tailwind inutilisés     | —         | P1       | 1h     | package.json et lockfile allégés, build vert |          |
| 2   | [2-fichiers-morts.md](./2-fichiers-morts.md)   | Composants et primitives jamais importés      | —         | P1       | 30 min | 5 fichiers retirés, commentaire corrigé      |          |
| 3   | [3-imports-directs.md](./3-imports-directs.md) | Re-export mort et façades de formatage        | —         | P2       | 1h     | imports pointant vers la source              |          |
| 4   | [4-stryker.md](./4-stryker.md)                 | Chemin mort dans la configuration de mutation | —         | P2       | 30 min | périmètre de mutation rétabli                |          |

## Ordre d'exécution

Les quatre étapes sont indépendantes. Ordre recommandé : 2, 3, 1, 4 (du risque le plus faible au plus visible côté dépendances).

## Architecture cible

Pas de changement d'architecture. Moins de fichiers, moins de paquets, mêmes chemins d'exécution.

## Fichiers impactés (résumé)

| Couche        | Fichiers modifiés                                                                  | Fichiers nouveaux |
| ------------- | ---------------------------------------------------------------------------------- | ----------------- |
| Configuration | package.json, pnpm-lock.yaml, stryker.config.json, .prettierignore                 | 0                 |
| Interface     | src/routes/index.tsx (commentaire), 6 composants retirés, 3 à 5 imports repointés  | 0                 |
| Lib           | src/lib/classeur/restauration.ts, src/lib/parking/format.ts, src/lib/pdj/format.ts | 0                 |

| **Total** | **~15 modifiés** | **0 nouveau** |

## Règles de validation pour chaque étape

- `pnpm exec tsc --noEmit` sans erreur.
- `pnpm exec vitest run` sur les dossiers touchés, puis la suite complète avant le commit.
- `pnpm build` vert.
- Un commit par étape, via `pnpm commit`, aucun push sans demande explicite.
- Aucune migration SQL et aucune fonction Edge dans ce plan : pas de livraison prod nécessaire autre qu'un `push` de la branche.
