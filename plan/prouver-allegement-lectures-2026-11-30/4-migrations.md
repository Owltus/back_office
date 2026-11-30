# Étape 4 — Migrations : test individuel, équivalence, grants

## Objectif

Chaque migration de l'audit est testée seule, son effet est prouvé, et ses droits sont minimaux. Une migration qui ne passe pas un test ne part pas.

## Contexte

Quatre migrations ont été écrites le 2026-11-30 :

- `20261130100000_pdj_addon_revenus_distincts.sql` : vue, `security_invoker`, lecture pour `authenticated`. Commitée, non livrée.
- `20261130103000_repjour_dashboard_pickup_leger.sql` : remplace `rapportsDuMois` dans `repjour_dashboard`. Le rapport de conformité indique qu'elle n'a pas été testée individuellement. Elle a été rejouée avec `db:reset`, mais sans comparaison de sortie avec l'ancienne définition.
- `20261130110000_parking_annees_arrivees.sql` : fonction `parking_annees_arrivees`. Testée par `db:reset`. Corrigée deux fois (`extract` puis `date_part` ne marchaient pas : la colonne de la vue est du texte `AAAA-MM-JJ`).
- `20261130120000_planning_usage_motifs.sql` : fonction `planning_usage_motifs`, `service_role` accordé sans besoin.

Divergence à trancher ici : la vue Parking `parking_arrivals_agg` accorde `INSERT`, `UPDATE`, `DELETE`, `MAINTAIN` à `authenticated` (migration baseline). Préexistant, mais contraire au principe du moindre privilège.

## Fichier(s) impacté(s)

- Nouveau : `supabase/tests/06_perf_audit_2026_11_30.test.sql` (pgTAP).
- Nouveau : `supabase/migrations/20261130130000_grants_audit_2026_11_30.sql` (retrait des privilèges en trop, par ajout seulement, sans `DROP`).
- Modifié : `supabase/migrations/20261130120000_planning_usage_motifs.sql` (retirer `service_role` si l'app ne l'utilise pas).

## Travail à réaliser

### 1. Test individuel de chaque migration

Pour chacune des quatre, dans une base propre :

- `supabase db reset` (local) ;
- vérifier que la migration s'applique sans erreur et qu'elle est idempotente (la rejouer ne casse rien) ;
- vérifier l'objet créé et ses droits (`information_schema.role_table_grants`, `pg_proc.proconfig`).

### 2. Équivalence pour `repjour_dashboard`

Un test pgTAP qui, dans une transaction annulée :

- insère un jeu de `daily_reports` et de `forecast_days` connu ;
- appelle la RPC avant (définition de `20261031160000_repjour_ht.sql`) et après (`20261130103000`) ;
- compare tous les champs sauf `rapportsDuMois`, qui doit contenir les seuls champs `day_of_month` et `pm_room_revenue` pour les jours jusqu'au jour affiché.

Pour avoir les deux définitions dans le même test, charger l'ancienne définition sous un autre nom de fonction.

### 3. Vérification de la vue distincte

Un test qui vérifie `sum(nb) = count(*)` de la table `pdj_addon_production` et que le nombre de lignes de la vue est le nombre de couples (code, revenu) distincts.

### 4. Grants

- Retirer `INSERT`, `UPDATE`, `DELETE`, `MAINTAIN` à `authenticated` sur `parking_arrivals_agg` (migration additive).
- Retirer `service_role` de `planning_usage_motifs` si `grep` confirme qu'aucun appel ne passe par la clé de service.
- Test pgTAP : aucun privilège d'écriture sur les vues de l'audit, et `anon` n'a aucun privilège sur les quatre objets.

### 5. Ordre de livraison écrit

Pour chaque migration : la base doit partir avant le site, sauf si le site a un repli. Ce tableau de dépendances est écrit dans l'étape 9 et vérifié avant le premier `livrer.bat`.

## Ordre d'exécution

1. Test individuel des quatre migrations (`db:reset` après chaque ajout).
2. Écrire `06_perf_audit_2026_11_30.test.sql` et le faire passer (`pnpm test:db`).
3. Écrire la migration de grants, la tester, et retirer `service_role` si confirmé.
4. Lister l'ordre de livraison.

## Critère de validation

- `pnpm test:db` vert, avec `06_perf_audit_2026_11_30.test.sql` inclus.
- `pnpm exec supabase db query --local` confirme les grants attendus.
- Une migration qui ne passe pas est corrigée avant tout autre travail.

## Contrôle /borg

Critique : migrations, grants et RPC. À relire : `security invoker`, `search_path`, et l'absence de `DROP` (règle de livraison : retirer ne se fait qu'à la livraison suivante, avec `SUPPRIMER`).
