# Étape 4 — Chemin mort dans la configuration de mutation

## Objectif

Rétablir le périmètre du test de mutation : `stryker.config.json` cite un fichier qui n'existe plus, donc ce module sort silencieusement du test.

## Fichier(s) impacté(s)

- `stryker.config.json` (ligne 39 : `src/lib/classeur/llmDemandes.ts`)

## Travail à réaliser

### 1. Comprendre ce qui s'est passé

Historique git : `git log --all --oneline -- src/lib/classeur/llmDemandes.ts` et recherche de renommage (`git log --diff-filter=R`). Deux cas possibles :

- Le module a été renommé : pointer la configuration vers le nouveau chemin.
- Le module a été supprimé volontairement : retirer l'entrée.

### 2. Décider avec l'utilisateur

Si l'intention n'est pas claire à partir de l'historique, arrêter l'étape et demander. Ne pas choisir à sa place.

### 3. Appliquer

Corriger ou retirer l'entrée selon la décision.

## Ordre d'exécution

1. Historique git.
2. Décision (demande à l'utilisateur si nécessaire).
3. Modification du fichier de configuration.

## Critère de validation

- Le fichier `stryker.config.json` ne cite plus aucun chemin absent du dépôt.
- Un run ciblé de Stryker sur le dossier concerné est possible (pas de lancement complet : coût élevé).

## Contrôle /borg

Non requis.
