-- Facturation : règles écrites par la personne (2026-12-14, sans IA).
--
-- 1. RÈGLE PAR FOURNISSEUR : « toujours cette imputation pour ce fournisseur ».
--    Table facturation_regles_emetteur (issuer, code), miroir des interdictions
--    (facturation_issuer_denylist). Elle passe avant tout ce qui est appris.
--    Fixer une imputation lève son interdiction ; l'interdire retire la règle.
--    La règle suit le fournisseur quand il est renommé, fusionné ou regroupé, et
--    part avec lui quand il est supprimé.
-- 2. MOTS-CLÉS PAR IMPUTATION : table facturation_mots_cles (code, mot). Lus par
--    l'écran pour montrer une piste quand rien n'est proposé ; jamais par
--    l'apprentissage.
--
-- Lecture : la page facturation. Écriture : la gestion, par fonction seulement.

-- 1. Tables.

create table public.facturation_regles_emetteur (
  issuer text not null,
  code text not null,
  created_at timestamptz not null default now(),
  primary key (issuer, code)
);

create table public.facturation_mots_cles (
  code text not null,
  mot text not null,
  created_at timestamptz not null default now(),
  primary key (code, mot),
  constraint facturation_mots_cles_mot_check
    check (char_length(mot) between 2 and 40 and mot = lower(btrim(mot)))
);

alter table public.facturation_regles_emetteur enable row level security;
alter table public.facturation_mots_cles enable row level security;

revoke all on table public.facturation_regles_emetteur from anon, authenticated;
revoke all on table public.facturation_mots_cles from anon, authenticated;
grant select on table public.facturation_regles_emetteur to authenticated;
grant select on table public.facturation_mots_cles to authenticated;
grant all on table public.facturation_regles_emetteur to service_role;
grant all on table public.facturation_mots_cles to service_role;

create policy "regles_emetteur read (page:facturation)"
  on public.facturation_regles_emetteur for select to authenticated
  using ((select private.page_level_rank(private.get_page_level('facturation'))) >= 1);

create policy "mots_cles read (page:facturation)"
  on public.facturation_mots_cles for select to authenticated
  using ((select private.page_level_rank(private.get_page_level('facturation'))) >= 1);

-- 2. Fonctions privilégiées (schéma private).

