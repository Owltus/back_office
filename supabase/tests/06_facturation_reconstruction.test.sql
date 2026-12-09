-- =============================================================================
-- 06_facturation_reconstruction.test.sql — reconstruire les nuages PAR ÉMETTEUR
-- depuis le journal (plan facturation-apprentissage-par-ligne-2026-12-09,
-- étape 7 ; migration 20261209110000). Base LOCALE seulement.
--
-- Comptes et factures créés DANS la transaction (annulée à la fin) : le test
-- tourne aussi sur une copie de la prod. Chaque scénario s'exécute dans une
-- sous-transaction ANNULÉE (`pg_temp.apres`) qui rend l'empreinte de TOUTES les
-- tables facturation qui apprennent : deux ordres de gestes doivent la donner
-- identique.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(18);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a7000000-0000-4000-8000-00000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'reconstruction-' || x || '@exemple.test', 'x', now(), now()
  from unnest(array['1','2','3']) x;
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a7000000-0000-4000-8000-000000000001', 'reconstruction-1@exemple.test', 'G', 'utilisateur', 'G', 'G'),
  ('a7000000-0000-4000-8000-000000000002', 'reconstruction-2@exemple.test', 'E', 'utilisateur', 'E', 'E');
insert into public.user_page_permissions (user_id, page, level) values
  ('a7000000-0000-4000-8000-000000000001', 'facturation', 'gestion'),
  ('a7000000-0000-4000-8000-000000000002', 'facturation', 'ecriture');
-- Un reste périmé (sans facture au journal) : la reconstruction doit l'effacer.
insert into public.facturation_wordpool_emetteur (issuer, code, token, count) values
  ('siren:recons111', 'RECONS_Z', 'perime', 9);
-- Les refus doivent être des codes du référentiel des imputations (20261209120000).
insert into public.facturation_ref_imputations (code_analytique, compte) values
  ('RECONS_B', '601'), ('RECONS_C', '601');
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
    coalesce((select string_agg(md5(t::text), ',' order by hash)
       from public.facturation_learned_docs t), ''))
$$;

