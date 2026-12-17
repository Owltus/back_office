-- =============================================================================
-- 06_facturation_versions.test.sql — chaque passage d'une facture gardé
-- (2026-12-17, migration 20261217130000). Base LOCALE ; tout est annulé à la
-- fin. Le trigger des versions est différé (fin de transaction) : il est rendu
-- immédiat ici, chaque appel d'une fonction est alors une « transaction ».
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set constraints all immediate;

select plan(15);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a6200000-0000-4000-8000-00000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'versions-' || x || '@exemple.test', 'x', now(), now()
  from unnest(array['1','2','3']) x;
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a6200000-0000-4000-8000-000000000001', 'versions-1@exemple.test', 'G', 'utilisateur', 'G', 'G'),
  ('a6200000-0000-4000-8000-000000000002', 'versions-2@exemple.test', 'E', 'utilisateur', 'E', 'E');
insert into public.user_page_permissions (user_id, page, level) values
  ('a6200000-0000-4000-8000-000000000001', 'facturation', 'gestion'),
  ('a6200000-0000-4000-8000-000000000002', 'facturation', 'ecriture');
-- Un état de départ NON vide (la soustraction doit le retrouver exactement).
insert into public.facturation_wordpool (code, token, count) values ('ESSAI_A', 'pain', 4);
insert into public.facturation_wordpool_emetteur (issuer, code, token, count) values
  ('siren:essai111', 'ESSAI_A', 'pain', 3),
  ('siren:essai222', 'ESSAI_A', 'pain', 1);
insert into public.facturation_refus (issuer, code, count) values ('siren:essai111', 'ESSAI_Z', 2);
insert into public.facturation_issuers (name, display, count) values
  ('siren:essai111', 'Essai 111', 1),
  ('siren:essai222', 'Essai 222', 1);
insert into public.facturation_issuer_codes (issuer, code, count) values ('siren:essai111', 'ESSAI_A', 1);
-- Les refus doivent être des codes du référentiel des imputations (20261209120000).
insert into public.facturation_ref_imputations (code_analytique, compte) values ('ESSAI_C', '601');
set local session_replication_role = origin;

create function pg_temp.en_tant_que(p_sub text) returns void
language plpgsql as $$
begin
  if p_sub = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('role', 'anon', true);
    return;
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Exécute p_sql sous l'identité, effets GARDÉS ; rend 'ok' ou 'err=SQLSTATE:message'.
create function pg_temp.faire(p_sub text, p_sql text) returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    perform pg_temp.en_tant_que(p_sub);
    execute p_sql;
    v_res := 'ok';
  exception when others then
    v_res := 'err=' || sqlstate || ':' || sqlerrm;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v_res;
end $$;