create function private.facturation_regle_emetteur_add(p_issuer text, p_code text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if char_length(coalesce(p_issuer, '')) < 4 then
    return; -- même garde que les interdictions
  end if;
  if not exists (select 1 from public.facturation_ref_imputations
                  where code_analytique = p_code) then
    raise exception 'imputation % inconnue', p_code using errcode = 'PL400';
  end if;

  insert into public.facturation_regles_emetteur (issuer, code)
  values (p_issuer, p_code)
  on conflict (issuer, code) do nothing;

  delete from public.facturation_issuer_denylist
   where issuer = p_issuer and code = p_code;
end;
$$;

create function private.facturation_regle_emetteur_remove(p_issuer text, p_code text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  delete from public.facturation_regles_emetteur
   where issuer = p_issuer and code = p_code;
end;
$$;

-- Remplace la liste des mots-clés d'une imputation (liste vide : plus aucun).
create function private.facturation_mots_cles_set(p_code text, p_mots text[])
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if not exists (select 1 from public.facturation_ref_imputations
                  where code_analytique = p_code) then
    raise exception 'imputation % inconnue', p_code using errcode = 'PL400';
  end if;

  delete from public.facturation_mots_cles where code = p_code;

  insert into public.facturation_mots_cles (code, mot)
  select p_code, m
    from (select distinct lower(btrim(x)) as m
            from unnest(coalesce(p_mots, '{}'::text[])) as x) t
   where char_length(m) between 2 and 40
   order by m
   limit 40;
end;
$$;

revoke all on function private.facturation_regle_emetteur_add(text, text) from public, anon;
revoke all on function private.facturation_regle_emetteur_remove(text, text) from public, anon;
revoke all on function private.facturation_mots_cles_set(text, text[]) from public, anon;
grant execute on function private.facturation_regle_emetteur_add(text, text) to authenticated, service_role;
grant execute on function private.facturation_regle_emetteur_remove(text, text) to authenticated, service_role;
grant execute on function private.facturation_mots_cles_set(text, text[]) to authenticated, service_role;

-- 3. Relais appelés par l'app (schéma public, droits de l'appelant).

create function public.facturation_regle_emetteur_add(p_issuer text, p_code text)
returns void language sql set search_path to 'public'
as $$ select private.facturation_regle_emetteur_add(p_issuer, p_code) $$;

create function public.facturation_regle_emetteur_remove(p_issuer text, p_code text)
returns void language sql set search_path to 'public'
as $$ select private.facturation_regle_emetteur_remove(p_issuer, p_code) $$;

create function public.facturation_mots_cles_set(p_code text, p_mots text[])
returns void language sql set search_path to 'public'
as $$ select private.facturation_mots_cles_set(p_code, p_mots) $$;

revoke all on function public.facturation_regle_emetteur_add(text, text) from public, anon;
revoke all on function public.facturation_regle_emetteur_remove(text, text) from public, anon;
revoke all on function public.facturation_mots_cles_set(text, text[]) from public, anon;
grant execute on function public.facturation_regle_emetteur_add(text, text) to authenticated, service_role;
grant execute on function public.facturation_regle_emetteur_remove(text, text) to authenticated, service_role;
grant execute on function public.facturation_mots_cles_set(text, text[]) to authenticated, service_role;

-- 4. Fonctions existantes complétées (corps repris du catalogue, un bloc ajouté).

CREATE OR REPLACE FUNCTION private.facturation_issuer_rename(p_old_name text, p_new_name text, p_display text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if to_regclass('public.facturation_regles_emetteur') is not null then
    insert into public.facturation_regles_emetteur (issuer, code)
    select p_new_name, code
    from public.facturation_regles_emetteur where issuer = p_old_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_regles_emetteur where issuer = p_old_name;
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

CREATE OR REPLACE FUNCTION private.facturation_issuer_merge(p_from_name text, p_to_name text, p_display text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if to_regclass('public.facturation_regles_emetteur') is not null then
    insert into public.facturation_regles_emetteur (issuer, code)
    select p_to_name, code
    from public.facturation_regles_emetteur where issuer = p_from_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_regles_emetteur where issuer = p_from_name;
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

CREATE OR REPLACE FUNCTION private.facturation_issuer_delete(p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if to_regclass('public.facturation_regles_emetteur') is not null then
    delete from public.facturation_regles_emetteur where issuer = p_name;
  end if;

  delete from public.facturation_wordpool_emetteur where issuer = p_name;
  delete from public.facturation_refus where issuer = p_name;
  delete from public.facturation_tampon_emplacements where issuer_key = p_name;
  delete from public.facturation_sirens_vus where issuer_key = p_name;

  update public.facturation_learned_docs set issuer = null where issuer = p_name;
end;
$function$;

CREATE OR REPLACE FUNCTION private.facturation_emetteurs_regrouper(p_source text, p_cible text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  insert into facturation_regles_emetteur (issuer, code)
  select p_cible, code from facturation_regles_emetteur where issuer = p_source
  on conflict (issuer, code) do nothing;
  delete from facturation_regles_emetteur where issuer = p_source;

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

CREATE OR REPLACE FUNCTION private.facturation_ref_delete(p_code text, p_compte text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  remaining int;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- Combien d'AUTRES comptes ce code garderait-il après suppression de ce couple ?
  select count(*) into remaining
  from public.facturation_ref_imputations
  where code_analytique = p_code and compte <> p_compte;

  -- Dernier couple du code + code encore utilisé → refus (perte d'un libellé actif).
  if remaining = 0 and (
       (to_regclass('public.facturation_wordpool') is not null
          and exists (select 1 from public.facturation_wordpool where code = p_code))
    or (to_regclass('public.facturation_issuer_codes') is not null
          and exists (select 1 from public.facturation_issuer_codes where code = p_code))
    or (to_regclass('public.facturation_issuer_denylist') is not null
          and exists (select 1 from public.facturation_issuer_denylist where code = p_code))
    or exists (select 1 from public.facturation_regles_emetteur where code = p_code)
    or exists (select 1 from public.facturation_mots_cles where code = p_code)
    or (to_regclass('public.facturation_learned_docs') is not null
          and exists (select 1 from public.facturation_learned_docs where p_code = any(codes)))
  ) then
    raise exception 'imputation % deja utilisee', p_code
      using errcode = 'foreign_key_violation';
  end if;

  delete from public.facturation_ref_imputations
  where code_analytique = p_code and compte = p_compte;
end;
$function$;

CREATE OR REPLACE FUNCTION private.facturation_issuer_denylist_add(p_issuer text, p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if char_length(coalesce(p_issuer, '')) < 4 then
    return; -- garde homogène anti faux-positifs
  end if;

  insert into public.facturation_issuer_denylist (issuer, code)
  values (p_issuer, p_code)
  on conflict (issuer, code) do nothing;

  delete from public.facturation_regles_emetteur
   where issuer = p_issuer and code = p_code;
end;
$function$;
