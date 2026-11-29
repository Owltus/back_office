# Plan — Organisation de la base

## Contexte

L'application a été construite session après session, sans conception d'ensemble. Chaque session a ajouté sa partie sans relire les précédentes. Résultat : plusieurs façons de faire la même chose (erreurs, dates, montants, accès à la base), des modules éparpillés, quelques fichiers très gros, et des flux critiques sans filet de tests.

Le plan vise une base propre et cohérente, sans casser ce qui marche. Chaque étape laisse l'application fonctionnelle, et les changements de comportement sont isolés et validés à part.

Source : audit du 2026-11-29 (six passes en lecture seule : cartographie, nommage, stack, performance, robustesse et sécurité, tests).

## Angles à clarifier

- **Changements de comportement** : valider ou exclure les points listés dans l'étape 2 (écritures refusées désormais signalées, montants unifiés, plafond des cautions).
- **Validation** : retirer `zod` (un seul usage) ou l'étendre comme norme de validation ?
- **Langue** : valider le glossaire (`facture`, `affectation`, `poste`, `shift` réservé à l'interface) et la règle FR/EN (technique en anglais, métier en français).
- **Renommages facultatifs** : `invoice` vers `facture`, `repjour` vers `report`, faut-il les faire ou les laisser ?

## Phases

| #   | Fichier                                    | Phase                                                                             | Dépend de | Priorité | Effort      | Livrable                                                         | Critique |
| --- | ------------------------------------------ | --------------------------------------------------------------------------------- | --------- | -------- | ----------- | ---------------------------------------------------------------- | -------- |
| 0   | [0-filets.md](./0-filets.md)               | Filets de sécurité : tests avant tout changement                                  | —         | P0       | 3 j         | Deno en livraison, couverture mesurée, tests des flux sans filet |          |
| 1   | [1-deplacements.md](./1-deplacements.md)   | Déplacements et renommages purs (sans logique)                                    | 0         | P1       | 1 j         | Modules regroupés, aucun comportement changé                     |          |
| 2   | [2-une-facon.md](./2-une-facon.md)         | Une seule façon de faire (accès données, erreurs, montants, dates, journal, clés) | 0, 1      | P1       | 5 j         | Un seul helper par besoin, bugs silencieux corrigés              |          |
| 3   | [3-gros-fichiers.md](./3-gros-fichiers.md) | Découpage des gros fichiers et des boards, sous filet                             | 0, 2      | P2       | 5 j et plus | Fichiers de moins de 1000 lignes, responsabilités séparées       |          |
| 4   | [4-dedoublonnage.md](./4-dedoublonnage.md) | Copies Deno, renommages facultatifs, archive des scripts SQL                      | 0         | P2       | 2 j         | Copies protégées par test, scripts rangés                        |          |
| 5   | [5-conventions.md](./5-conventions.md)     | Conventions écrites dans CLAUDE.md                                                | 1 à 4     | P1       | 0,5 j       | Règles courtes, respectées par les prochaines sessions           | ⚠        |

## Ordre d'exécution

Séquentiel : 0, puis 1, puis 2, puis 3 et 4 (indépendantes entre elles). L'étape 5 clôt le plan.

Chaque étape est un ou plusieurs commits séparés, validés par les tests du périmètre, puis la suite complète avant commit.

## Architecture cible

Structure actuelle conservée. Modules métier dans `src/lib/<module>/` avec `service.ts` (seul à toucher Supabase), `keys.ts`, `types.ts`. Composants métier dans `src/components/<module>/`, transverses dans `src/components/shared/`. Routes minces dans `src/routes/`.

```
src/
  components/<module>/   vues et boards (hooks de données extraits)
  components/shared/     transverses (pas de métier)
  lib/<module>/          service.ts, keys.ts, types.ts, règles pures
  lib/shared/            dates, formats, validations partagées
  lib/errors.ts          messageErreur unique
  lib/log.ts             journal [domaine]
  routes/                une route = un module, nom en français
```

Tables SQL inchangées (les renommer touche aux migrations).

## Fichiers impactés (résumé)

| Couche         | Fichiers modifiés                         | Fichiers nouveaux                                          |
| -------------- | ----------------------------------------- | ---------------------------------------------------------- |
| Tests          | ~25                                       | ~20                                                        |
| Lib            | ~60                                       | 3 (`errors.ts`, `log.ts`, `lib/shared/dates.ts` si absent) |
| Composants     | ~80                                       | 0 à 10 (hooks extraits)                                    |
| Edge Functions | ~10                                       | 2 (`_shared`)                                              |
| Configuration  | 3 (`package.json`, `vitest`, `CLAUDE.md`) | 0                                                          |

| **Total** | **~180 modifiés** | **~35 nouveaux** |

## Règles de validation (toutes étapes)

- `pnpm exec tsc --noEmit` sans erreur.
- `pnpm exec vitest run` sur le périmètre, puis la suite complète avant commit.
- `pnpm build` vert à chaque étape de la phase 1 et à la fin de chaque phase.
- Un commit par changement, via `pnpm commit`. Aucun push sans demande explicite.
- Aucune migration SQL dans ce plan (sauf demande et validation séparées).
