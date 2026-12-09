-- =============================================================================
-- 06_facturation_tampon.test.sql — emplacement du tampon par fournisseur et
-- SIREN vus (plan facturation-seance-tampon-2026-12-09, étape 3 ; migration
-- 20261209140000). Base LOCALE seulement.
--
-- Comptes et données créés DANS la transaction (annulée à la fin) : le test
-- tourne aussi sur une copie de la prod. Chaque geste sur les émetteurs
-- s'exécute dans une sous-transaction ANNULÉE (`pg_temp.apres`).
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(30);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a7100000-0000-4000-8000-00000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'tampon-' || x || '@exemple.test', 'x', now(), now()
  from unnest(array['1','2','3','4']) x;
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a7100000-0000-4000-8000-000000000001', 'tampon-1@exemple.test', 'G', 'utilisateur', 'G', 'G'),
  ('a7100000-0000-4000-8000-000000000002', 'tampon-2@exemple.test', 'E', 'utilisateur', 'E', 'E'),
  ('a7100000-0000-4000-8000-000000000003', 'tampon-3@exemple.test', 'L', 'utilisateur', 'L', 'L');
insert into public.user_page_permissions (user_id, page, level) values
  ('a7100000-0000-4000-8000-000000000001', 'facturation', 'gestion'),
  ('a7100000-0000-4000-8000-000000000002', 'facturation', 'ecriture'),
  ('a7100000-0000-4000-8000-000000000003', 'facturation', 'lecture');
-- Fiches d'émetteurs (regrouper exige qu'elles existent).
insert into public.facturation_issuers (name, display, count) values
  ('siren:tampon01', 'Tampon Un', 1),
  ('siren:tampon02', 'Tampon Deux', 1),
  ('siren:tampon03', 'Tampon Trois', 1);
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

-- Rend la 1re valeur de p_sql sous l'identité (effets gardés).
create function pg_temp.lire(p_sub text, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  begin
    perform pg_temp.en_tant_que(p_sub);
    execute p_sql into v;
  exception when others then
    v := 'err=' || sqlstate || ':' || sqlerrm;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;

-- Joue p_sqls sous l'identité, puis p_final en postgres, dans une
-- sous-transaction ANNULÉE ; rend la 1re valeur de p_final (ou l'erreur).
create function pg_temp.apres(p_sub text, p_sqls text[], p_final text) returns text
language plpgsql as $$
declare v text; s text;
begin
  begin
    foreach s in array p_sqls loop
      perform pg_temp.en_tant_que(p_sub);
      execute s;
      perform set_config('role', 'postgres', true);
      perform set_config('request.jwt.claims', '', true);
    end loop;
    execute p_final into v;
    raise exception using errcode = 'P0T01', message = coalesce(v, '<null>');
  exception
    when sqlstate 'P0T01' then v := sqlerrm;
    when others then v := 'err=' || sqlstate || ':' || sqlerrm;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;

-- Photo de l'emplacement et des SIREN vus des émetteurs de test.
create function pg_temp.photo() returns text
language sql as $$
  select concat_ws(' ; ',
    coalesce((select string_agg(format('%s:p%s x%s y%s e%s', issuer_key, page, x, y, echelle), ',' order by issuer_key)
       from public.facturation_tampon_emplacements where issuer_key like 'siren:tampon%'), '-'),
    coalesce((select string_agg(format('%s/%s', issuer_key, siren), ',' order by issuer_key, siren)
       from public.facturation_sirens_vus where issuer_key like 'siren:tampon%'), '-'))
$$;

-- --------------------------------------------------------------- droits ---
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon01', 0, 0.5, 0.25, 0.4,
      array['111111118', '222222226', 'pas-un-siren', '111111118'])$$),
  'ok', 'gestion : retenir un emplacement');
