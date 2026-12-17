-- =============================================================================
-- 06_facturation_xml.test.sql — le XML d'une facture électronique et ses
-- données rangées, gardés pour plus tard (2026-12-17, migration 20261217160000). Base LOCALE ;
-- tout est annulé à la fin.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set constraints all immediate;

select plan(12);

set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a6400000-0000-4000-8000-00000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'xmlt-' || x || '@exemple.test', 'x', now(), now()
  from unnest(array['1','2']) x;
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a6400000-0000-4000-8000-000000000001', 'xmlt-1@exemple.test', 'G', 'utilisateur', 'G', 'G'),
  ('a6400000-0000-4000-8000-000000000002', 'xmlt-2@exemple.test', 'E', 'utilisateur', 'E', 'E');
insert into public.user_page_permissions (user_id, page, level) values
  ('a6400000-0000-4000-8000-000000000001', 'facturation', 'gestion'),
  ('a6400000-0000-4000-8000-000000000002', 'facturation', 'ecriture');
insert into public.facturation_versions (hash, version, codes) values
  ('essai-xmlt-1', 1, '{ESSAI_A}'),
  ('essai-xmlt-1', 2, '{ESSAI_A}');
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
  select pg_temp.faire('a6400000-0000-4000-8000-000000000001', p_sql) $$;

select is(
  pg_temp.faire('a6400000-0000-4000-8000-000000000002',
    $$select public.facturation_noter_xml('essai-xmlt-1', '{"version":1}', '<x/>')$$),
  'err=P0001:not authorized', 'écriture sans gestion : refusé');
select is(
  pg_temp.g($$select public.facturation_noter_xml('essai-xmlt-1', '[]', '<x/>')$$),
  'err=22023:Données invalides', 'données qui ne sont pas un objet : refusé');
select is(
  pg_temp.g($$select public.facturation_noter_xml('essai-xmlt-1', '{"version":1}', '')$$),
  'err=22023:Données invalides', 'XML vide : refusé');
select is(
  pg_temp.g($$select public.facturation_noter_xml('essai-absente', '{"version":1}', '<x/>')$$),
  'ok', 'facture jamais tamponnée : rien, sans erreur');
select is(
  (select count(*)::int from public.facturation_xml where hash = 'essai-absente'),
  0, 'rien gardé pour elle');
select is(
  pg_temp.g($$select public.facturation_noter_xml('essai-xmlt-1', '{"version":1,"a":1}', '<x>1</x>')$$)
  || pg_temp.g($$select public.facturation_noter_xml('essai-xmlt-1', '{"version":1,"a":2}', '<x>2</x>')$$),
  'okok', 'la gestion garde, puis remplace');
select is(
  (select format('%s|%s|%s', count(*), max(donnees->>'a'), max(xml)) from public.facturation_xml where hash = 'essai-xmlt-1'),
  '1|2|<x>2</x>', 'une ligne par facture, la dernière');
select is(
  pg_temp.faire('a6400000-0000-4000-8000-000000000002',
    $$select 1 / (case when (select count(*) from public.facturation_xml) > 0 then 0 else 1 end)$$),
  'ok', 'lecture réservée à la gestion');

select is(
  pg_temp.g($$select public.facturation_noter_xml('essai-xmlt-1', '{"version":1,"paiement":{"echeance":"2027-01-15"}}', '<x/>')$$),
  'ok', 'échéance lisible : gardée');
select is(
  (select string_agg(version || '=' || coalesce(date_echeance::text, 'null'), ' ' order by version)
     from public.facturation_versions where hash = 'essai-xmlt-1'),
  '1=null 2=2027-01-15', 'l''échéance va sur la dernière version seule');
select is(
  pg_temp.g($$select public.facturation_noter_xml('essai-xmlt-1', '{"version":1,"paiement":{"echeance":"bientôt"}}', '<x/>')$$),
  'ok', 'échéance illisible : rien d''écrit en erreur');
select is(
  (select coalesce(date_echeance::text, 'null') from public.facturation_versions
    where hash = 'essai-xmlt-1' and version = 2),
  'null', 'une échéance illisible n''est pas gardée');

select * from finish();
rollback;
