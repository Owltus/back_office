-- =============================================================================
-- 06_facturation_meme_code.test.sql — un même code sur plusieurs comptes
-- (demande utilisateur du 2026-12-17, migration 20261217100000).
--
-- Le journal garde les codes purs ; la 2e imputation d'un code vit sous la clé
-- `code#2` de `comptes` et `montants`. Dépenses, mémoire émetteur → compte et
-- correction depuis l'historique la lisent. Base LOCALE seulement ; tout est
-- créé dans la transaction (annulée à la fin), codes de test `ZZMC%`.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(8);

set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('a7300000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'meme-code@exemple.test', 'x', now(), now());
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a7300000-0000-4000-8000-000000000001', 'meme-code@exemple.test', 'G', 'utilisateur', 'G', 'G');
insert into public.user_page_permissions (user_id, page, level) values
  ('a7300000-0000-4000-8000-000000000001', 'facturation', 'gestion');

insert into public.facturation_ref_comptes (compte, libelle) values
  ('6ZZMC001', 'Pièces'), ('6ZZMC002', 'Main-d''œuvre');
insert into public.facturation_ref_imputations (code_analytique, compte, section, libelle) values
  ('ZZMCA', '6ZZMC001', 'SECMC', 'Entretien'),
  ('ZZMCA', '6ZZMC002', 'SECMC', 'Entretien'),
  ('ZZMCB', '6ZZMC001', 'SECMC', 'Autre');
insert into public.facturation_learned_docs
  (hash, issuer, codes, comptes, montants, deltas, lignes, refus, created_at) values
  -- ZZMCA deux fois : pièces 120, main-d'œuvre 80.
  ('zzmc-doc-000000001', 'zzmc-fournisseur', '{ZZMCA}',
   '{"ZZMCA":"6ZZMC001","ZZMCA#2":"6ZZMC002"}', '{"ZZMCA":120,"ZZMCA#2":80}',
   '{}', '[]', '[]', '2001-05-10 12:00:00+00'),
  -- Une clé dont le code n'est pas au journal : ignorée.
  ('zzmc-doc-000000002', 'zzmc-fournisseur', '{ZZMCB}',
   '{"ZZMCB":"6ZZMC001","ZZMCA#2":"6ZZMC002"}', '{"ZZMCB":10,"ZZMCA#2":999}',
   '{}', '[]', '[]', '2001-05-11 12:00:00+00');
set local session_replication_role = origin;

create function pg_temp.en_gestion() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    '{"sub":"a7300000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.en_postgres() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

select pg_temp.en_gestion();
create temp table photo on commit drop as
select string_agg(format('%s|%s|%s|%s', compte, code, total_ht, factures), ' ; '
                  order by compte, code) as v
  from public.facturation_depenses('2001-05-01', '2001-05-31') where code like 'ZZMC%';
reset role;

select is((select v from photo),
  '6ZZMC001|ZZMCA|120|1 ; 6ZZMC001|ZZMCB|10|1 ; 6ZZMC002|ZZMCA|80|1',
  'dépenses : chaque imputation sur son compte ; clé sans son code ignorée');

select is((select string_agg(format('%s|%s|%s', code_analytique, compte, n), ' ; '
                             order by code_analytique, compte)
             from public.facturation_issuer_memory where issuer = 'zzmc-fournisseur'),
  'ZZMCA|6ZZMC001|1 ; ZZMCA|6ZZMC002|1 ; ZZMCB|6ZZMC001|1',
  'mémoire émetteur : les deux comptes du même code comptent');

-- ------------------------------------------- correction depuis l'historique
-- Même code, émetteur changé : l'imputation en plus garde son montant.
select pg_temp.en_gestion();
select public.facturation_learned_docs_corriger('zzmc-doc-000000001', 'zzmc-autre', 'Autre',
  '{ZZMCA}', '{"ZZMCA":"6ZZMC001","ZZMCA#2":"6ZZMC002"}');
reset role;
select is((select montants from public.facturation_learned_docs where hash = 'zzmc-doc-000000001'),
  '{"ZZMCA":120,"ZZMCA#2":80}'::jsonb, 'correction : le montant de ZZMCA#2 est gardé');
select is((select codes from public.facturation_learned_docs where hash = 'zzmc-doc-000000001'),
  '{ZZMCA}'::text[], 'le journal garde le code pur');
select is((select comptes from public.facturation_learned_docs where hash = 'zzmc-doc-000000001'),
  '{"ZZMCA":"6ZZMC001","ZZMCA#2":"6ZZMC002"}'::jsonb, 'les deux comptes sont gardés');

-- Remplacement un pour un : ZZMCA → ZZMCB, ses deux imputations suivent.
select pg_temp.en_gestion();
select public.facturation_learned_docs_corriger('zzmc-doc-000000001', 'zzmc-autre', 'Autre',
  '{ZZMCB}', '{"ZZMCB":"6ZZMC001","ZZMCB#2":"6ZZMC002"}');
reset role;
select is((select montants from public.facturation_learned_docs where hash = 'zzmc-doc-000000001'),
  '{"ZZMCB":120,"ZZMCB#2":80}'::jsonb, 'remplacement : code et imputation en plus suivent');

-- Le code retiré : son imputation en plus part avec lui.
select pg_temp.en_gestion();
select public.facturation_learned_docs_corriger('zzmc-doc-000000002', 'zzmc-fournisseur', 'F',
  '{ZZMCB}', '{"ZZMCB":"6ZZMC001"}');
reset role;
select is((select montants from public.facturation_learned_docs where hash = 'zzmc-doc-000000002'),
  '{"ZZMCB":10}'::jsonb, 'une clé dont le code n''est plus là disparaît');

-- Une seule ligne par imputation dans la mémoire, émetteur corrigé.
select is((select string_agg(format('%s|%s', code_analytique, compte), ' ; '
                             order by code_analytique, compte)
             from public.facturation_issuer_memory where issuer = 'zzmc-autre'),
  'ZZMCB|6ZZMC001 ; ZZMCB|6ZZMC002', 'mémoire du fournisseur corrigé');

select * from finish();
rollback;
