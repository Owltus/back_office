-- =============================================================================
-- 06_perf_audit_2026_11_30.test.sql — garanties des quatre objets ajoutés par
-- l'audit des lectures du 2026-11-30 (plan prouver-allegement-lectures-2026-11-30,
-- étape 4). Base locale uniquement.
--
-- Ce qui est vérifié :
--   - vues en security_invoker et fonctions en search_path vide ;
--   - droits : anon ne peut rien ; authenticated ne lit que ce qu'il doit ;
--   - la vue distincte redonne exactement les lignes de la table (sum(nb) = count) ;
--   - la RPC des années redonne les années de la vue ;
--   - la RPC des motifs redonne les jours et les motifs de la table.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

-- ------------------------------------------------------------ vues -----------
select is(
  (select coalesce(reloptions::text, '') from pg_class
    where relname = 'pdj_addon_revenus_distincts' and relnamespace = 'public'::regnamespace),
  '{security_invoker=true}', 'pdj_addon_revenus_distincts : security_invoker');

select is(
  (select coalesce(reloptions::text, '') from pg_class
    where relname = 'parking_arrivals_agg' and relnamespace = 'public'::regnamespace),
  '{security_invoker=true}', 'parking_arrivals_agg : security_invoker');

-- ------------------------------------------------------------ fonctions ------
select ok(
  (select 'search_path=""' = any(proconfig) from pg_proc
    where proname = 'parking_annees_arrivees' and pronamespace = 'public'::regnamespace),
  'parking_annees_arrivees : search_path vide');

select ok(
  (select 'search_path=""' = any(proconfig) from pg_proc
    where proname = 'planning_usage_motifs' and pronamespace = 'public'::regnamespace),
  'planning_usage_motifs : search_path vide');

-- ------------------------------------------------------------ droits anon ----
select is(
  has_table_privilege('anon', 'public.pdj_addon_revenus_distincts', 'select'),
  false, 'anon ne lit pas la vue des tarifs PDJ');

select is(
  has_table_privilege('anon', 'public.parking_arrivals_agg', 'select'),
  false, 'anon ne lit pas la vue Parking');

select is(
  has_function_privilege('anon', 'public.parking_annees_arrivees()', 'execute'),
  false, 'anon n''exécute pas parking_annees_arrivees');

select is(
  has_function_privilege('anon', 'public.planning_usage_motifs()', 'execute'),
  false, 'anon n''exécute pas planning_usage_motifs');

-- ------------------------------------------------------------ droits écriture
select is(
  has_table_privilege('authenticated', 'public.parking_arrivals_agg', 'insert')
    or has_table_privilege('authenticated', 'public.parking_arrivals_agg', 'update')
    or has_table_privilege('authenticated', 'public.parking_arrivals_agg', 'delete'),
  false, 'authenticated ne modifie pas la vue Parking');

select is(
  has_table_privilege('authenticated', 'public.pdj_addon_revenus_distincts', 'insert')
    or has_table_privilege('authenticated', 'public.pdj_addon_revenus_distincts', 'update')
    or has_table_privilege('authenticated', 'public.pdj_addon_revenus_distincts', 'delete'),
  false, 'authenticated ne modifie pas la vue des tarifs PDJ');

select is(
  has_function_privilege('service_role', 'public.planning_usage_motifs()', 'execute'),
  false, 'service_role n''exécute pas planning_usage_motifs (retiré)');

-- ------------------------------------------------------------ cohérence ------
select is(
  (select sum(nb)::bigint from public.pdj_addon_revenus_distincts),
  (select count(*) from public.pdj_addon_production),
  'vue distincte : sum(nb) = nombre de lignes de la table');

select is(
  (select coalesce(string_agg(annee::text, ',' order by annee), '')
     from public.parking_annees_arrivees()),
  (select coalesce(string_agg(distinct left(start_date, 4), ',' order by left(start_date, 4)), '')
     from public.parking_arrivals_agg),
  'parking_annees_arrivees : mêmes années que la vue');

select is(
  (select count(*) from public.planning_usage_motifs()),
  (select count(distinct motif_id) from public.planning_absences)::bigint,
  'planning_usage_motifs : un motif par motif distinct de la table');

select finish();
rollback;
