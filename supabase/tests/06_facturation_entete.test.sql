-- =============================================================================
-- 06_facturation_entete.test.sql — numéro, date et totaux d'une facture posés
-- sur sa dernière version (2026-12-17, migration 20261217140000). Base LOCALE ;
-- tout est annulé à la fin.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set constraints all immediate;

select plan(14);

set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a6300000-0000-4000-8000-00000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'entete-' || x || '@exemple.test', 'x', now(), now()
  from unnest(array['1','2']) x;
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a6300000-0000-4000-8000-000000000001', 'entete-1@exemple.test', 'G', 'utilisateur', 'G', 'G'),
  ('a6300000-0000-4000-8000-000000000002', 'entete-2@exemple.test', 'E', 'utilisateur', 'E', 'E');
insert into public.user_page_permissions (user_id, page, level) values
  ('a6300000-0000-4000-8000-000000000001', 'facturation', 'gestion'),
  ('a6300000-0000-4000-8000-000000000002', 'facturation', 'ecriture');
insert into public.facturation_versions (hash, version, codes) values
  ('essai-entete-1', 1, '{ESSAI_A}'),
  ('essai-entete-1', 2, '{ESSAI_A}');
set local session_replication_role = origin;

create function pg_temp.faire(p_sub text, p_sql text) returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    execute p_sql;
    v_res := 'ok';
  exception when others then
    v_res := 'err=' || sqlstate || ':' || sqlerrm;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v_res;
end $$;

create function pg_temp.g(p_sql text) returns text language sql as $$
  select pg_temp.faire('a6300000-0000-4000-8000-000000000001', p_sql) $$;

select is(
  pg_temp.faire('a6300000-0000-4000-8000-000000000002',
    $$select public.facturation_version_entete('essai-entete-1', 'F-1', '2026-12-10', 52.5, 57.75, true)$$),
  'err=P0001:not authorized',
  'écriture sans gestion : refusé');

select is(
  pg_temp.g($$select public.facturation_version_entete('essai-entete-1', ' ', '2026-12-10', 52.5, 57.75, true)$$),
  'err=22023:En-tête incomplet',
  'numéro vide : refusé');
select is(
  pg_temp.g($$select public.facturation_version_entete('essai-entete-1', 'F-1', null, 52.5, 57.75, true)$$),
  'err=22023:En-tête incomplet',
  'date absente : refusé');
select is(
  pg_temp.g($$select public.facturation_version_entete('essai-entete-1', 'F-1', '2026-12-10', 52.5, null, true)$$),
  'err=22023:En-tête incomplet',
  'TTC absent : refusé');

select is(
  pg_temp.g($$select public.facturation_version_entete('essai-entete-1', ' F-1 ', '2026-12-10', 52.504, 57.75, true)$$),
  'ok', 'la gestion pose l''en-tête');
select is(
  (select format('%s|%s|%s|%s|%s', numero, date_facture, total_ht, total_ttc, entete_xml)
     from public.facturation_versions where hash = 'essai-entete-1' and version = 2),
  'F-1|2026-12-10|52.50|57.75|t',
  'sur la DERNIÈRE version, numéro sans espaces, montants au centime');
select is(
  (select numero from public.facturation_versions where hash = 'essai-entete-1' and version = 1),
  null, 'la version d''avant ne change pas');

select is(
  pg_temp.g($$select public.facturation_version_entete('essai-absente', 'F-1', '2026-12-10', 1, 1, false)$$),
  'ok', 'facture jamais apprise : rien, sans erreur');
select is(
  (select count(*)::int from public.facturation_versions where hash = 'essai-absente'),
  0, 'aucune version créée');

-- Échéance (migration 20261218110000).
select is(
  pg_temp.faire('a6300000-0000-4000-8000-000000000002',
    $$select public.facturation_version_echeance('essai-entete-1', '2027-01-08')$$),
  'err=P0001:not authorized',
  'échéance sans gestion : refusé');
select is(
  pg_temp.g($$select public.facturation_version_echeance('essai-entete-1', '2027-01-08')$$),
  'ok', 'la gestion pose l''échéance');
select is(
  (select format('%s|%s', (select date_echeance from public.facturation_versions where hash = 'essai-entete-1' and version = 2),
                          coalesce((select date_echeance::text from public.facturation_versions where hash = 'essai-entete-1' and version = 1), '-'))),
  '2027-01-08|-',
  'sur la DERNIÈRE version seulement');
select is(
  pg_temp.g($$select public.facturation_version_echeance('essai-entete-1', null)$$),
  'ok', 'null efface');
select is(
  (select date_echeance from public.facturation_versions where hash = 'essai-entete-1' and version = 2),
  null, 'échéance effacée');

select * from finish();
rollback;
