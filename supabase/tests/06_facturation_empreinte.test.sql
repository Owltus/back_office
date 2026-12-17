-- =============================================================================
-- 06_facturation_empreinte.test.sql — fournisseur reconnu à son empreinte
-- (2026-12-17, migration 20261217110000).
--
-- L'empreinte d'un fournisseur : les mots de TOUTES ses factures récentes et
-- d'aucun autre fournisseur. Base LOCALE seulement ; tout est créé dans la
-- transaction (annulée à la fin), mots de test `zzemp%`, datés de 2099 pour
-- être parmi les 1 000 factures les plus récentes.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(5);

set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('a7400000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'empreinte@exemple.test', 'x', now(), now()),
       ('a7400000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'sans-droit@exemple.test', 'x', now(), now());
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a7400000-0000-4000-8000-000000000001', 'empreinte@exemple.test', 'E', 'utilisateur', 'E', 'E'),
  ('a7400000-0000-4000-8000-000000000002', 'sans-droit@exemple.test', 'S', 'utilisateur', 'S', 'S');
insert into public.user_page_permissions (user_id, page, level) values
  ('a7400000-0000-4000-8000-000000000001', 'facturation', 'lecture');
insert into public.facturation_learned_docs
  (hash, issuer, codes, comptes, montants, deltas, lignes, refus, created_at) values
  ('zzemp-doc-0000001', 'zzemp-alpha', '{ZZEMP}', '{}', '{}',
   '{"zzempa1":1,"zzempa2":2,"zzempcommun":1,"zzempparfois":1}', '[]', '[]', '2099-01-01'),
  ('zzemp-doc-0000002', 'zzemp-alpha', '{ZZEMP}', '{}', '{}',
   '{"zzempa1":1,"zzempa2":1,"zzempcommun":1}', '[]', '[]', '2099-01-02'),
  ('zzemp-doc-0000003', 'zzemp-beta', '{ZZEMP}', '{}', '{}',
   '{"zzempb1":1,"zzempcommun":1}', '[]', '[]', '2099-01-03');
set local session_replication_role = origin;

create function pg_temp.en(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', uid), true);
  perform set_config('role', 'authenticated', true);
end $$;

select pg_temp.en('a7400000-0000-4000-8000-000000000001');
create temp table r on commit drop as
select issuer, mots from public.facturation_empreinte_emetteur(
  array['zzempa1', 'zzempa2', 'zzempcommun', 'zzempparfois', 'zzempb1']);
reset role;

select is((select mots from r where issuer = 'zzemp-alpha'), 2,
  'empreinte : les mots de TOUTES ses factures, pas un mot d''une seule');
select is((select mots from r where issuer = 'zzemp-beta'), 1,
  'un mot de plusieurs fournisseurs n''est l''empreinte de personne');
select is((select issuer from r order by mots desc limit 1), 'zzemp-alpha',
  'le fournisseur à la plus grande empreinte d''abord');

select pg_temp.en('a7400000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.facturation_empreinte_emetteur(array['zzempa1', 'zzempa2'])),
  0, 'sans droit sur la page : le journal est invisible, rien n''est reconnu');
reset role;

select ok(not has_function_privilege('anon',
  'public.facturation_empreinte_emetteur(text[])', 'execute'),
  'anon ne peut pas l''exécuter');

select * from finish();
rollback;
