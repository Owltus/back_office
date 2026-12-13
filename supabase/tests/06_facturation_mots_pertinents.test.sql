-- =============================================================================
-- 06_facturation_mots_pertinents.test.sql — mots courants, une voix par
-- fournisseur, vidage des mots (plan facturation-mots-pertinents-2026-12-13,
-- migrations 20261213100000 et 20261213110000). Base LOCALE seulement ; tourne aussi
-- sur une copie de la prod (tout est créé dans la transaction, puis annulé).
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(22);

-- ------------------------------------------------------------ comptes ------
set local session_replication_role = replica;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
values ('a9000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'mots-pertinents-1@exemple.test', 'x', now(), now());
insert into public.profiles (id, email, display_name, role, first_name, last_name) values
  ('a9000000-0000-4000-8000-000000000001', 'mots-pertinents-1@exemple.test', 'G', 'utilisateur', 'G', 'G');
insert into public.user_page_permissions (user_id, page, level) values
  ('a9000000-0000-4000-8000-000000000001', 'facturation', 'gestion');
set local session_replication_role = origin;

create function pg_temp.en_tant_que(p_sub text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Les trois tables d'apprentissage des imputations PERT_*, mots compris.
create function pg_temp.glob() returns text
language sql as $$
  select concat_ws(' | ',
    (select string_agg(format('%s/%s=%s', code, token, count), ',' order by code, token)
       from public.facturation_wordpool where code like 'PERT\_%'),
    (select string_agg(format('%s/%s/%s=%s', issuer, code, token, count), ',' order by issuer, code, token)
       from public.facturation_wordpool_emetteur where code like 'PERT\_%'),
    (select string_agg(format('%s:%s:%s:%s', hash, deltas, lignes, montants), ',' order by hash)
       from public.facturation_learned_docs where hash like 'pert-%'))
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
      perform pg_temp.en_tant_que('a9000000-0000-4000-8000-000000000001');
      execute s;
      perform set_config('role', 'postgres', true);
      perform set_config('request.jwt.claims', '', true);
    end loop;
    if p_final_moi then perform pg_temp.en_tant_que('a9000000-0000-4000-8000-000000000001'); end if;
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

-- Une facture : produits en ligne claire, le reste du texte dans `deltas`.
create function pg_temp.f(p_n int, p_issuer text, p_code text, p_mot text, p_claire boolean default true) returns text
language sql as $$
  select format($q$select public.facturation_learn_document_v2(%L, %L, 'Pert', array[%L],
    %L::jsonb, '{}'::jsonb, 'native', %L::jsonb, null, %L::jsonb)$q$,
    'pert-' || p_n || '-0000000000000000', p_issuer, p_code,
    jsonb_build_object('zzlegal', 2, p_mot, 1),
    case when p_claire then jsonb_build_array(jsonb_build_object('code', p_code, 'montant', 10,
      'mots', jsonb_build_object(p_mot, 1), 'claire', true, 'provenance', 'clique')) else '[]'::jsonb end,
    jsonb_build_object(p_code, 10))
$$;
create function pg_temp.savoir(p_chemin text) returns text
language sql as $$ select format('select coalesce((public.facturation_savoir_global() #> %L)::text, ''rien'')', p_chemin) $$;
create function pg_temp.courant(p_mot text) returns text
language sql as $$ select format('select (public.facturation_savoir_global() -> ''courants'' ? %L)::text', p_mot) $$;

-- Sur une copie de la prod, le seuil de 15 % dépendrait des factures copiées.
set local session_replication_role = replica;
delete from public.facturation_learned_docs;
set local session_replication_role = origin;

-- ---------------------------------------------------------- mots courants ---
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzvis'), pg_temp.f(2,'siren:pert2','PERT_A','zzvis'),
  $$select public.facturation_learn_document_v2('pert-3-0000000000000000','siren:pert3','Pert','{PERT_A,PERT_B}',
    '{"zzvis":1,"zzmastic":1,"zzlegal":1}','{}','native',
    '[{"code":"PERT_A","montant":1,"mots":{"zzvis":1},"claire":true},{"code":"PERT_B","montant":1,"mots":{"zzmastic":1},"claire":true}]',null,null)$$],
  $$select public.facturation_savoir_global() ->> 'courants'$$, true), '["zzlegal"]',
  'deux imputations : le mot d''une ligne claire garde la sienne, la mention compte pour les deux');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), pg_temp.f(2,'siren:pert2','PERT_B','zzlilas')],
  pg_temp.courant('zzlegal'), true), 'false', 'deux fournisseurs : pas courant');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), pg_temp.f(2,'siren:pert2','PERT_B','zzlilas'),
                              pg_temp.f(3,'siren:pert3','PERT_A','zziris')],
  pg_temp.courant('zzlegal'), true), 'true', 'trois fournisseurs, deux imputations : courant (texte entier, jamais appris en ligne)');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzvis'), pg_temp.f(2,'siren:pert2','PERT_A','zzvis'),
                              pg_temp.f(3,'siren:pert3','PERT_A','zzvis')],
  pg_temp.courant('zzvis'), true), 'false', 'trois fournisseurs d''UNE imputation : le mot reste');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), pg_temp.f(2,'siren:pert1','PERT_B','zzrose'),
                              pg_temp.f(3,'siren:pert1','PERT_C','zzrose')],
  pg_temp.courant('zzlegal'), true), 'false', 'trois factures d''un seul fournisseur : pas courant');