-- Joue les gestes p_sqls sous l'identité (dans l'ordre), puis p_final en
-- postgres (sous l'identité si p_final_moi), dans une sous-transaction ANNULÉE ; rend la 1re valeur de p_final
-- (ou 'err=SQLSTATE:message').
create function pg_temp.apres(p_sub text, p_sqls text[], p_final text, p_final_moi boolean default false) returns text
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
    if p_final_moi then perform pg_temp.en_tant_que(p_sub); end if;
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

-- ------------------------------------------------ journal de départ ---------
-- R1 : ancien chemin, UN code, émetteur valide → reprise (lignes = []).
-- R2 : ancien chemin, DEUX codes → reprise aussi (20261209130000), n'apporte
--      aucun mot (mélangée).
-- R3 : v2, deux codes, une ligne claire par code A et un refus C.
-- R4 : ancien chemin, UN code, émetteur trop court → reprise, ne nourrit que
--      le nuage global (l'émetteur ne compte pas pour lui).
select is(pg_temp.faire('a7000000-0000-4000-8000-000000000001', $$select public.facturation_learn_document('recons-r1-00000000000000', 'siren:recons111', 'Recons 111',
    array['RECONS_A'], '{"pain":3,"eau":1}'::jsonb, '{}'::jsonb, 'native')$$), 'ok', 'R1 appris');
select is(pg_temp.faire('a7000000-0000-4000-8000-000000000001', $$select public.facturation_learn_document('recons-r2-00000000000000', 'siren:recons111', 'Recons 111',
    array['RECONS_A','RECONS_B'], '{"vin":4}'::jsonb, '{}'::jsonb, 'native')$$), 'ok', 'R2 appris');
select is(pg_temp.faire('a7000000-0000-4000-8000-000000000001', $$select public.facturation_learn_document_v2('recons-r3-00000000000000', 'siren:recons111', 'Recons 111',
    array['RECONS_A','RECONS_B'], '{"pain":2,"sel":1}'::jsonb, '{}'::jsonb, 'native',
    '[{"code":"RECONS_A","montant":10,"mots":{"farine":2},"claire":true,"provenance":"clique"},
      {"code":"RECONS_B","montant":5,"mots":{"sel":1},"claire":false,"provenance":"tape"}]'::jsonb,
    '["RECONS_C"]'::jsonb, '{"RECONS_A":10,"RECONS_B":5}'::jsonb)$$), 'ok', 'R3 appris');
select is(pg_temp.faire('a7000000-0000-4000-8000-000000000001', $$select public.facturation_learn_document('recons-r4-00000000000000', 'abc', 'Abc',
    array['RECONS_A'], '{"pain":1}'::jsonb, '{}'::jsonb, 'native')$$), 'ok', 'R4 appris');

-- ---------------------------------------------------------------- gardes ---
select is(pg_temp.faire('a7000000-0000-4000-8000-000000000002',
  $$select public.facturation_reconstruire_emetteurs()$$),
  'err=P0001:not authorized', 'écriture (pas gestion) : reconstruction refusée');
select is(pg_temp.faire('a7000000-0000-4000-8000-000000000003',
  $$select public.facturation_reconstruire_emetteurs()$$),
  'err=P0001:not authorized', 'compte sans profil : reconstruction refusée');
select is(pg_temp.faire('anon',
  $$select public.facturation_reconstruire_emetteurs()$$),
  'err=42501:permission denied for function facturation_reconstruire_emetteurs', 'anon : aucun droit');

-- ------------------------------------------------------------- contenu ---
select is(pg_temp.apres('a7000000-0000-4000-8000-000000000001',
  array['select public.facturation_reconstruire_emetteurs()'],
  $$select concat_ws(' ; ',
     (select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
        from public.facturation_wordpool_emetteur where issuer in ('siren:recons111', 'abc')),
     (select string_agg(format('%s/%s=%s', issuer, code, count), ',' order by issuer, code)
        from public.facturation_refus where issuer in ('siren:recons111', 'abc')),
     (select string_agg(format('%s:%s', right(hash, 17), coalesce(lignes::text, 'null')), ',' order by hash)
        from public.facturation_learned_docs where hash like 'recons-r_-%' and hash <> 'recons-r3-00000000000000'))$$),
  'RECONS_A/eau=1,RECONS_A/farine=2,RECONS_A/pain=2 ; siren:recons111/RECONS_C=1 ; '
  || 'r1-00000000000000:[],r2-00000000000000:[],r4-00000000000000:[]',
  'reconstruire : une facture à un code à moitié, les lignes claires, le refus ; ni mélangée, ni émetteur court, ni reste périmé');

-- Nuage global (20261209130000) : mêmes apports, émetteur court compris
-- (R4 : pain 1), jamais la facture mélangée R2 ni le mot flou « sel » de R3.
select is(pg_temp.apres('a7000000-0000-4000-8000-000000000001',
  array['select public.facturation_reconstruire_emetteurs()'],
  $$select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
      from public.facturation_wordpool where code like 'RECONS\_%'$$),
  'RECONS_A/eau=1,RECONS_A/farine=2,RECONS_A/pain=3',
  'reconstruire : nuage global = apports des factures (mélangée exclue, émetteur court inclus)');

select is(pg_temp.apres('a7000000-0000-4000-8000-000000000001',
  array['select public.facturation_reconstruire_emetteurs()'],
  $$select string_agg(k, ',' order by k)
      from jsonb_object_keys(public.facturation_reconstruire_emetteurs()) k$$, true),
  'factures_ignorees,factures_reprises,factures_utilisees,global_compte_apres,global_compte_avant,'
  || 'global_retires,lignes_global,lignes_nuages,lignes_refus',
  'résumé : factures utilisées, ignorées, reprises, lignes écrites et nuage global');

select is(pg_temp.apres('a7000000-0000-4000-8000-000000000001',
  array['select public.facturation_reconstruire_emetteurs()'],
  $$select (public.facturation_reconstruire_emetteurs() ->> 'factures_reprises')$$, true),
  '0', 'seconde reconstruction : plus rien à reprendre');

-- --------------------------------------------------------- idempotence ---
select is(
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array['select public.facturation_reconstruire_emetteurs()',
          'select public.facturation_reconstruire_emetteurs()'],
    'select md5(pg_temp.photo())'),
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array['select public.facturation_reconstruire_emetteurs()'],
    'select md5(pg_temp.photo())'),
  'reconstruire deux fois = reconstruire une fois');

