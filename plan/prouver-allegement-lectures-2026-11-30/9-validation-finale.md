# Étape 9 — Validation finale : mesure après, comparaison, logs, livraison

## Objectif

Prouver, page par page, que le résultat est celui annoncé, comparer avec la mesure de référence, vérifier que chaque point des logs de production est traité, et livrer dans le bon ordre.

## Contexte

Cette étape clôt le plan. Elle ne doit pas commencer tant que les étapes 1 à 8 ne sont pas validées une par une. La livraison en production est une décision de l'utilisateur : `livrer.bat` (ou `scripts/livrer.mjs`) avec accord explicite, et l'ordre base, fonctions, site.

## Fichier(s) impacté(s)

- `plan/prouver-allegement-lectures-2026-11-30/mesure-apres.md` (nouveau : même tableau que l'étape 1)
- `plan/prouver-allegement-lectures-2026-11-30/checklist-logs.md` (nouveau : une ligne par point des logs)

## Travail à réaliser

### 1. Mesure après

Refaire la mesure de l'étape 1, sur la même base locale, sur les mêmes pages, à froid. Remplir le tableau « avant / après » : requêtes au montage, tables touchées, lignes lues, temps.

### 2. Tableau de bord des pages

Pour chaque page, un verdict : atteint (le budget de l'étape 3 est tenu), partiel (une réserve précise), ou non atteint (à reprendre).

| Page                      | Avant     | Après     | Budget tenu ? | Réserve |
| ------------------------- | --------- | --------- | ------------- | ------- |
| /repjour                  | à remplir | à remplir |               |         |
| /repjour/analytique       |           |           |               |         |
| /repjour/analytique/$y/$m |           |           |               |         |
| /gestion                  |           |           |               |         |
| /comptes                  |           |           |               |         |
| /profil                   |           |           |               |         |
| /pdj                      |           |           |               |         |
| /pdj/analytique           |           |           |               |         |
| /pdj/analytique/$y/$m     |           |           |               |         |
| /parking                  |           |           |               |         |
| /parking/analytique       |           |           |               |         |
| /parking/analytique/$y/$m |           |           |               |         |
| /literie                  |           |           |               |         |
| /rapro                    |           |           |               |         |
| /rapro/analytique         |           |           |               |         |
| /rapro/analytique/$y/$m   |           |           |               |         |
| /caisse                   |           |           |               |         |
| /caisse/analytique        |           |           |               |         |
| /caisse/analytique/$y/$m  |           |           |               |         |
| /classeur                 |           |           |               |         |
| /classeur/$id             |           |           |               |         |
| /classeur/$id/$chapitre   |           |           |               |         |
| /planning (mois, semaine) |           |           |               |         |
| /planning/fiche           |           |           |               |         |
| /facturation              |           |           |               |         |
| /facturation/galaxie      |           |           |               |         |
| /affichage                |           |           |               |         |

### 3. Checklist des logs

Chaque point des logs de production est une ligne de `checklist-logs.md` :

- timeouts sur `pdj_service_dates`, `pdj_breakfasts`, `daily_reports_occ`, `rapro_occupancy`, `get_my_access` : pour chacun, la requête qui le causait (avant), ce qui la remplace (après), et la mesure qui le prouve ;
- `queue_timeout` du réplicateur realtime : vérifier que seule `parking_reservations` est publiée et écoutée (`grep` et `pg_publication_tables`) ;
- `/token` en 504 pendant la coupure : vérifier que `lireSession` et la reprise backend ne relancent pas tout le cache (étape 7, planning, et `AppAuthGate`) ;
- base redémarrée à 14:25 UTC : hors code, à consigner comme événement d'infrastructure.

### 4. Tests complets

- `pnpm exec tsc --noEmit` : vide.
- `pnpm exec vitest run` : tout vert.
- `pnpm test:db` : tout vert, avec `06_perf_audit_2026_11_30.test.sql`.
- `pnpm exec vitest run src/lib/lectures` : tout vert, liste des cas connus à jour.
- `pnpm build` : passe.

### 5. Ordre de livraison (à respecter)

1. Base : migrations de l'audit, dans l'ordre de date, via `livrer.bat`, après le test de chacune (étape 4).
2. Fonctions Edge : aucune modification prévue (vérifier).
3. Site : code. Les pages qui appellent une RPC doivent trouver la RPC en base. Repli : si une RPC manque, le code garde l'ancien chemin, ou le site ne part pas.
4. Étiquette git `prod` après le site.

Décision à prendre : la migration des tarifs PDJ est commitée et non livrée. Avant la livraison du site, vérifier que `fetchRevenusAddon` tient sans la vue (repli) ou livrer la base d'abord.

### 6. Bilan

Un bilan final pour l'utilisateur : tableau avant/après, checklist des logs, et ce qui reste (les réserves).

## Ordre d'exécution

1. Mesure après (point 1).
2. Tableau (point 2) et checklist (point 3).
3. Tests complets (point 4).
4. Accord de l'utilisateur sur la livraison.
5. Livraison (point 5), puis mesure en production en lecture seule si l'utilisateur le demande.

## Critère de validation

- Chaque page du tableau a un verdict daté.
- Chaque ligne de la checklist des logs est soit fermée (avec sa mesure), soit une réserve explicite.
- La livraison ne part qu'avec l'accord explicite de l'utilisateur.

## Contrôle /borg

Critique : livraison en production. Aucune livraison sans accord écrit de l'utilisateur, et sans la vérification de l'ordre base puis site.
