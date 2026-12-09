-- =============================================================================
-- 06_facturation_apprentissage.test.sql — apprendre à la LIGNE et par ÉMETTEUR
-- (plan facturation-apprentissage-par-ligne-2026-12-09, étape 4 ; migration
-- 20261209100000). Base LOCALE seulement.
--
-- Comptes créés DANS la transaction (annulée à la fin) : le test tourne aussi
-- sur une copie de la prod. Oracle : une « photo » de TOUTES les tables
-- facturation qui apprennent (sans `updated_at`), comparée avant / après.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(39);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a6000000-0000-4000-8000-00000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'apprentissage-' || x || '@exemple.test', 'x', now(), now()
  from unnest(array['1','2','3']) x;
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a6000000-0000-4000-8000-000000000001', 'apprentissage-1@exemple.test', 'G', 'utilisateur', 'G', 'G'),
  ('a6000000-0000-4000-8000-000000000002', 'apprentissage-2@exemple.test', 'E', 'utilisateur', 'E', 'E');
insert into public.user_page_permissions (user_id, page, level) values
  ('a6000000-0000-4000-8000-000000000001', 'facturation', 'gestion'),
  ('a6000000-0000-4000-8000-000000000002', 'facturation', 'ecriture');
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

-- Arguments communs : facture H1, deux imputations, une ligne claire par code A,
-- une ligne douteuse pour B, un refus C, des montants.
create function pg_temp.apprendre_h1() returns text language sql as $$
  select format($q$select public.facturation_learn_document_v2(
    'essai-h1-0000000000000000', 'siren:essai111', 'Essai 111', array['ESSAI_A','ESSAI_B'],
    '{"pain":2,"eau":1}'::jsonb, '{"ESSAI_A":"601"}'::jsonb, 'native',
    '[{"code":"ESSAI_A","montant":10,"mots":{"pain":2,"farine":1},"claire":true,"provenance":"clique"},
      {"code":"ESSAI_B","montant":5,"mots":{"eau":1},"claire":false,"provenance":"tape"}]'::jsonb,
    '["ESSAI_C","ESSAI_C"]'::jsonb, '{"ESSAI_A":10,"ESSAI_B":5}'::jsonb)$q$)
$$;

-- ---------------------------------------------------------------- gardes ---
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000002',
  $$select public.facturation_learn_document_v2(null, null, null, null, null, null, null, '"pas un tableau"', null, null)$$),
  'err=P0001:not authorized', 'écriture (pas gestion) : refusé par la garde, avant la validation');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000003',
  $$select public.facturation_learn_document_v2(null, null, null, null, null, null, null, null, null, null)$$),
  'err=P0001:not authorized', 'compte sans profil : refusé par la garde');
select is(pg_temp.faire('anon',
  $$select public.facturation_learn_document_v2(null, null, null, null, null, null, null, null, null, null)$$),
  'err=42501:permission denied for function facturation_learn_document_v2', 'anon : aucun droit');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000002',
  $$select public.facturation_learned_docs_forget('essai-h1-0000000000000000')$$),
  'err=P0001:not authorized', 'écriture (pas gestion) : oublier refusé');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000002',
  $$insert into public.facturation_wordpool_emetteur (issuer, code, token, count) values ('x','y','z',1)$$),
  'err=42501:new row violates row-level security policy for table "facturation_wordpool_emetteur"',
  'aucune écriture directe dans les nuages par émetteur');
select is(pg_temp.valeur('a6000000-0000-4000-8000-000000000002',
  $$select count(*)::text from public.facturation_refus where issuer = 'siren:essai111'$$),
  '1', 'lecture au rang 1 : les refus sont lisibles');

-- ------------------------------------------------------------ validation ---
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learn_document_v2('essai-hx-0000000000000000', 'siren:essai111', 'x',
    array['ESSAI_A'], '{}'::jsonb, '{}'::jsonb, 'native', '{"code":"ESSAI_A"}'::jsonb, null, null)$$),
  'err=22023:Lignes invalides', 'lignes qui ne sont pas un tableau : refusées');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learn_document_v2('essai-hx-0000000000000000', 'siren:essai111', 'x',
    array['ESSAI_A'], '{}'::jsonb, '{}'::jsonb, 'native',
    '[{"code":"ESSAI_A","mots":{"pain":"deux"},"claire":true}]'::jsonb, null, null)$$),
  'err=22023:Lignes invalides', 'un compte de mot non numérique : refusé');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learn_document_v2('essai-hx-0000000000000000', 'siren:essai111', 'x',
    array['ESSAI_A'], '{}'::jsonb, '{}'::jsonb, 'native', null, '[1]'::jsonb, null)$$),
  'err=22023:Refus invalides', 'un refus qui n''est pas un code : refusé');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learn_document_v2('essai-hx-0000000000000000', 'siren:essai111', 'x',
    array['ESSAI_A'], '{}'::jsonb, '{}'::jsonb, 'native', null, null, '{"ESSAI_A":"dix"}'::jsonb)$$),
  'err=22023:Montants invalides', 'un montant non numérique : refusé');
