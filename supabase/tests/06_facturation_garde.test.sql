-- =============================================================================
-- 06_facturation_garde.test.sql — gardes de l'apprentissage par émetteur
-- (relecture adverse du 2026-12-09 ; migration 20261209120000). Base LOCALE.
--
-- 1. supprimer un émetteur détache ses factures du journal (`issuer` nul) :
--    ni la reconstruction ni un oubli ultérieur ne le font revivre ;
-- 2. renommer / fusionner vers un nom de moins de 4 caractères : refusé ;
-- 3. renommer / fusionner un émetteur vers lui-même : refusé ;
-- 4. bornes de volume de `learn_document_v2` (et des deltas de l'ancien
--    `learn_document`), refus limités au référentiel des imputations.
--
-- Comptes et référentiel créés DANS la transaction (annulée à la fin) : le test
-- tourne aussi sur une copie de la prod.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(37);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('a6100000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'garde-1@exemple.test', 'x', now(), now());
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a6100000-0000-4000-8000-000000000001', 'garde-1@exemple.test', 'G', 'utilisateur', 'G', 'G');
insert into public.user_page_permissions (user_id, page, level) values
  ('a6100000-0000-4000-8000-000000000001', 'facturation', 'gestion');
-- Référentiel : GARDE_A, GARDE_Z et 51 codes GARDE_R1…R51 (deux comptes pour
-- GARDE_Z : un code présent deux fois reste UN code).
insert into public.facturation_ref_imputations (code_analytique, compte) values
  ('GARDE_A', '601'), ('GARDE_Z', '601'), ('GARDE_Z', '602');
insert into public.facturation_ref_imputations (code_analytique, compte)
select 'GARDE_R' || g, '601' from generate_series(1, 51) g;
set local session_replication_role = origin;

create function pg_temp.faire(p_sql text) returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    perform set_config('request.jwt.claims',
      '{"sub":"a6100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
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

-- Apprend (v2) une facture à un code GARDE_A, une ligne claire `pain` = n.
create function pg_temp.apprendre(p_hash text, p_issuer text, p_n int, p_refus text) returns text
language sql as $$
  select pg_temp.faire(format($q$select public.facturation_learn_document_v2(
    %L, %L, 'Garde', array['GARDE_A'], '{"pain":4}'::jsonb, '{}'::jsonb, 'native',
    jsonb_build_array(jsonb_build_object('code','GARDE_A','claire',true,'mots',jsonb_build_object('pain',%s))),
    %L::jsonb, null)$q$, p_hash, p_issuer, p_n, p_refus))
$$;

-- Tout ce qu'un émetteur possède dans les tables qui apprennent.
create function pg_temp.etat(p_issuer text) returns text
language sql as $$
  select concat_ws(' | ',
    coalesce((select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
       from public.facturation_wordpool_emetteur where issuer = p_issuer), '-'),
    coalesce((select string_agg(format('%s=%s', code, count), ',' order by code)
       from public.facturation_refus where issuer = p_issuer), '-'),
    coalesce((select string_agg(format('%s=%s', code, count), ',' order by code)
       from public.facturation_issuer_codes where issuer = p_issuer), '-'),
    coalesce((select count::text from public.facturation_issuers where name = p_issuer), '-'))
$$;

-- ---------------------------------- 1. supprimer détache le journal ---
select is(pg_temp.apprendre('garde-g1-0000000000000000', 'siren:garde111', 3, '["GARDE_Z"]'), 'ok',
  'G1 apprise (siren:garde111)');
select is(pg_temp.faire($$select public.facturation_issuer_delete('siren:garde111')$$), 'ok',
  'supprimer siren:garde111');
select is((select coalesce(issuer, 'NUL') from public.facturation_learned_docs
            where hash = 'garde-g1-0000000000000000'),
  'NUL', 'supprimer : ses factures restent au journal, détachées (issuer nul)');
select is(pg_temp.apprendre('garde-g2-0000000000000000', 'siren:garde111', 2, '[]'), 'ok',
  'G2 apprise sous le même nom, après la suppression');
select is(pg_temp.faire($$select public.facturation_learned_docs_forget('garde-g1-0000000000000000')$$),
  'ok', 'oublier G1 (d''avant la suppression)');
select is(pg_temp.etat('siren:garde111'), 'GARDE_A/pain=2 | - | GARDE_A=1 | 1',
  'oublier une facture d''avant la suppression ne retire RIEN à la nouvelle (nuage, codes, dictionnaire)');

select is(pg_temp.apprendre('garde-g3-0000000000000000', 'siren:garde333', 3, '["GARDE_Z"]'), 'ok',
  'G3 apprise (siren:garde333)');
select is(pg_temp.faire($$select public.facturation_issuer_delete('siren:garde333')$$), 'ok',
  'supprimer siren:garde333');
select is(pg_temp.faire($$select public.facturation_reconstruire_emetteurs()$$), 'ok', 'reconstruire');
select is(pg_temp.etat('siren:garde333'), '- | - | - | -',
  'reconstruire ne ressuscite pas un émetteur supprimé');

-- ------------------------------ 2. nom cible de moins de 4 caractères ---
select is(pg_temp.apprendre('garde-g4-0000000000000000', 'siren:garde444', 3, '["GARDE_Z"]'), 'ok',
  'G4 apprise (siren:garde444)');
select is(pg_temp.faire($$select public.facturation_issuer_rename('siren:garde444', 'ab', 'Ab')$$),
  'err=22023:Nom d''émetteur trop court (4 caractères au moins)', 'renommer vers un nom court : refusé');
select is(pg_temp.faire($$select public.facturation_issuer_merge('siren:garde444', 'abc', 'Abc')$$),
  'err=22023:Nom d''émetteur trop court (4 caractères au moins)', 'fusionner vers un nom court : refusé');
select is(pg_temp.faire($$select public.facturation_issuer_rename('siren:garde444', null, 'X')$$),
  'err=22023:Nom d''émetteur trop court (4 caractères au moins)', 'renommer vers un nom nul : refusé');
select is(pg_temp.etat('siren:garde444'), 'GARDE_A/pain=3 | GARDE_Z=1 | GARDE_A=1 | 1',
  'nom court refusé : l''émetteur garde tout');

-- --------------------------------------------- 3. source = cible ---
select is(pg_temp.faire($$select public.facturation_issuer_rename('siren:garde444', 'siren:garde444', 'X')$$),
  'err=22023:Deux émetteurs différents sont nécessaires', 'renommer vers lui-même : refusé');
select is(pg_temp.faire($$select public.facturation_issuer_merge('siren:garde444', 'siren:garde444', 'X')$$),
  'err=22023:Deux émetteurs différents sont nécessaires', 'fusionner vers lui-même : refusé');
select is(pg_temp.etat('siren:garde444'), 'GARDE_A/pain=3 | GARDE_Z=1 | GARDE_A=1 | 1',
  'source = cible refusé : rien n''est doublé ni effacé');
select is(pg_temp.faire($$select public.facturation_issuer_rename('siren:garde444', 'siren:garde555', 'Garde 555')$$),
  'ok', 'renommer vers un nom valide : accepté');
select is(pg_temp.etat('siren:garde555'), 'GARDE_A/pain=3 | GARDE_Z=1 | GARDE_A=1 | 1',
  'renommer valide : tout suit');

-- --------------------------------------------------- 4. bornes ---
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-b1-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{}'::jsonb, '{}'::jsonb, 'native',
    (select jsonb_agg(jsonb_build_object('code','GARDE_A','mots','{}'::jsonb)) from generate_series(1, 501)),
    null, null)$$),
  'err=22023:Trop de lignes (500 au plus)', '501 lignes : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-b2-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{}'::jsonb, '{}'::jsonb, 'native',
    jsonb_build_array(jsonb_build_object('code','GARDE_A','claire',true,
      'mots',(select jsonb_object_agg('mot' || g, 1) from generate_series(1, 2001) g))),
    null, null)$$),
  'err=22023:Trop de mots (2000 au plus par ligne et par facture)', 'une ligne de 2001 mots : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-b3-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{}'::jsonb, '{}'::jsonb, 'native',
    (select jsonb_agg(jsonb_build_object('code','GARDE_A','claire',true,
       'mots',(select jsonb_object_agg('mot' || g, 1) from generate_series(1, 1500) g)))
       from generate_series(1, 7)),
    null, null)$$),
  'err=22023:Trop de mots (2000 au plus par ligne et par facture)', '7 lignes de 1500 mots (10 500 en tout) : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-b4-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{}'::jsonb, '{}'::jsonb, 'native',
    jsonb_build_array(jsonb_build_object('code','GARDE_A','claire',true,
      'mots',jsonb_build_object(repeat('x', 65), 1))),
    null, null)$$),
  'err=22023:Mot trop long (64 caractères au plus)', 'un mot de ligne de 65 caractères : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-b5-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'],
    (select jsonb_object_agg('mot' || g, 1) from generate_series(1, 2001) g),
    '{}'::jsonb, 'native', null, null, null)$$),
  'err=22023:Trop de mots (2000 au plus par ligne et par facture)', 'v2 : deltas de 2001 mots : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document('garde-b6-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'],
    (select jsonb_object_agg('mot' || g, 1) from generate_series(1, 2001) g),
    '{}'::jsonb, 'native')$$),
  'err=22023:Trop de mots (2000 au plus par ligne et par facture)', 'ancien chemin : deltas de 2001 mots : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document('garde-b7-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], jsonb_build_object(repeat('x', 65), 1), '{}'::jsonb, 'native')$$),
  'err=22023:Mot trop long (64 caractères au plus)', 'ancien chemin : un mot de 65 caractères : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document('garde-b8-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{"pain":1.5}'::jsonb, '{}'::jsonb, 'native')$$),
  'err=22023:Mots invalides', 'ancien chemin : un compte fractionnaire : refusé (l''oubli ne pourrait pas le soustraire)');
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-b9-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{}'::jsonb, '{}'::jsonb, 'native', null,
    (select jsonb_agg('GARDE_R' || g) from generate_series(1, 51) g), null)$$),
  'err=22023:Trop de refus (50 au plus)', '51 refus distincts : refusé');
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-ba-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{}'::jsonb, '{}'::jsonb, 'native', null,
    '["GARDE_Z","CODE_INCONNU_DU_REFERENTIEL"]'::jsonb, null)$$),
  'err=22023:Refus invalides', 'un refus hors du référentiel des imputations : refusé');
