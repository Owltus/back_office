-- =============================================================================
-- 06_facturation_nuage_global.test.sql — le NUAGE GLOBAL (`facturation_wordpool`)
-- suit la même définition que les nuages par émetteur (plan
-- facturation-apprentissage-par-ligne-2026-12-09, `10-nuage-global.md` ;
-- migration 20261209130000). Base LOCALE seulement.
--
-- Comptes et factures créés DANS la transaction (annulée à la fin) : le test
-- tourne aussi sur une copie de la prod. Chaque scénario s'exécute dans une
-- sous-transaction ANNULÉE (`pg_temp.apres`) ; seules les imputations
-- `GLOB_*` sont lues.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(16);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('a8000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'nuage-global-1@exemple.test', 'x', now(), now());
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a8000000-0000-4000-8000-000000000001', 'nuage-global-1@exemple.test', 'G', 'utilisateur', 'G', 'G');
insert into public.user_page_permissions (user_id, page, level) values
  ('a8000000-0000-4000-8000-000000000001', 'facturation', 'gestion');
-- Un mot du global sans facture au journal (appris avant le journal).
insert into public.facturation_wordpool (code, token, count) values ('GLOB_A', 'stock', 5);
insert into public.facturation_ref_imputations (code_analytique, compte) values ('GLOB_C', '601');
set local session_replication_role = origin;

create function pg_temp.en_tant_que(p_sub text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Nuage global des imputations GLOB_*.
create function pg_temp.glob() returns text
language sql as $$
  select coalesce(string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token), '')
    from public.facturation_wordpool where code like 'GLOB\_%'
$$;

-- Joue les gestes p_sqls sous l'identité de gestion (dans l'ordre), puis p_final
-- en postgres (sous l'identité si p_final_moi), dans une sous-transaction ANNULÉE ; rend la valeur de p_final.
create function pg_temp.apres(p_sqls text[], p_final text default 'select pg_temp.glob()',
                              p_final_moi boolean default false) returns text
language plpgsql as $$
declare v text; s text;
begin
  begin
    foreach s in array p_sqls loop
      perform pg_temp.en_tant_que('a8000000-0000-4000-8000-000000000001');
      execute s;
      perform set_config('role', 'postgres', true);
      perform set_config('request.jwt.claims', '', true);
    end loop;
    if p_final_moi then perform pg_temp.en_tant_que('a8000000-0000-4000-8000-000000000001'); end if;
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

-- Factures d'essai.
create function pg_temp.v2(p_hash text, p_issuer text, p_codes text, p_deltas text, p_lignes text,
                           p_refus text default 'null') returns text
language sql as $$
  select format($q$select public.facturation_learn_document_v2(%L, %L, 'Glob', %L::text[],
    %L::jsonb, '{}'::jsonb, 'native', %s, %s, null)$q$,
    p_hash, p_issuer, p_codes, p_deltas,
    case when p_lignes is null then 'null' else quote_literal(p_lignes) || '::jsonb' end,
    case when p_refus = 'null' then 'null' else quote_literal(p_refus) || '::jsonb' end)
$$;
create function pg_temp.ancien(p_hash text, p_issuer text, p_codes text, p_deltas text) returns text
language sql as $$
  select format($q$select public.facturation_learn_document(%L, %L, 'Glob', %L::text[],
    %L::jsonb, '{}'::jsonb, 'native')$q$, p_hash, p_issuer, p_codes, p_deltas)
$$;
create function pg_temp.oublier(p_hash text) returns text
language sql as $$ select format('select public.facturation_learned_docs_forget(%L)', p_hash) $$;

-- F1 : deux codes, une ligne claire par code, un refus.
-- F2 : un code, aucune ligne (facture entière à moitié).
-- F3 : deux codes, aucune ligne claire (mélangée : aucun mot).
-- F4 : sans émetteur, un code, une ligne claire.
create function pg_temp.f1() returns text language sql as $$
  select pg_temp.v2('glob-f1-00000000000000', 'siren:glob111', '{GLOB_A,GLOB_B}', '{"pain":2,"vin":3,"rue":1}',
    '[{"code":"GLOB_A","montant":4,"mots":{"pain":2},"claire":true,"provenance":"clique"},
      {"code":"GLOB_B","montant":9,"mots":{"vin":3},"claire":true,"provenance":"clique"}]', '["GLOB_C"]') $$;
create function pg_temp.f2() returns text language sql as $$
  select pg_temp.v2('glob-f2-00000000000000', 'siren:glob111', '{GLOB_A}', '{"pain":3,"eau":1}', '[]') $$;
create function pg_temp.f3() returns text language sql as $$
  select pg_temp.v2('glob-f3-00000000000000', 'siren:glob222', '{GLOB_A,GLOB_B}', '{"sel":4}',
    '[{"code":"GLOB_A","montant":4,"mots":{"sel":4},"claire":false,"provenance":"tape"}]') $$;
create function pg_temp.f4() returns text language sql as $$
  select pg_temp.v2('glob-f4-00000000000000', null, '{GLOB_D}', '{"gaz":2}',
    '[{"code":"GLOB_D","montant":4,"mots":{"gaz":2},"claire":true,"provenance":"clique"}]') $$;

-- ---------------------------------------------------------------- droits ---
select ok(not has_function_privilege('authenticated',
  'private.facturation_apports_global(text[],jsonb,jsonb)', 'execute')
  and not has_function_privilege('authenticated',
  'private.facturation_learn_journal(text,text,text,text[],jsonb,jsonb,text)', 'execute'),
  'aides privées : aucun droit direct pour un compte de l''app');

-- ------------------------------------------------------------- apprendre ---
select is(pg_temp.apres(array[pg_temp.f1()]), 'GLOB_A/pain=2,GLOB_A/stock=5,GLOB_B/vin=3',
  'lignes claires : chaque mot à son code, jamais l''en-tête (« rue ») ni le produit codes × mots');
select is(pg_temp.apres(array[pg_temp.f2()]), 'GLOB_A/eau=1,GLOB_A/pain=2,GLOB_A/stock=5',
  'un code sans ligne : la facture entière à moitié (arrondi au-dessus)');
select is(pg_temp.apres(array[pg_temp.f3()]), 'GLOB_A/stock=5',
  'plusieurs codes sans ligne claire : aucun mot dans le global');
select is(pg_temp.apres(array[pg_temp.f4()]), 'GLOB_A/stock=5,GLOB_D/gaz=2',
  'sans émetteur : le global apprend quand même');
select is(pg_temp.apres(array[pg_temp.f1(), pg_temp.f1()]), 'GLOB_A/pain=2,GLOB_A/stock=5,GLOB_B/vin=3',
  'même facture deux fois : apprise une seule fois');

-- --------------------------------------------------------------- oublier ---
select is(pg_temp.apres(array[pg_temp.f1(), pg_temp.f2(), pg_temp.f3(), pg_temp.f4(),
    pg_temp.oublier('glob-f2-00000000000000'), pg_temp.oublier('glob-f1-00000000000000'),
    pg_temp.oublier('glob-f4-00000000000000'), pg_temp.oublier('glob-f3-00000000000000')]),
  'GLOB_A/stock=5', 'apprendre puis oublier (dans un autre ordre) = état de départ');
select is(pg_temp.apres(array[pg_temp.ancien('glob-a1-00000000000000', 'siren:glob111', '{GLOB_A,GLOB_B}', '{"pain":2}')]),
  'GLOB_A/pain=2,GLOB_A/stock=5,GLOB_B/pain=2', 'ancien chemin : produit codes × mots, inchangé');
select is(pg_temp.apres(array[pg_temp.ancien('glob-a1-00000000000000', 'siren:glob111', '{GLOB_A,GLOB_B}', '{"pain":2}'),
    pg_temp.f1(), pg_temp.oublier('glob-a1-00000000000000')]),
  'GLOB_A/pain=2,GLOB_A/stock=5,GLOB_B/vin=3', 'oublier une facture de l''ancien chemin retire exactement son apport');

-- -------------------------------------------------------------- corriger ---
select is(pg_temp.apres(array[pg_temp.f1(),
    $$select public.facturation_learned_docs_corriger('glob-f1-00000000000000', 'siren:glob111', 'Glob',
      array['GLOB_D','GLOB_B'], '{}'::jsonb)$$]),
  pg_temp.apres(array[pg_temp.v2('glob-f1-00000000000000', 'siren:glob111', '{GLOB_D,GLOB_B}', '{"pain":2,"vin":3,"rue":1}',
    '[{"code":"GLOB_D","montant":4,"mots":{"pain":2},"claire":true,"provenance":"clique"},
      {"code":"GLOB_B","montant":9,"mots":{"vin":3},"claire":true,"provenance":"clique"}]', '["GLOB_C"]')]),
  'corriger = apprendre directement avec les bons codes');
select is(pg_temp.apres(array[pg_temp.ancien('glob-a1-00000000000000', 'siren:glob111', '{GLOB_A}', '{"pain":2}'),
    $$select public.facturation_learned_docs_corriger('glob-a1-00000000000000', 'siren:glob111', 'Glob',
      array['GLOB_D'], '{}'::jsonb)$$]),
  pg_temp.apres(array[pg_temp.ancien('glob-a1-00000000000000', 'siren:glob111', '{GLOB_D}', '{"pain":2}')]),
  'corriger une facture de l''ancien chemin = l''apprendre avec le bon code');

-- ------------------------------------------------------------- regrouper ---
select is(pg_temp.apres(array[pg_temp.f1(), pg_temp.f3(),
    $$select public.facturation_emetteurs_regrouper('siren:glob111', 'siren:glob222')$$]),
  pg_temp.apres(array[pg_temp.f1(), pg_temp.f3()]),
  'regrouper deux émetteurs ne change pas le global');
select is(pg_temp.apres(array[pg_temp.f1(), pg_temp.f3(),
    $$select public.facturation_emetteurs_regrouper('siren:glob111', 'siren:glob222')$$,
    pg_temp.oublier('glob-f1-00000000000000'), pg_temp.oublier('glob-f3-00000000000000')]),
  'GLOB_A/stock=5', 'oublier après regrouper : le global revient à son départ');

-- ---------------------------------------------------------- reconstruire ---
select is(pg_temp.apres(array[pg_temp.f1(), pg_temp.f2(), pg_temp.f3(), pg_temp.f4(),
    'select public.facturation_reconstruire_emetteurs()']),
  'GLOB_A/eau=1,GLOB_A/pain=4,GLOB_B/vin=3,GLOB_D/gaz=2',
  'reconstruire = apprendre une à une, sans le mot qui n''a pas de facture au journal');
select is(pg_temp.apres(array[pg_temp.ancien('glob-a1-00000000000000', 'siren:glob111', '{GLOB_A}', '{"pain":3,"eau":1}'),
    pg_temp.ancien('glob-a2-00000000000000', 'siren:glob111', '{GLOB_A,GLOB_B}', '{"sel":4}'),
    'select public.facturation_reconstruire_emetteurs()']),
  'GLOB_A/eau=1,GLOB_A/pain=2',
  'reconstruire reprend l''ancien chemin : un code à moitié, plusieurs codes plus rien');
select ok(pg_temp.apres(array[pg_temp.f1()],
    $$select (public.facturation_reconstruire_emetteurs() ->> 'global_retires')::int >= 1$$, true) = 'true',
  'résumé : le mot sans facture au journal compte dans les couples retirés');

select * from finish();
rollback;