select is(pg_temp.photo(), (select v from t_photo where nom = 'depart'),
  'une entrée refusée n''écrit RIEN (validation avant le journal)');

-- ------------------------------------------------------------- apprendre ---
select is(pg_temp.valeur('a6000000-0000-4000-8000-000000000001', pg_temp.apprendre_h1()),
  'true', 'v2 : facture nouvelle apprise');
select is((select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
             from public.facturation_wordpool_emetteur where issuer = 'siren:essai111'),
  'ESSAI_A/farine=1,ESSAI_A/pain=5',
  'nuage émetteur : seuls les mots de la ligne CLAIRE, à son code');
select is((select string_agg(format('%s=%s', code, count), ',' order by code)
             from public.facturation_refus where issuer = 'siren:essai111'),
  'ESSAI_C=1,ESSAI_Z=2', 'refus : +1 par code refusé distinct');
select is((select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
             from public.facturation_wordpool where code like 'ESSAI\_%'),
  'ESSAI_A/farine=1,ESSAI_A/pain=6',
  'nuage global : mêmes apports que par émetteur (20261209130000), plus de produit codes × mots');
select is((select format('%s|%s|%s', jsonb_array_length(lignes), refus, montants)
             from public.facturation_learned_docs where hash = 'essai-h1-0000000000000000'),
  '2|["ESSAI_C"]|{"ESSAI_A": 10, "ESSAI_B": 5}', 'journal : lignes, refus (dédoublonnés) et montants gardés');
insert into t_photo values ('apres_h1', pg_temp.photo());

select is(pg_temp.valeur('a6000000-0000-4000-8000-000000000001', pg_temp.apprendre_h1()),
  'false', 'v2 deux fois la même facture : doublon');
select is(pg_temp.photo(), (select v from t_photo where nom = 'apres_h1'),
  'v2 deux fois la même facture = une fois (aucun compteur bougé)');

select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learned_docs_forget('essai-h1-0000000000000000')$$), 'ok', 'oublier H1');
select is(pg_temp.photo(), (select v from t_photo where nom = 'depart'),
  'apprendre (v2) puis oublier = état de départ EXACT');

-- ------------------------------------- scan : un code, aucune ligne claire ---
select is(pg_temp.valeur('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learn_document_v2('essai-h2-0000000000000000', 'siren:essai111', 'Essai 111',
    array['ESSAI_A'], '{"pain":3,"sel":1}'::jsonb, '{}'::jsonb, 'ocr', null, null, '{"ESSAI_A":12.5}'::jsonb)$$),
  'true', 'scan à un code, sans ligne : appris');
select is((select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
             from public.facturation_wordpool_emetteur where issuer = 'siren:essai111'),
  'ESSAI_A/pain=5,ESSAI_A/sel=1', 'scan : facture entière au code, poids réduit (ceil(n / 2))');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learned_docs_forget('essai-h2-0000000000000000')$$), 'ok', 'oublier H2');
select is(pg_temp.photo(), (select v from t_photo where nom = 'depart'),
  'scan : apprendre puis oublier = état de départ EXACT');

-- --------------------------------------------- deux codes, aucune ligne ---
select is(pg_temp.valeur('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learn_document_v2('essai-h5-0000000000000000', 'siren:essai111', 'Essai 111',
    array['ESSAI_A','ESSAI_B'], '{"pain":3}'::jsonb, '{}'::jsonb, 'native', null, null, null)$$),
  'true', 'deux codes sans ligne : appris');
select is((select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
             from public.facturation_wordpool_emetteur where issuer = 'siren:essai111'),
  'ESSAI_A/pain=3', 'deux codes sans ligne : rien dans les nuages par émetteur (jamais mélangés)');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learned_docs_forget('essai-h5-0000000000000000')$$), 'ok', 'oublier H5');

