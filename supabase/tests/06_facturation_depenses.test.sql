-- =============================================================================
-- 06_facturation_depenses.test.sql — totaux HT par compte, code et fournisseur
-- (plan facturation-galaxie-depenses-2026-12-09, étape 1 ; migration
-- 20261209150000). Base LOCALE seulement.
--
-- Comptes et données créés DANS la transaction (annulée à la fin) : le test
-- tourne aussi sur une copie de la prod. Les lectures ne regardent que les
-- codes de test (`ZZDEP%`), dans des années sans facture réelle (2001).
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
select ('a7200000-0000-4000-8000-00000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'depenses-' || x || '@exemple.test', 'x', now(), now()
  from unnest(array['1','2']) x;
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a7200000-0000-4000-8000-000000000001', 'depenses-1@exemple.test', 'L', 'utilisateur', 'L', 'L'),
  ('a7200000-0000-4000-8000-000000000002', 'depenses-2@exemple.test', 'S', 'utilisateur', 'S', 'S');
-- 1 = lecteur de la page facturation ; 2 = aucun droit sur la page.
insert into public.user_page_permissions (user_id, page, level) values
  ('a7200000-0000-4000-8000-000000000001', 'facturation', 'lecture');

-- ------------------------------------------------------------ données ------
insert into public.facturation_ref_comptes (compte, libelle) values
  ('6ZZ00001', 'Compte A'), ('6ZZ00002', 'Compte B'), ('6ZZ00003', 'Compte C');
-- ZZDEPA et ZZDEPB : un seul compte au référentiel ; ZZDEPM : deux comptes.
insert into public.facturation_ref_imputations (code_analytique, compte, section, libelle) values
  ('ZZDEPA', '6ZZ00001', 'SECA', 'Code A'),
  ('ZZDEPB', '6ZZ00002', 'SECB', 'Code B'),
  ('ZZDEPM', '6ZZ00002', 'SECM', 'Code M sur B'),
  ('ZZDEPM', '6ZZ00003', 'SECM', 'Code M sur C');
insert into public.facturation_issuers (name, display, count) values
  ('siren:depense01', 'Dépense Un', 3);
insert into public.facturation_learned_docs (hash, issuer, codes, comptes, montants, created_at) values
  -- Deux codes, chacun SON montant et son compte choisi.
  ('zzdep-d1', 'siren:depense01', '{ZZDEPA,ZZDEPB}',
   '{"ZZDEPA":"6ZZ00001","ZZDEPB":"6ZZ00002"}', '{"ZZDEPA":100.5,"ZZDEPB":40}',
   '2001-03-10 12:00:00+00'),
  -- Sans montant, sans compte choisi (repli : compte unique de ZZDEPA) ;
  -- 23:30 UTC le 31/03 = 01:30 le 01/04 à Paris.
  ('zzdep-d2', 'siren:depense01', '{ZZDEPA}', '{}', null,
   '2001-03-31 23:30:00+00'),
  -- Sans fournisseur ; ZZDEPM a deux comptes et aucun choisi : ''.
  ('zzdep-d3', null, '{ZZDEPM}', '{}', '{"ZZDEPM":7}',
   '2001-02-15 12:00:00+00'),
  -- ZZDEPM avec son compte choisi.
  ('zzdep-d4', 'siren:depense01', '{ZZDEPM}', '{"ZZDEPM":"6ZZ00003"}', '{"ZZDEPM":5}',
   '2001-03-10 12:00:00+00');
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

-- Rend la 1re valeur de p_sql sous l'identité (ou l'erreur).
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

-- Photo des lignes de test rendues pour la période, lue sous l'identité.
create function pg_temp.photo(p_sub text, p_du text default 'null', p_au text default 'null') returns text
language sql as $$
  select pg_temp.lire(p_sub, format(
    $q$select coalesce(string_agg(format('%%s|%%s|%%s|%%s|%%s|%%s', compte, code, emetteur,
                                         total_ht, factures, sans_montant), ' ; '
                                  order by compte, code, emetteur), '-')
         from public.facturation_depenses(%s::date, %s::date) where code like 'ZZDEP%%'$q$,
    p_du, p_au))
$$;

-- --------------------------------------------------------------- droits ---
select is(pg_temp.lire('a7200000-0000-4000-8000-000000000001',
  $$select count(*)::text from public.facturation_depenses() where code like 'ZZDEP%'$$),
  '4', 'le lecteur de la page facturation voit les dépenses');