select is(pg_temp.photo(),
  'siren:tampon01:p0 x0.5 y0.25 e0.4 ; siren:tampon01/111111118,siren:tampon01/222222226',
  'emplacement écrit ; SIREN bien formés seulement, sans doublon');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000002',
  $$select public.facturation_tampon_retenir('siren:tampon01', 1, 0.1, 0.1, 0.4, null)$$),
  'err=P0001:not authorized', 'écriture (pas gestion) : refusé');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000003',
  $$select public.facturation_tampon_retenir('siren:tampon01', 1, 0.1, 0.1, 0.4, null)$$),
  'err=P0001:not authorized', 'lecture seule : refusé');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000004',
  $$select public.facturation_tampon_retenir('siren:tampon01', 1, 0.1, 0.1, 0.4, null)$$),
  'err=P0001:not authorized', 'compte sans profil : refusé');
select is(pg_temp.faire('anon',
  $$select public.facturation_tampon_retenir('siren:tampon01', 1, 0.1, 0.1, 0.4, null)$$),
  'err=42501:permission denied for function facturation_tampon_retenir', 'anon : aucun droit d''écrire');
select is(pg_temp.faire('anon', $$select public.facturation_sirens_hotel()$$),
  'err=42501:permission denied for function facturation_sirens_hotel', 'anon : aucun droit de lire les SIREN de l''hôtel');
select is(pg_temp.faire('anon', $$select count(*) from public.facturation_tampon_emplacements$$),
  'err=42501:permission denied for table facturation_tampon_emplacements', 'anon : aucune lecture de la table');
select is(pg_temp.lire('a7100000-0000-4000-8000-000000000003',
  $$select count(*)::text from public.facturation_tampon_emplacements where issuer_key = 'siren:tampon01'$$),
  '1', 'lecture seule : lit l''emplacement');
select is(pg_temp.lire('a7100000-0000-4000-8000-000000000004',
  $$select count(*)::text from public.facturation_tampon_emplacements where issuer_key = 'siren:tampon01'$$),
  '0', 'sans droit sur la page : ne voit rien');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$insert into public.facturation_tampon_emplacements (issuer_key, page, x, y, echelle) values ('siren:tampon09', 0, 0, 0, 0.5)$$),
  'err=42501:new row violates row-level security policy for table "facturation_tampon_emplacements"',
  'gestion : aucune écriture directe dans la table');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$insert into public.facturation_sirens_vus (siren, issuer_key) values ('111111118', 'siren:tampon09')$$),
  'err=42501:new row violates row-level security policy for table "facturation_sirens_vus"',
  'gestion : aucune écriture directe des SIREN vus');

-- --------------------------------------------------------------- bornes ---
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon01', 0, 1.5, 0.1, 0.4, null)$$),
  'err=22023:Emplacement invalide', 'x hors de [0,1] : refusé');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon01', -1, 0.1, 0.1, 0.4, null)$$),
  'err=22023:Emplacement invalide', 'page négative : refusée');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon01', 0, 0.1, 0.1, 0, null)$$),
  'err=22023:Emplacement invalide', 'échelle nulle : refusée');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon01', 0, 0.1, 0.1, 1.2, null)$$),
  'err=22023:Emplacement invalide', 'échelle au-delà de la page : refusée');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon01', 0, 'NaN'::real, 0.1, 0.4, null)$$),
  'err=22023:Emplacement invalide', 'x non numérique : refusé');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('abc', 0, 0.1, 0.1, 0.4, null)$$),
  'err=22023:Nom d''émetteur trop court (4 caractères au moins)', 'émetteur de moins de 4 caractères : refusé');
select is(pg_temp.photo(),
  'siren:tampon01:p0 x0.5 y0.25 e0.4 ; siren:tampon01/111111118,siren:tampon01/222222226',
  'un refus n''écrit rien');

-- ---------------------------------------------------------------- upsert ---
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon01', 2, 0.75, 0.5, 0.3, array['333333334'])$$),
  'ok', 'gestion : retenir à nouveau');
select is(pg_temp.photo(),
  'siren:tampon01:p2 x0.75 y0.5 e0.3 ; siren:tampon01/111111118,siren:tampon01/222222226,siren:tampon01/333333334',
  'le nouvel emplacement remplace l''ancien (une ligne), les SIREN s''ajoutent');

-- ------------------------------------------------------- SIREN de l'hôtel ---
-- 111111118 vu chez tampon01 et tampon02 (2 fournisseurs) puis tampon03 (3).
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon02', 0, 0.1, 0.1, 0.4, array['111111118', '444444442'])$$),
  'ok', 'second fournisseur retenu');
