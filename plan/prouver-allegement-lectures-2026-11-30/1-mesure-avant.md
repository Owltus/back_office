# Étape 1 — Mesure de référence avant l'audit

## Objectif

Savoir, pour chaque page, combien de requêtes elle part au montage, vers quelles tables, et avec quel poids, sur l'état d'avant l'audit. Sans cette mesure, aucun gain ne peut être prouvé.

## Contexte

Il n'existe aujourd'hui aucune mesure avant/après. La mesure doit se faire sur la base locale, avec le jeu de données du seed (aucune donnée de production), et sur `localhost:3000` uniquement.

## Fichier(s) impacté(s)

- Nouveau : `supabase/snippets/mesure_requetes.sql` (compte pg_stat_statements par texte, delta avant/après).
- Nouveau : `plan/prouver-allegement-lectures-2026-11-30/mesure-avant.md` (tableau produit par cette étape).
- Aucun fichier de l'application n'est modifié.

## Travail à réaliser

### 1. Créer une copie du code d'avant l'audit

Un worktree git sur le commit qui précède le premier commit de l'audit (`git rev-parse 4dc42279^`). Il sert de référence. Il tourne sur un autre port (par exemple 3001), avec la même base locale.

```bash
git worktree add ../back_office-avant <commit-avant-audit>
```

### 2. Mesurer chaque page sur les deux versions

Pour chaque route de la liste (voir `plan/.../9-validation-finale.md`, tableau des pages) :

- ouvrir la page avec le navigateur (outils Chrome sur localhost uniquement) ;
- attendre la fin du chargement initial, sans action ;
- relever les appels REST et RPC (`read_network_requests`) : nombre, noms, et temps.

Les requêtes servies par le cache TanStack ne partent pas : la mesure se fait à froid, en vidant le cache local avant chaque page.

### 3. Mesurer l'effet côté base

Avant et après chaque page : `supabase/snippets/mesure_requetes.sql` lit `pg_stat_statements` et donne le nombre d'appels et les lignes renvoyées par requête. Le delta entre les deux lectures donne le coût d'une page.

Ne pas utiliser `pg_stat_statements_reset()` sans accord : c'est une écriture sur l'état de la base de statistiques.

### 4. Produire le tableau de référence

Un tableau par page : requêtes au montage, lignes lues, temps total, tables touchées. C'est la référence de l'étape 9.

## Ordre d'exécution

1. Créer le worktree de référence.
2. Démarrer les deux versions (ports 3000 et 3001).
3. Mesurer les pages prioritaires (PDJ, RepJour, Rapprochement, Parking, Caisse, Classeur, Planning, Facturation).
4. Écrire le tableau dans `mesure-avant.md`.

## Critère de validation

- Le tableau existe pour toutes les routes de la liste de l'étape 9.
- Chaque page a un nombre de requêtes au montage et une liste de tables.
- Le worktree de référence est supprimé à la fin (`git worktree remove`).
- Aucune requête n'a été envoyée à la production (vérifier l'URL de la base dans `.env` : doit être `127.0.0.1`).

## Contrôle /borg

Non critique (lecture seule).