-- ---------------------------------------------------- une voix par fournisseur ---
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), pg_temp.f(2,'siren:pert1','PERT_A','zzrose'),
                              pg_temp.f(3,'siren:pert2','PERT_A','zzrose')],
  pg_temp.savoir('{voix,PERT_A,zzrose}'), true), '2', 'trois factures, deux fournisseurs : deux voix');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), pg_temp.f(2,'siren:pert1','PERT_B','zzrose')],
  pg_temp.savoir('{total,zzrose}'), true), '1', 'un fournisseur à deux imputations : un au total');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), $$select public.facturation_wordpool_forget_code('PERT_A')$$],
  pg_temp.savoir('{voix,PERT_A}'), true), 'rien', 'réinitialiser une imputation retire ses voix');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), $$select public.facturation_learned_docs_forget('pert-1-0000000000000000')$$],
  pg_temp.savoir('{voix,PERT_A}'), true), 'rien', 'apprendre puis oublier : état de départ');

-- --------------------------------------------------------- vider les mots ---
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), $$select public.facturation_vider_mots(null, array['siren:pert1'])$$]),
  'pert-1-0000000000000000:{}:[{"code": "PERT_A", "mots": {}, "claire": true, "montant": 10, "provenance": "clique"}]:{"PERT_A": 10}',
  'plus aucun mot ; imputation, ligne et montant restent');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom', false), $$select public.facturation_vider_mots(array['pert-1-0000000000000000'], null)$$]),
  'pert-1-0000000000000000:{}:[]:{"PERT_A": 10}', 'par empreinte, facture sans ligne claire');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), pg_temp.f(2,'siren:pert2','PERT_A','zznom'),
                              $$select public.facturation_vider_mots(null, array['siren:pert1'])$$],
  $$select string_agg(issuer || '/' || token || '=' || count, ',') from facturation_wordpool_emetteur where code = 'PERT_A'$$),
  'siren:pert2/zznom=1', 'un autre fournisseur garde les siens');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), pg_temp.f(2,'siren:pert2','PERT_A','zznom'),
                              $$select public.facturation_vider_mots(null, array['siren:pert1'])$$],
  $$select count::text from facturation_wordpool where code = 'PERT_A' and token = 'zznom'$$),
  '1', 'nuage global : seul son apport est retiré');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), $$select public.facturation_vider_mots(null, array['siren:pert1'])$$,
                              'select public.facturation_reconstruire_emetteurs()'],
  $$select count(*)::text from facturation_wordpool where code = 'PERT_A'$$), '0', 'reconstruire ne les ramène pas');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), $$select public.facturation_vider_mots(null, array['siren:pert1'])$$,
                              $$select public.facturation_learned_docs_forget('pert-1-0000000000000000')$$]),
  '', 'vider puis oublier : état de départ');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), $$select public.facturation_vider_mots(null, array['siren:pert1'])$$],
  $$select public.facturation_vider_mots(null, array['siren:pert1'])::text$$, true), '0', 'une seconde fois : rien à faire');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom')],
  $$select public.facturation_vider_mots(null, null)::text$$, true), '0', 'sans cible : rien');
-- Marque durable : le nom affiché change, le fournisseur reste « sans mots ».
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), $$select public.facturation_vider_mots(null, array['siren:pert1'])$$,
                              pg_temp.f(2,'siren:pert1','PERT_A','zzclient')]),
  'pert-1-0000000000000000:{}:[{"code": "PERT_A", "mots": {}, "claire": true, "montant": 10, "provenance": "clique"}]:{"PERT_A": 10},'
  'pert-2-0000000000000000:{}:[{"code": "PERT_A", "mots": {}, "claire": true, "montant": 10, "provenance": "clique"}]:{"PERT_A": 10}',
  'facture suivante du fournisseur marqué : aucun mot, même envoyé');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'), $$select public.facturation_marquer_sans_mots('siren:pert1')$$,
                              pg_temp.f(2,'siren:pert1','PERT_A','zzclient')],
  $$select string_agg(token, ',' order by token) from facturation_wordpool where code = 'PERT_A'$$), 'zzrose',
  'marquer : les anciens mots restent, les nouveaux ne sont plus appris');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zznom'), $$select public.facturation_vider_mots(array['pert-1-0000000000000000'], null)$$,
                              pg_temp.f(2,'siren:pert1','PERT_A','zzrose')],
  pg_temp.savoir('{voix,PERT_A,zzrose}'), true), '1', 'vider UNE facture ne marque pas son fournisseur');
select is(pg_temp.apres(array[pg_temp.f(1,'siren:pert1','PERT_A','zzrose'),
                              $$select public.facturation_learned_docs_record('pert-9-0000000000000000','siren:pert9',array['PERT_A'],'{"zz":"x"}'::jsonb,'native')$$],
  pg_temp.savoir('{voix,PERT_A,zzrose}'), true), '1', 'une entrée mal formée ne casse pas la lecture');
select ok(not has_function_privilege('anon', 'public.facturation_vider_mots(text[],text[])', 'execute')
      and not has_function_privilege('anon', 'public.facturation_savoir_global()', 'execute'), 'anon : aucun droit');

select * from finish();
rollback;