select ok(not ('111111118' = any (public.facturation_sirens_hotel())),
  'vu chez 2 fournisseurs : pas encore celui de l''hôtel');
select is(pg_temp.faire('a7100000-0000-4000-8000-000000000001',
  $$select public.facturation_tampon_retenir('siren:tampon03', 0, 0.1, 0.1, 0.4, array['111111118'])$$),
  'ok', 'troisième fournisseur retenu');
select is(pg_temp.lire('a7100000-0000-4000-8000-000000000003',
  $$select array_to_string(array(select s from unnest(public.facturation_sirens_hotel()) s
                                  where s in ('111111118', '222222226', '444444442')), ',')$$),
  '111111118', 'vu chez 3 fournisseurs : celui de l''hôtel (lu par un compte en lecture), pas les autres');

-- ------------------------------------------------------ suivi des émetteurs ---
-- Renommer vers un nom neuf : l'emplacement et les SIREN suivent.
select is(pg_temp.apres('a7100000-0000-4000-8000-000000000001',
  array[$$select public.facturation_issuer_rename('siren:tampon01', 'siren:tampon09', 'Tampon Neuf')$$],
  'select pg_temp.photo()'),
  'siren:tampon02:p0 x0.1 y0.1 e0.4,siren:tampon03:p0 x0.1 y0.1 e0.4,siren:tampon09:p2 x0.75 y0.5 e0.3 ; '
  || 'siren:tampon02/111111118,siren:tampon02/444444442,siren:tampon03/111111118,'
  || 'siren:tampon09/111111118,siren:tampon09/222222226,siren:tampon09/333333334',
  'renommer : l''emplacement et les SIREN suivent');
-- Fusionner vers une cible qui a déjà un emplacement : celui de la cible reste.
select is(pg_temp.apres('a7100000-0000-4000-8000-000000000001',
  array[$$select public.facturation_issuer_merge('siren:tampon01', 'siren:tampon02', 'Tampon Deux')$$],
  'select pg_temp.photo()'),
  'siren:tampon02:p0 x0.1 y0.1 e0.4,siren:tampon03:p0 x0.1 y0.1 e0.4 ; '
  || 'siren:tampon02/111111118,siren:tampon02/222222226,siren:tampon02/333333334,siren:tampon02/444444442,'
  || 'siren:tampon03/111111118',
  'fusionner : l''emplacement de la cible est gardé, les SIREN se réunissent');
select is(pg_temp.apres('a7100000-0000-4000-8000-000000000001',
  array[$$select public.facturation_emetteurs_regrouper('siren:tampon01', 'siren:tampon03')$$],
  'select pg_temp.photo()'),
  'siren:tampon02:p0 x0.1 y0.1 e0.4,siren:tampon03:p0 x0.1 y0.1 e0.4 ; '
  || 'siren:tampon02/111111118,siren:tampon02/444444442,'
  || 'siren:tampon03/111111118,siren:tampon03/222222226,siren:tampon03/333333334',
  'regrouper : l''emplacement de la cible est gardé, les SIREN se réunissent');
select is(pg_temp.apres('a7100000-0000-4000-8000-000000000001',
  array[$$select public.facturation_issuer_delete('siren:tampon01')$$],
  'select pg_temp.photo()'),
  'siren:tampon02:p0 x0.1 y0.1 e0.4,siren:tampon03:p0 x0.1 y0.1 e0.4 ; '
  || 'siren:tampon02/111111118,siren:tampon02/444444442,siren:tampon03/111111118',
  'supprimer : l''emplacement et les SIREN de l''émetteur sont retirés');
select ok(not ('111111118' = any (pg_temp.apres('a7100000-0000-4000-8000-000000000001',
  array[$$select public.facturation_emetteurs_regrouper('siren:tampon02', 'siren:tampon03')$$],
  $$select public.facturation_sirens_hotel()::text$$)::text[])),
  'regrouper deux fournisseurs : le SIREN ne compte plus que pour 2');

select * from finish();
rollback;
