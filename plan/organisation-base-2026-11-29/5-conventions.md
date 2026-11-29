# Étape 5 — Conventions écrites dans CLAUDE.md

## Objectif

Écrire les conventions retenues en règles courtes dans `CLAUDE.md`, pour que les prochaines sessions les respectent. Étape finale : ne commence qu'une fois les étapes 1 à 4 terminées.

## Fichier(s) impacté(s)

- `CLAUDE.md` (section Architecture / conventions, déjà présente)

## Travail à réaliser

Ajouter ou mettre à jour, en règles directes, avec un exemple du code existant pour chacune :

- **Accès données** : seul `lib/<module>/service.ts` appelle Supabase. Les composants passent par des hooks. Exemple : `lib/planning/service.ts`.
- **Erreurs** : le service lève une erreur, `messageErreur(err, action)` la traduit. Exemple : `lib/errors.ts`.
- **Clés de cache** : une factory `xKeys` par module, kebab-case, préfixe = nom du module. Exemple : `lib/classeur/keys.ts`.
- **Montants** : `fmtEur` de `lib/format/index.ts`, seule version.
- **Dates** : `toIsoDate` et formats FR de `lib/shared/dates.ts`. Pas de `toLocaleDateString` ni de `padStart` pour les dates ISO.
- **Journal** : `log.error(scope, err)`, préfixe `[scope]` en minuscules.
- **Nommage** : fichiers techniques en anglais (`service`, `types`, `keys`, `store`). Termes métier en français (`facture`, `salarie`, `periode`). Routes en français, nom du module.
- **Glossaire** : `affectation` pour la ligne de planning, `poste` pour le rôle, `shift` réservé à l'interface.
- **Garde et squelette** : une seule garde (`PageGuard`), un seul squelette par page dans `shared/skeleton/`.
- **Tests** : tout flux d'écriture a un test de refus (0 ligne = échec signalé).

Ne pas réécrire le reste de `CLAUDE.md`. Ajouter les règles à côté des conventions existantes, sans les dupliquer.

## Ordre d'exécution

1. Relire les conventions effectivement appliquées après les étapes 1 à 4.
2. Rédiger les règles (une ligne par règle, un exemple chacune).
3. Vérifier que chaque exemple existe encore dans le code.

## Critère de validation

- Chaque règle cite un fichier qui existe.
- Aucune règle ne contredit une autre section de `CLAUDE.md`.
- Une session de test (un écran à créer selon les règles) suit les conventions sans les rappeler.

## Contrôle /borg

Requis (dernière étape du plan) : audit global des incohérences restantes après les étapes 1 à 4, et vérification que les règles écrites correspondent au code réel.