-- --------------------------------------------------------------- corriger ---
select is(pg_temp.valeur('a6000000-0000-4000-8000-000000000001', pg_temp.apprendre_h1()),
  'true', 'H1 réapprise');
update public.facturation_learned_docs set created_at = '2026-01-02 03:04:05+00', nom_fichier = 'h1.pdf'
 where hash = 'essai-h1-0000000000000000';
-- Remplacement UN pour UN : ESSAI_A -> ESSAI_D (ESSAI_B garde sa ligne douteuse).
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learned_docs_corriger('essai-h1-0000000000000000', 'siren:essai111',
    'Essai 111', array['ESSAI_D','ESSAI_B'], '{}'::jsonb)$$), 'ok', 'corriger A -> D');
select is((select format('%s|%s|%s|%s|%s', lignes -> 0 ->> 'code', refus, montants, created_at = '2026-01-02 03:04:05+00', nom_fichier)
             from public.facturation_learned_docs where hash = 'essai-h1-0000000000000000'),
  'ESSAI_D|["ESSAI_C"]|{"ESSAI_B": 5, "ESSAI_D": 10}|t|h1.pdf',
  'corriger garde montants, lignes (passées au nouveau code), refus, date et nom');
select is((select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
             from public.facturation_wordpool_emetteur where issuer = 'siren:essai111'),
  'ESSAI_A/pain=3,ESSAI_D/farine=1,ESSAI_D/pain=2', 'corriger : le nuage suit le nouveau code');

-- ----------------------------------------------------------------- regrouper ---
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_emetteurs_regrouper('siren:essai111', 'siren:essai222')$$), 'ok', 'regrouper 111 -> 222');
select is((select string_agg(format('%s/%s/%s=%s', issuer, code, token, count), ',' order by issuer, code, token)
             from public.facturation_wordpool_emetteur where issuer like 'siren:essai%'),
  'siren:essai222/ESSAI_A/pain=4,siren:essai222/ESSAI_D/farine=1,siren:essai222/ESSAI_D/pain=2',
  'regrouper : nuages déplacés, comptes additionnés');
select is((select string_agg(format('%s/%s=%s', issuer, code, count), ',' order by issuer, code)
             from public.facturation_refus where issuer like 'siren:essai%'),
  'siren:essai222/ESSAI_C=1,siren:essai222/ESSAI_Z=2', 'regrouper : refus déplacés');
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learned_docs_forget('essai-h1-0000000000000000')$$), 'ok', 'oublier H1 après le regroupement');
select is((select string_agg(format('%s/%s/%s=%s', issuer, code, token, count), ',' order by issuer, code, token)
             from public.facturation_wordpool_emetteur where issuer like 'siren:essai%')
          || ' ; ' ||
          (select string_agg(format('%s/%s=%s', issuer, code, count), ',' order by issuer, code)
             from public.facturation_refus where issuer like 'siren:essai%'),
  'siren:essai222/ESSAI_A/pain=4 ; siren:essai222/ESSAI_Z=2',
  'oublier après regrouper : retire les apports sous la cible, garde l''état de départ additionné');

-- --------------------------------------------------- facture de l'ancien chemin ---
select is(pg_temp.valeur('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learn_document('essai-h3-0000000000000000', 'siren:essai222', 'Essai 222',
    array['ESSAI_A'], '{"pain":2}'::jsonb, '{}'::jsonb, 'native')$$), 'true', 'ancien chemin : appris');
update public.facturation_learned_docs set montants = '{"ESSAI_A": 7}' where hash = 'essai-h3-0000000000000000';
select is(pg_temp.faire('a6000000-0000-4000-8000-000000000001',
  $$select public.facturation_learned_docs_corriger('essai-h3-0000000000000000', 'siren:essai222',
    'Essai 222', array['ESSAI_E'], '{}'::jsonb)$$), 'ok', 'ancien chemin : corriger A -> E');
select is((select format('%s|%s', montants, lignes) from public.facturation_learned_docs
            where hash = 'essai-h3-0000000000000000')
          || ' ; ' || (select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
                         from public.facturation_wordpool_emetteur where issuer = 'siren:essai222'),
  '{"ESSAI_E": 7}| ; ESSAI_A/pain=4',
  'ancien chemin : corriger garde (et renomme) le montant, n''apprend rien par émetteur');

select * from finish();
rollback;