-- ------------------------------------------------- apprendre / reconstruire ---
create function pg_temp.apprendre_r5() returns text language sql as $$
  select $q$select public.facturation_learn_document_v2('recons-r5-00000000000000', 'siren:recons111',
    'Recons 111', array['RECONS_A','RECONS_D'], '{"pain":1,"lait":3}'::jsonb, '{}'::jsonb, 'native',
    '[{"code":"RECONS_D","montant":4,"mots":{"lait":3},"claire":true,"provenance":"clique"}]'::jsonb,
    '["RECONS_B"]'::jsonb, '{"RECONS_A":1,"RECONS_D":4}'::jsonb)$q$
$$;
create function pg_temp.apprendre_r6() returns text language sql as $$
  select $q$select public.facturation_learn_document_v2('recons-r6-00000000000000', 'siren:recons111',
    'Recons 111', array['RECONS_A'], '{"pain":5,"beurre":2}'::jsonb, '{}'::jsonb, 'native',
    '[]'::jsonb, '[]'::jsonb, '{"RECONS_A":12}'::jsonb)$q$
$$;

select is(
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array['select public.facturation_reconstruire_emetteurs()', pg_temp.apprendre_r5()],
    'select md5(pg_temp.photo())'),
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array[pg_temp.apprendre_r5(), 'select public.facturation_reconstruire_emetteurs()'],
    'select md5(pg_temp.photo())'),
  'reconstruire puis apprendre (lignes claires, refus) = apprendre puis reconstruire');
select is(
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array['select public.facturation_reconstruire_emetteurs()', pg_temp.apprendre_r6()],
    'select md5(pg_temp.photo())'),
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array[pg_temp.apprendre_r6(), 'select public.facturation_reconstruire_emetteurs()'],
    'select md5(pg_temp.photo())'),
  'reconstruire puis apprendre (un code sans ligne claire) = apprendre puis reconstruire');

-- ---------------------------------------------------- oublier / reconstruire ---
select is(
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array['select public.facturation_reconstruire_emetteurs()',
          $$select public.facturation_learned_docs_forget('recons-r1-00000000000000')$$],
    'select md5(pg_temp.photo())'),
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array[$$select public.facturation_learned_docs_forget('recons-r1-00000000000000')$$,
          'select public.facturation_reconstruire_emetteurs()'],
    'select md5(pg_temp.photo())'),
  'reconstruire puis oublier une facture reprise = reconstruire sans elle');
select is(
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array['select public.facturation_reconstruire_emetteurs()',
          $$select public.facturation_learned_docs_forget('recons-r3-00000000000000')$$],
    'select md5(pg_temp.photo())'),
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array[$$select public.facturation_learned_docs_forget('recons-r3-00000000000000')$$,
          'select public.facturation_reconstruire_emetteurs()'],
    'select md5(pg_temp.photo())'),
  'reconstruire puis oublier une facture v2 = reconstruire sans elle');
select is(
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array['select public.facturation_reconstruire_emetteurs()',
          $$select public.facturation_learned_docs_forget('recons-r2-00000000000000')$$],
    'select md5(pg_temp.photo())'),
  pg_temp.apres('a7000000-0000-4000-8000-000000000001',
    array[$$select public.facturation_learned_docs_forget('recons-r2-00000000000000')$$,
          'select public.facturation_reconstruire_emetteurs()'],
    'select md5(pg_temp.photo())'),
  'reconstruire puis oublier une facture mélangée = reconstruire sans elle');

-- Après reconstruction, oublier TOUTES les factures de l'émetteur le vide.
select is(pg_temp.apres('a7000000-0000-4000-8000-000000000001',
  array['select public.facturation_reconstruire_emetteurs()',
        $$select public.facturation_learned_docs_forget('recons-r1-00000000000000')$$,
        $$select public.facturation_learned_docs_forget('recons-r2-00000000000000')$$,
        $$select public.facturation_learned_docs_forget('recons-r3-00000000000000')$$],
  $$select (select count(*) from public.facturation_wordpool_emetteur where issuer = 'siren:recons111')
         + (select count(*) from public.facturation_refus where issuer = 'siren:recons111')$$),
  '0', 'reconstruire puis tout oublier : plus rien pour cet émetteur');

select * from finish();
rollback;