select is(pg_temp.lire('a7200000-0000-4000-8000-000000000002',
  $$select count(*)::text from public.facturation_depenses()$$),
  '0', 'un compte sans droit sur la page ne voit aucune ligne');
select is(pg_temp.lire('anon', $$select count(*)::text from public.facturation_depenses()$$),
  'err=42501:permission denied for function facturation_depenses', 'anon refusé');
select is((select string_agg(r.rolname, ',' order by r.rolname)
             from pg_proc p, aclexplode(p.proacl) a, pg_roles r
            where p.oid = 'public.facturation_depenses(date, date)'::regprocedure
              and a.grantee = r.oid and a.privilege_type = 'EXECUTE'
              and r.rolname in ('anon', 'authenticated', 'public')),
  'authenticated', 'execute : authenticated seulement (ni PUBLIC ni anon)');
select ok((select not p.prosecdef and p.provolatile = 's'
             from pg_proc p where p.oid = 'public.facturation_depenses(date, date)'::regprocedure),
  'security invoker et stable');

-- ------------------------------------------------------------ contenu ---
select is(pg_temp.photo('a7200000-0000-4000-8000-000000000001'),
  '|ZZDEPM||7|1|0 ; 6ZZ00001|ZZDEPA|siren:depense01|100.5|2|1 ; 6ZZ00002|ZZDEPB|siren:depense01|40|1|0 ; 6ZZ00003|ZZDEPM|siren:depense01|5|1|0',
  'tout : chaque code son montant, sans montant à part, repli du compte unique, '''' sans compte choisi');
select is(pg_temp.lire('a7200000-0000-4000-8000-000000000001',
  $$select sum(factures)::text from public.facturation_depenses() where emetteur = 'siren:depense01' and code in ('ZZDEPA','ZZDEPB')$$),
  '3', 'la facture à deux codes compte une fois par code (d1 deux fois, d2 une fois)');
select is(pg_temp.lire('a7200000-0000-4000-8000-000000000001',
  $$select sum(total_ht)::text from public.facturation_depenses() where code like 'ZZDEP%'$$),
  '152.5', 'total = somme des montants par code, jamais la facture entière ni un zéro');
select is(pg_temp.lire('a7200000-0000-4000-8000-000000000001',
  $$select concat_ws('|', compte_libelle, code_libelle, section, emetteur_nom)
      from public.facturation_depenses() where code = 'ZZDEPA'$$),
  'Compte A|Code A|SECA|Dépense Un', 'libellés du compte, du code, section et nom du fournisseur');
select is(pg_temp.lire('a7200000-0000-4000-8000-000000000001',
  $$select concat_ws('|', compte_libelle, code_libelle, section, emetteur_nom)
      from public.facturation_depenses() where code = 'ZZDEPM' and compte = '6ZZ00003'$$),
  'Compte C|Code M sur C|SECM|Dépense Un', 'libellé du code pris au compte de la ligne');
select is(pg_temp.lire('a7200000-0000-4000-8000-000000000001',
  $$select concat_ws('|', compte_libelle, code_libelle, emetteur_nom)
      from public.facturation_depenses() where code = 'ZZDEPM' and compte = ''$$),
  '|Code M sur B|', 'compte non choisi : libellé vide, sans fournisseur : nom vide');

-- ------------------------------------------------------------ période ---
select is(pg_temp.photo('a7200000-0000-4000-8000-000000000001', $$'2001-03-01'$$, $$'2001-03-31'$$),
  '6ZZ00001|ZZDEPA|siren:depense01|100.5|1|0 ; 6ZZ00002|ZZDEPB|siren:depense01|40|1|0 ; 6ZZ00003|ZZDEPM|siren:depense01|5|1|0',
  'mars : bornes incluses, le 31/03 23:30 UTC est le 01/04 à Paris');
select is(pg_temp.photo('a7200000-0000-4000-8000-000000000001', $$'2001-04-01'$$, 'null'),
  '6ZZ00001|ZZDEPA|siren:depense01|0|1|1',
  'depuis le 01/04 sans fin : la seule facture sans montant (total 0, une sans montant)');
select is(pg_temp.photo('a7200000-0000-4000-8000-000000000001', 'null', $$'2001-02-15'$$),
  '|ZZDEPM||7|1|0', 'sans début jusqu''au 15/02 inclus');

select * from finish();
rollback;