-- Rend la 1re valeur de p_sql exécuté sous l'identité (effets GARDÉS).
create function pg_temp.valeur(p_sub text, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  perform pg_temp.en_tant_que(p_sub);
  execute p_sql into v;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;

-- Photo de toutes les tables facturation qui apprennent (sans `updated_at`).
create function pg_temp.photo() returns text
language sql as $$
  select concat_ws(' | ',
    coalesce((select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
       from public.facturation_wordpool), ''),
    coalesce((select string_agg(format('%s/%s/%s=%s', issuer, code, token, count), ',' order by issuer, code, token)
       from public.facturation_wordpool_emetteur), ''),
    coalesce((select string_agg(format('%s/%s=%s', issuer, code, count), ',' order by issuer, code)
       from public.facturation_refus), ''),
    coalesce((select string_agg(format('%s/%s=%s', issuer, code, count), ',' order by issuer, code)
       from public.facturation_issuer_codes), ''),
    coalesce((select string_agg(format('%s/%s=%s', name, display, count), ',' order by name)
       from public.facturation_issuers), ''),
    coalesce((select string_agg(format('%s/%s', issuer, code), ',' order by issuer, code)
       from public.facturation_issuer_denylist), ''),
    coalesce((select string_agg(md5(t::text), ',' order by hash)
       from public.facturation_learned_docs t), ''))
$$;

create temp table t_photo (nom text primary key, v text);
insert into t_photo values ('depart', pg_temp.photo());


-- Le même document H appris d'abord FAUX (ESSAI_A), puis corrigé (ESSAI_C).
create function pg_temp.args(p_codes text, p_ligne text) returns text language sql as $$
  select format($q$('essai-vers-00000000000000', 'siren:essai111', 'Essai 111', %s,
    '{"pain":2,"biere":1}'::jsonb, '{}'::jsonb, 'native',
    '[{"code":%s,"montant":10,"mots":{"biere":1},"claire":true,"provenance":"clique"}]'::jsonb,
    '[]'::jsonb, '{}'::jsonb)$q$, p_codes, p_ligne)
$$;
create function pg_temp.g(p_sql text) returns text language sql as $$
  select pg_temp.faire('a6200000-0000-4000-8000-000000000001', p_sql) $$;
-- Même chose sans rien afficher (une ligne « ok » serait lue comme un test).
create function pg_temp.g0(p_sql text) returns void language plpgsql as $$
declare v text := pg_temp.g(p_sql);
begin
  if v <> 'ok' then raise exception 'préparation : %', v; end if;
end $$;

create function pg_temp.versions() returns text language sql as $$
  select coalesce(string_agg(format('%s:%s:%s:%s', version, nature, array_to_string(codes, '+'),
           coalesce(left(empreinte_pdf, 4), '-')), ' ' order by version), '')
    from public.facturation_versions where hash = 'essai-vers-00000000000000' $$;

select pg_temp.g0('select public.facturation_learn_document_v2' || pg_temp.args($$array['ESSAI_A']$$, '"ESSAI_A"'));
select is(pg_temp.versions(), '1:apprentissage:ESSAI_A:-', 'apprendre : version 1');
select is((select created_by::text from public.facturation_versions where hash = 'essai-vers-00000000000000'),
  'a6200000-0000-4000-8000-000000000001', 'la version dit qui a tamponné');

select is(pg_temp.g($$select public.facturation_version_pdf('essai-vers-00000000000000', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$$), 'ok',
  'empreinte du PDF tamponné posée');
select is(pg_temp.versions(), '1:apprentissage:ESSAI_A:aaaa', 'sur la dernière version');

select pg_temp.g0('select public.facturation_reapprendre_document' || pg_temp.args($$array['ESSAI_C']$$, '"ESSAI_C"'));
select is(pg_temp.versions(), '1:apprentissage:ESSAI_A:aaaa 2:apprentissage:ESSAI_C:-',
  'corriger : version 2, la version 1 est gardée');
select is((select count(*)::int from public.facturation_learned_docs where hash = 'essai-vers-00000000000000'), 1,
  'un seul apprentissage');

select pg_temp.g0($$select public.facturation_version_pdf('essai-vers-00000000000000', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')$$);
select pg_temp.g0($$select public.facturation_version_pdf('essai-vers-00000000000000', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')$$);
select pg_temp.g0($$select public.facturation_version_pdf('essai-vers-00000000000000', 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc')$$);
select is(pg_temp.versions(),
  '1:apprentissage:ESSAI_A:aaaa 2:apprentissage:ESSAI_C:bbbb 3:copie:ESSAI_C:cccc',
  'même PDF : rien de plus ; retamponnée sans réapprendre : une copie du même état');

select pg_temp.g0($$select public.facturation_learned_docs_forget('essai-vers-00000000000000')$$);
select is(pg_temp.versions(),
  '1:apprentissage:ESSAI_A:aaaa 2:apprentissage:ESSAI_C:bbbb 3:copie:ESSAI_C:cccc',
  'apprentissage oublié : les versions restent');
select is(pg_temp.g($$select public.facturation_version_pdf('essai-vers-00000000000000', 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd')$$), 'ok',
  'oubliée : l''empreinte d''un nouveau PDF ne crée rien…');
select is(pg_temp.versions(),
  '1:apprentissage:ESSAI_A:aaaa 2:apprentissage:ESSAI_C:bbbb 3:copie:ESSAI_C:cccc 4:copie:ESSAI_C:dddd',
  '… sauf une copie de la dernière version connue');

-- ---------------------------------------------------------------- gardes
select is(pg_temp.faire('a6200000-0000-4000-8000-000000000002',
  $$select public.facturation_version_pdf('essai-vers-00000000000000', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')$$),
  'err=P0001:not authorized', 'écriture (pas gestion) : refusé');
select is(pg_temp.faire('a6200000-0000-4000-8000-000000000001',
  $$select public.facturation_version_pdf('essai-vers-00000000000000', 'pas une empreinte')$$),
  'err=22023:Empreinte invalide', 'empreinte invalide : refusée');
select is(pg_temp.valeur('a6200000-0000-4000-8000-000000000002',
  $$select count(*)::text from public.facturation_versions where hash = 'essai-vers-00000000000000'$$),
  '4', 'lecture au rang 1 : les versions sont lisibles');
select alike(pg_temp.faire('a6200000-0000-4000-8000-000000000001',
  $$insert into public.facturation_versions (hash, version) values ('x', 1)$$),
  'err=42501:%', 'aucune écriture directe, même en gestion');
select alike(pg_temp.faire('a6200000-0000-4000-8000-000000000001',
  $$delete from public.facturation_versions where hash = 'essai-vers-00000000000000'$$),
  'err=42501:%', 'rien ne s''efface');

select * from finish();
rollback;