select is((select count(*)::int from public.facturation_learned_docs where hash like 'garde-b%'),
  0, 'une entrée refusée n''écrit rien au journal');

-- Entrées normales : acceptées, comme avant.
select is(pg_temp.faire($$select public.facturation_learn_document_v2('garde-bb-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'],
    (select jsonb_object_agg('mot' || g, 1) from generate_series(1, 2000) g), '{}'::jsonb, 'native',
    (select jsonb_agg(jsonb_build_object('code','GARDE_A','claire',true,
       'mots',jsonb_build_object(repeat('y', 64), 2))) from generate_series(1, 500)),
    (select jsonb_agg('GARDE_R' || (g % 50 + 1)) from generate_series(1, 120) g), null)$$),
  'ok', '500 lignes, 2000 mots, un mot de 64 caractères, 50 refus distincts (120 avec doublons) : accepté');
select is((select jsonb_array_length(refus) from public.facturation_learned_docs
            where hash = 'garde-bb-0000000000000000'),
  50, 'refus dédoublonnés au journal');
select is((select count(*)::int from public.facturation_refus where issuer = 'siren:garde666'),
  50, 'refus : +1 par code distinct');
select is(pg_temp.faire($$select public.facturation_learn_document('garde-bc-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{"pain":2,"eau":1}'::jsonb, '{}'::jsonb, 'native')$$),
  'ok', 'ancien chemin, entrée normale : acceptée');
select is(pg_temp.faire($$select public.facturation_learned_docs_corriger('garde-bb-0000000000000000',
    'siren:garde666', 'x', array['GARDE_Z'], '{}'::jsonb)$$),
  'ok', 'corriger une facture dont un refus a quitté le référentiel… (préparation)');
delete from public.facturation_ref_imputations where code_analytique = 'GARDE_R7';
select is(pg_temp.faire($$select public.facturation_learned_docs_corriger('garde-bb-0000000000000000',
    'siren:garde666', 'x', array['GARDE_A'], '{}'::jsonb)$$),
  'ok', '…reste possible : le refus disparu du référentiel est laissé de côté');

select * from finish();
rollback;
