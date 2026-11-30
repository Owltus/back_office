# Plan — Prouver que les lectures sont allégées, page par page

## Contexte

L'audit du 2026-11-30 a produit une trentaine de commits qui réduisent les lectures Supabase (tarifs PDJ en vue distincte, années Parking en RPC, Rapprochement en plage, compteur de motifs en RPC, lectures paresseuses en facturation, etc.). Le code lit moins, mais rien ne le prouve à l'écran : aucun test ne compte les requêtes d'une page, aucune mesure avant/après n'existe, et plusieurs migrations ne sont ni testées une à une ni livrées.

Ce plan transforme « le code semble allégé » en « chaque page charge ce qu'elle affiche, et on le mesure ». Il sert aussi de liste de contrôle : chaque étape se valide par une commande ou une mesure, et se coche.

Définition d'une page allégée, à valider avant l'étape 1 :

- au montage, aucune lecture non bornée (pas d'historique, pas de table entière pour un total) ;
- aucun `select('*')` ni colonne non affichée sur le chemin d'une page ;
- un total ou une moyenne se calcule dans la base quand l'écran n'affiche que ce résultat ;
- pas de relecture au retour d'onglet plus fréquente qu'une fois par minute, sauf donnée réellement périmée ;
- nombre de requêtes au montage borné et mesuré.

Logs de référence (à garder en tête) : timeouts `canceling statement due to statement timeout` sur `pdj_service_dates`, `pdj_breakfasts`, `daily_reports_occ`, `rapro_occupancy`, `get_my_access` ; réplication realtime en file d'attente (`queue_timeout`) ; base redémarrée à 14:25 UTC ; `/token` en 504 pendant la panne. Chaque point de ces logs doit être soit supprimé, soit borné, soit expliqué dans l'étape 9.

## Angles à clarifier

- **Divergence sur `fetchBudget`** : le rapport de conformité dit que `AnalytiqueMoisBoard` lit `fetchBudget` (`select *`) ; le rapport par page dit que cette page passe par la RPC `repjour_analytique_mensuelle`. À trancher par grep avant l'étape 5.
- **Divergence sur les `select-etoile` restants** : le commit `fc10fa2d` annonce des colonnes explicites, mais le garde-fou signale encore `daily.ts`, `orchestrator.ts` et `recipients.ts`. Est-ce un chemin de page ou du code mort ? À trancher à l'étape 2.
- **Migration PDJ non livrée** : `fetchRevenusAddon` dépend de la vue `pdj_addon_revenus_distincts` et n'a pas de repli. Ordre de livraison à décider (base avant site) ou repli à ajouter.
- **Realtime** : CLAUDE.md dit que `DashboardBoard` et `ParkingBoard` ont un abonnement. Faux pour `DashboardBoard` (retiré le 2026-09-06). À corriger dans l'étape 8.
- **Relecture planning au retour d'onglet** : écart de 2 s, alors que CLAUDE.md fixe une relecture au plus une fois par minute. Faut-il appliquer la règle au planning ?
- **Feuille de caisse persistée** : `caisseKeys.sheet` contient `comment` et `operator_initials`, et n'est pas exclue du cache disque. À décider : exclure ou accepter.
- **Garde-fou aveugle** : il ne voit ni `fetchAbsencesSalarie` (un `eq` sans date), ni `fetchDailyAgg('2000-01-01','2100-12-31')` (des bornes qui ne bornent rien), ni les lectures par constante de `select`. Voir l'étape 2.
- **Suppressions sans contrôle** : `deleteCaution` et trois suppressions RepJour passent pour réussies même si la RLS les refuse. Correction à faire, pas une question.

## Phases

| #   | Fichier                                                                    | Phase                                                   | Dépend de | Priorité | Effort | Livrable                                             | Critique |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------- | --------- | -------- | ------ | ---------------------------------------------------- | -------- |
| 1   | [1-mesure-avant.md](./1-mesure-avant.md)                                   | Mesure de référence avant l'audit, page par page        | —         | P0       | 2 h    | tableau de référence des requêtes par page           |          |
| 2   | [2-garde-fou.md](./2-garde-fou.md)                                         | Garde-fou : doublons, constantes, plages, select-etoile | —         | P0       | 1 j    | garde qui voit les 8 angles morts                    |          |
| 3   | [3-tests-comptage.md](./3-tests-comptage.md)                               | Tests qui comptent les requêtes par page                | 2         | P0       | 1 j    | un test de comptage par page prioritaire             |          |
| 4   | [4-migrations.md](./4-migrations.md)                                       | Migrations : test individuel, équivalence, grants       | —         | P0       | 1 j    | 4 migrations testées, pgTAP ajouté                   | ⚠        |
| 5   | [5-repjour-pdj.md](./5-repjour-pdj.md)                                     | RepJour et PDJ : bande, historique, seuil               | 2, 4      | P1       | 2 j    | pages RepJour et PDJ conformes à la mesure           |          |
| 6   | [6-rapro-caisse-parking.md](./6-rapro-caisse-parking.md)                   | Rapprochement, caisse, Parking                          | 2, 4      | P1       | 2 j    | Rapprochement en une plage, caisse et Parking bornés |          |
| 7   | [7-classeur-planning-facturation.md](./7-classeur-planning-facturation.md) | Classeur, planning, facturation, galaxie                | 2, 4      | P1       | 3 j    | pages classeur, planning, facturation conformes      |          |
| 8   | [8-conformite.md](./8-conformite.md)                                       | Conformité : suppressions, clés, textes, doc, code mort | 5, 6, 7   | P1       | 1 j    | écritures vérifiées, doc à jour, code mort retiré    |          |
| 9   | [9-validation-finale.md](./9-validation-finale.md)                         | Mesure après, comparaison, logs, livraison              | 1 à 8     | P0       | 1 j    | tableau avant/après, checklist des logs, livraison   | ⚠        |

## Ordre d'exécution

1. Étapes 1 et 2 en parallèle (mesure et garde-fou sont indépendantes).
2. Étape 3 (tests de comptage) une fois le garde-fou stabilisé.
3. Étape 4 (migrations) avant toute page qui en dépend.
4. Étapes 5, 6 et 7 en parallèle (trois domaines, fichiers disjoints).
5. Étape 8 (conformité), puis étape 9 (validation et livraison).

Chaque étape se valide avant la suivante, avec la commande de son critère. Pas de passage sur un critère non vérifié.

## Architecture cible

Aucun changement d'architecture. Ce qui change : des lectures plus étroites, des totaux calculés en base là où l'écran n'affiche qu'un résultat, des tests qui comptent les requêtes, et une mesure avant/après reproductible.

## Fichiers impactés (résumé)

| Couche             | Fichiers modifiés                                                                                    | Fichiers nouveaux                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Garde-fou et tests | `src/lib/lectures/garde.ts`, `garde.test.ts`, `connus.ts`, un test par page                          | tests de comptage                                                                          |
| Pages              | `src/components/repjour`, `pdj`, `rapro`, `caisse`, `parking`, `classeur`, `planning`, `facturation` | aucun                                                                                      |
| Services           | `src/lib/*/service.ts` concernés                                                                     | aucun                                                                                      |
| Base               | migrations 20261130* (revues)                                                                        | `06_perf_audit_2026_11_30.test.sql` (pgTAP) et une migration de grants pour la vue Parking |
| Mesure             | aucun                                                                                                | un script de mesure dans `supabase/snippets/`                                              |

| **Total** | **environ 40 modifiés** | **environ 6 nouveaux** |
