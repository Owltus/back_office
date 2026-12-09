-- 2026-12-09 — Facturation : emplacement du tampon PAR FOURNISSEUR, et SIREN
-- vus sur les factures (plan `plan/facturation-seance-tampon-2026-12-09/`,
-- étape 3, et la table de l'étape 2).
--
-- Migration d'AJOUT : deux tables, deux fonctions, corps des opérations sur les
-- émetteurs redéfinis sous le même nom et la même signature (relais `public`
-- inchangés). Aucune donnée écrite.
--
-- 1. `facturation_tampon_emplacements(issuer_key, page, x, y, echelle)` : où
--    était le tampon sur la dernière facture TAMPONNÉE du fournisseur (D3),
--    partagé entre tous les postes et comptes (D2). Clé = clé émetteur de
--    l'apprentissage (`cleEmetteur` côté client). `page` = numéro de page
--    (0 = première, bornée au nombre de pages de la facture à la relecture) ;
--    `x`, `y` = coin haut-gauche en PROPORTION de la page ; `echelle` = largeur
--    du cartouche en proportion de la largeur de la page (D4).
-- 2. `facturation_sirens_vus(siren, issuer_key)` : tous les SIREN valides lus
--    sur une facture tamponnée, avec la clé de son fournisseur.
--    `facturation_sirens_hotel()` rend ceux vus chez au moins 3 fournisseurs
--    DIFFÉRENTS : le SIREN de l'hôtel (bloc client), jamais une clé d'émetteur
--    (D5). Lecture `security invoker` : la RLS de la table s'applique.
-- 3. Écriture : `facturation_tampon_retenir` seulement (gestion de la page
--    facturation, comme l'apprentissage) ; aucune écriture directe (RLS sans
--    policy d'écriture, comme les nuages par émetteur).
-- 4. Symétrie avec les émetteurs : `issuer_rename`, `issuer_merge`,
--    `emetteurs_regrouper` font suivre l'emplacement (celui de la CIBLE est
--    gardé s'il existe) et les SIREN vus ; `issuer_delete` les retire.

-- ------------------------------------------------------------ emplacements ---
create table if not exists public.facturation_tampon_emplacements (
  issuer_key text not null,
  page integer not null
    constraint facturation_tampon_emplacements_page_bornee check (page >= 0 and page <= 9999),
  x real not null
    constraint facturation_tampon_emplacements_x_borne check (x >= 0 and x <= 1),
  y real not null
    constraint facturation_tampon_emplacements_y_borne check (y >= 0 and y <= 1),
  echelle real not null
    constraint facturation_tampon_emplacements_echelle_bornee check (echelle > 0 and echelle <= 1),
  updated_at timestamptz not null default now(),
  constraint facturation_tampon_emplacements_pkey primary key (issuer_key)
);
-- Lectures `.in('issuer_key', …)` : servies par la clé primaire.

alter table public.facturation_tampon_emplacements enable row level security;
create policy "tampon_emplacements read (page:facturation)"
  on public.facturation_tampon_emplacements for select to authenticated
  using ((( select private.page_level_rank(private.get_page_level('facturation'::text)) as page_level_rank) >= 1));

-- ---------------------------------------------------------------- SIREN vus ---
create table if not exists public.facturation_sirens_vus (
  siren text not null
    constraint facturation_sirens_vus_siren_format check (siren ~ '^[0-9]{9}$'),
  issuer_key text not null,
  constraint facturation_sirens_vus_pkey primary key (siren, issuer_key)
);
-- Suivi des émetteurs (renommer, regrouper, supprimer) : par `issuer_key`.
create index if not exists facturation_sirens_vus_issuer_idx
  on public.facturation_sirens_vus (issuer_key);

alter table public.facturation_sirens_vus enable row level security;
create policy "sirens_vus read (page:facturation)"
  on public.facturation_sirens_vus for select to authenticated
  using ((( select private.page_level_rank(private.get_page_level('facturation'::text)) as page_level_rank) >= 1));

-- Lecture seule pour l'app (RLS : rang ≥ 1 en lecture, aucune policy d'écriture),
-- anon n'a rien. Mêmes privilèges que les nuages par émetteur.
revoke all on table public.facturation_tampon_emplacements from public, anon;
revoke all on table public.facturation_sirens_vus from public, anon;
grant select, insert, update, delete on table public.facturation_tampon_emplacements to authenticated;
grant select, insert, update, delete on table public.facturation_sirens_vus to authenticated;
grant all on table public.facturation_tampon_emplacements to service_role;
grant all on table public.facturation_sirens_vus to service_role;

-- --------------------------------------------------------------- retenir ---
create or replace function private.facturation_tampon_retenir(
  p_issuer text,
  p_page integer,
  p_x real,
  p_y real,
  p_echelle real,
  p_sirens text[]
) returns void
  language plpgsql
  security definer
  set search_path to ''
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  -- Même règle que l'apprentissage : sous 4 caractères, pas d'émetteur.
  if char_length(coalesce(p_issuer, '')) < 4 then
    raise exception 'Nom d''émetteur trop court (4 caractères au moins)' using errcode = '22023';
  end if;
  if p_page is null or p_page < 0 or p_page > 9999
     or p_x is null or p_x < 0 or p_x > 1 or p_x = 'NaN'::real
     or p_y is null or p_y < 0 or p_y > 1 or p_y = 'NaN'::real
     or p_echelle is null or p_echelle <= 0 or p_echelle > 1 or p_echelle = 'NaN'::real then
    raise exception 'Emplacement invalide' using errcode = '22023';
  end if;
  if cardinality(coalesce(p_sirens, '{}')) > 50 then
    raise exception 'Trop de SIREN' using errcode = '22023';
  end if;

  insert into public.facturation_tampon_emplacements (issuer_key, page, x, y, echelle, updated_at)
  values (p_issuer, p_page, p_x, p_y, p_echelle, now())
  on conflict (issuer_key)
  do update set page = excluded.page,
                x = excluded.x,
                y = excluded.y,
                echelle = excluded.echelle,
                updated_at = now();

  -- SIREN bien formés seulement ; un mal formé est ignoré (jamais une erreur :
  -- l'emplacement est retenu quand même).
  insert into public.facturation_sirens_vus (siren, issuer_key)
  select distinct s.siren, p_issuer
    from unnest(coalesce(p_sirens, '{}')) s(siren)
   where s.siren ~ '^[0-9]{9}$'
  on conflict (siren, issuer_key) do nothing;
end;
$function$;

create or replace function public.facturation_tampon_retenir(
  p_issuer text,
  p_page integer,
  p_x real,
  p_y real,
  p_echelle real,
  p_sirens text[]
) returns void
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_tampon_retenir(p_issuer, p_page, p_x, p_y, p_echelle, p_sirens) $$;

revoke all on function private.facturation_tampon_retenir(text, integer, real, real, real, text[]) from public, anon;
revoke all on function public.facturation_tampon_retenir(text, integer, real, real, real, text[]) from public, anon;
grant execute on function private.facturation_tampon_retenir(text, integer, real, real, real, text[]) to authenticated, service_role;
grant execute on function public.facturation_tampon_retenir(text, integer, real, real, real, text[]) to authenticated, service_role;

-- ---------------------------------------------------------- SIREN de l'hôtel ---
-- `security invoker` : la RLS de `facturation_sirens_vus` s'applique (un compte
-- sans la page facturation reçoit une liste vide).
create or replace function public.facturation_sirens_hotel()
  returns text[]
  language sql
  stable
  security invoker
  set search_path to ''
as $$
  select coalesce(array_agg(v.siren order by v.siren), '{}'::text[])
    from (select siren
            from public.facturation_sirens_vus
           group by siren
          having count(distinct issuer_key) >= 3) v
$$;

revoke all on function public.facturation_sirens_hotel() from public, anon;
grant execute on function public.facturation_sirens_hotel() to authenticated, service_role;

-- ------------------------------------------------- suivi : renommer ---
-- Corps ACTUEL (catalogue local, 20261209120000) + emplacement et SIREN vus.
create or replace function private.facturation_issuer_rename(p_old_name text, p_new_name text, p_display text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if char_length(coalesce(p_new_name, '')) < 4 then
    raise exception 'Nom d''émetteur trop court (4 caractères au moins)' using errcode = '22023';
  end if;
  if p_old_name is not distinct from p_new_name then
    raise exception 'Deux émetteurs différents sont nécessaires' using errcode = '22023';
  end if;

  insert into public.facturation_issuers (name, display, count)
  select p_new_name, p_display, coalesce(count, 0)
  from public.facturation_issuers where name = p_old_name
  on conflict (name)
  do update set count   = facturation_issuers.count + excluded.count,
                display = excluded.display,
                updated_at = now();

  delete from public.facturation_issuers where name = p_old_name;

  if to_regclass('public.facturation_issuer_codes') is not null then
    insert into public.facturation_issuer_codes (issuer, code, count)
    select p_new_name, code, count
    from public.facturation_issuer_codes where issuer = p_old_name
    on conflict (issuer, code)
    do update set count = facturation_issuer_codes.count + excluded.count,
                  updated_at = now();
    delete from public.facturation_issuer_codes where issuer = p_old_name;
  end if;

  if to_regclass('public.facturation_issuer_denylist') is not null then
    insert into public.facturation_issuer_denylist (issuer, code)
    select p_new_name, code
    from public.facturation_issuer_denylist where issuer = p_old_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_issuer_denylist where issuer = p_old_name;
  end if;

  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select p_new_name, code, token, count
  from public.facturation_wordpool_emetteur where issuer = p_old_name
  on conflict (issuer, code, token)
  do update set count = facturation_wordpool_emetteur.count + excluded.count,
                updated_at = now();
  delete from public.facturation_wordpool_emetteur where issuer = p_old_name;

  insert into public.facturation_refus (issuer, code, count)
  select p_new_name, code, count
  from public.facturation_refus where issuer = p_old_name
  on conflict (issuer, code)
  do update set count = facturation_refus.count + excluded.count,
                updated_at = now();
  delete from public.facturation_refus where issuer = p_old_name;

  -- Emplacement du tampon : celui de la cible est gardé s'il existe.
  insert into public.facturation_tampon_emplacements (issuer_key, page, x, y, echelle, updated_at)
  select p_new_name, page, x, y, echelle, updated_at
  from public.facturation_tampon_emplacements where issuer_key = p_old_name
  on conflict (issuer_key) do nothing;
  delete from public.facturation_tampon_emplacements where issuer_key = p_old_name;

  insert into public.facturation_sirens_vus (siren, issuer_key)
  select siren, p_new_name
  from public.facturation_sirens_vus where issuer_key = p_old_name
  on conflict (siren, issuer_key) do nothing;
  delete from public.facturation_sirens_vus where issuer_key = p_old_name;

  update public.facturation_learned_docs set issuer = p_new_name
   where issuer = p_old_name;
end;
$function$;

-- --------------------------------------------------- suivi : fusionner ---
create or replace function private.facturation_issuer_merge(p_from_name text, p_to_name text, p_display text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if char_length(coalesce(p_to_name, '')) < 4 then
    raise exception 'Nom d''émetteur trop court (4 caractères au moins)' using errcode = '22023';
  end if;
  if p_from_name is not distinct from p_to_name then
    raise exception 'Deux émetteurs différents sont nécessaires' using errcode = '22023';
  end if;

  update public.facturation_issuers t
     set count   = t.count + coalesce(f.count, 0),
         display = coalesce(p_display, t.display),
         updated_at = now()
  from public.facturation_issuers f
  where t.name = p_to_name and f.name = p_from_name;

  delete from public.facturation_issuers where name = p_from_name;

  if to_regclass('public.facturation_issuer_codes') is not null then
    insert into public.facturation_issuer_codes (issuer, code, count)
    select p_to_name, code, count
    from public.facturation_issuer_codes where issuer = p_from_name
    on conflict (issuer, code)
    do update set count = facturation_issuer_codes.count + excluded.count,
                  updated_at = now();
    delete from public.facturation_issuer_codes where issuer = p_from_name;
  end if;

  if to_regclass('public.facturation_issuer_denylist') is not null then
    insert into public.facturation_issuer_denylist (issuer, code)
    select p_to_name, code
    from public.facturation_issuer_denylist where issuer = p_from_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_issuer_denylist where issuer = p_from_name;
  end if;

  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select p_to_name, code, token, count
  from public.facturation_wordpool_emetteur where issuer = p_from_name
  on conflict (issuer, code, token)
  do update set count = facturation_wordpool_emetteur.count + excluded.count,
                updated_at = now();
  delete from public.facturation_wordpool_emetteur where issuer = p_from_name;

  insert into public.facturation_refus (issuer, code, count)
  select p_to_name, code, count
  from public.facturation_refus where issuer = p_from_name
  on conflict (issuer, code)
  do update set count = facturation_refus.count + excluded.count,
                updated_at = now();
  delete from public.facturation_refus where issuer = p_from_name;

  -- Emplacement du tampon : celui de la cible est gardé s'il existe.
  insert into public.facturation_tampon_emplacements (issuer_key, page, x, y, echelle, updated_at)
  select p_to_name, page, x, y, echelle, updated_at
  from public.facturation_tampon_emplacements where issuer_key = p_from_name
  on conflict (issuer_key) do nothing;
  delete from public.facturation_tampon_emplacements where issuer_key = p_from_name;

  insert into public.facturation_sirens_vus (siren, issuer_key)
  select siren, p_to_name
  from public.facturation_sirens_vus where issuer_key = p_from_name
  on conflict (siren, issuer_key) do nothing;
  delete from public.facturation_sirens_vus where issuer_key = p_from_name;

  update public.facturation_learned_docs set issuer = p_to_name
   where issuer = p_from_name;
end;
$function$;

-- --------------------------------------------------- suivi : supprimer ---
create or replace function private.facturation_issuer_delete(p_name text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  delete from public.facturation_issuers where name = p_name;

  if to_regclass('public.facturation_issuer_codes') is not null then
    delete from public.facturation_issuer_codes where issuer = p_name;
  end if;

  if to_regclass('public.facturation_issuer_denylist') is not null then
    delete from public.facturation_issuer_denylist where issuer = p_name;
  end if;

  delete from public.facturation_wordpool_emetteur where issuer = p_name;
  delete from public.facturation_refus where issuer = p_name;
  delete from public.facturation_tampon_emplacements where issuer_key = p_name;
  delete from public.facturation_sirens_vus where issuer_key = p_name;

  update public.facturation_learned_docs set issuer = null where issuer = p_name;
end;
$function$;

-- -------------------------------------------------- suivi : regrouper ---
create or replace function private.facturation_emetteurs_regrouper(p_source text, p_cible text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  n_source integer;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if coalesce(p_source, '') = '' or coalesce(p_cible, '') = ''
     or p_source = p_cible then
    raise exception 'Deux émetteurs différents sont nécessaires'
      using errcode = '22023';
  end if;

  -- Verrou sur les deux fiches, dans un ordre fixe (pas d'interblocage).
  perform 1 from facturation_issuers
   where name in (p_source, p_cible)
   order by name
   for update;

  select count into n_source from facturation_issuers where name = p_source;
  if not found then
    raise exception 'Émetteur introuvable' using errcode = 'P0002';
  end if;
  if not exists (select 1 from facturation_issuers where name = p_cible) then
    raise exception 'Émetteur introuvable' using errcode = 'P0002';
  end if;

  update facturation_learned_docs set issuer = p_cible where issuer = p_source;

  insert into facturation_issuer_codes (issuer, code, count, updated_at)
  select p_cible, code, count, now()
    from facturation_issuer_codes
   where issuer = p_source
  on conflict (issuer, code) do update
    set count = facturation_issuer_codes.count + excluded.count,
        updated_at = now();
  delete from facturation_issuer_codes where issuer = p_source;

  insert into facturation_issuer_denylist (issuer, code)
  select p_cible, code from facturation_issuer_denylist where issuer = p_source
  on conflict (issuer, code) do nothing;
  delete from facturation_issuer_denylist where issuer = p_source;

  insert into facturation_wordpool_emetteur (issuer, code, token, count, updated_at)
  select p_cible, code, token, count, now()
    from facturation_wordpool_emetteur
   where issuer = p_source
  on conflict (issuer, code, token) do update
    set count = facturation_wordpool_emetteur.count + excluded.count,
        updated_at = now();
  delete from facturation_wordpool_emetteur where issuer = p_source;

  insert into facturation_refus (issuer, code, count, updated_at)
  select p_cible, code, count, now()
    from facturation_refus
   where issuer = p_source
  on conflict (issuer, code) do update
    set count = facturation_refus.count + excluded.count,
        updated_at = now();
  delete from facturation_refus where issuer = p_source;

  -- Emplacement du tampon : celui de la cible est gardé s'il existe.
  insert into facturation_tampon_emplacements (issuer_key, page, x, y, echelle, updated_at)
  select p_cible, page, x, y, echelle, updated_at
    from facturation_tampon_emplacements
   where issuer_key = p_source
  on conflict (issuer_key) do nothing;
  delete from facturation_tampon_emplacements where issuer_key = p_source;

  insert into facturation_sirens_vus (siren, issuer_key)
  select siren, p_cible from facturation_sirens_vus where issuer_key = p_source
  on conflict (siren, issuer_key) do nothing;
  delete from facturation_sirens_vus where issuer_key = p_source;

  update facturation_issuers
     set count = count + n_source, updated_at = now()
   where name = p_cible;
  delete from facturation_issuers where name = p_source;
end;
$function$;
