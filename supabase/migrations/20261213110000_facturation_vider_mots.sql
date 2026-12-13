-- 2026-12-13 — Facturation : vider les MOTS de factures déjà apprises (plan
-- `plan/facturation-mots-pertinents-2026-12-13/`, étape 5). Migration d'AJOUT :
-- une colonne et une fonction de GESTE, rien n'est effacé par la migration.
--
-- Les factures d'un fournisseur de la liste livrée (Expedia, Booking…) portent des
-- noms de clients. L'app n'en apprend plus les mots ; cette fonction vide ceux déjà
-- retenus. DÉFINITIF : les mots quittent le journal (`deltas`, `lignes[].mots`) et
-- les deux nuages, par la même définition des apports que l'oubli (retrait EXACT).
-- Gardés : émetteur, imputations, comptes, montants (donc les dépenses), refus,
-- date, nom du fichier, et chaque ligne (code, montant, `claire`, provenance).
-- `deltas` est vidé AVEC les lignes : sinon, sans ligne claire, la règle des
-- apports réapprendrait la facture entière.
-- Factures visées : celles de `p_hashes`, et toutes celles des émetteurs
-- `p_issuers`. Rend le nombre de factures qui avaient encore des mots.
-- Les émetteurs `p_issuers` sont MARQUÉS (`facturation_issuers.sans_mots`) : le nom
-- affiché est réécrit à chaque tampon (« Expedia » puis « Travelscape », même SIREN),
-- il ne peut pas être le seul repère. L'apprentissage lit la marque lui-même.
alter table public.facturation_issuers
  add column if not exists sans_mots boolean not null default false;
comment on column public.facturation_issuers.sans_mots is
  'Aucun mot de ses factures n''est retenu (noms de clients). Posé par facturation_vider_mots.';

create or replace function private.facturation_vider_mots(p_hashes text[], p_issuers text[])
  returns integer
  language plpgsql
  security definer
  set search_path to 'public'
as $$
declare
  d record;
  v_n integer := 0;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- Même verrou que la reconstruction : aucun tampon ni correction en même temps.
  lock table public.facturation_learned_docs,
             public.facturation_wordpool,
             public.facturation_wordpool_emetteur
    in share row exclusive mode;

  update public.facturation_issuers set sans_mots = true
   where name = any (coalesce(p_issuers, '{}')) and not sans_mots;

  for d in
    select hash, issuer, codes, deltas, lignes
      from public.facturation_learned_docs
     where (hash = any (coalesce(p_hashes, '{}')) or issuer = any (coalesce(p_issuers, '{}')))
       and (coalesce(deltas, '{}'::jsonb) <> '{}'::jsonb
            or exists (select 1 from jsonb_array_elements(coalesce(lignes, '[]'::jsonb)) l(v)
                        where coalesce(l.v -> 'mots', '{}'::jsonb) <> '{}'::jsonb))
     order by hash
       for update
  loop
    update public.facturation_wordpool w
       set count = greatest(0, w.count - a.n), updated_at = now()
      from private.facturation_apports_global(d.codes, d.deltas, d.lignes) a
     where w.code = a.code and w.token = a.token;

    if d.lignes is not null and char_length(coalesce(d.issuer, '')) >= 4 then
      update public.facturation_wordpool_emetteur w
         set count = greatest(0, w.count - a.n), updated_at = now()
        from private.facturation_apports_emetteur(d.codes, d.deltas, d.lignes) a
       where w.issuer = d.issuer and w.code = a.code and w.token = a.token;
    end if;

    update public.facturation_learned_docs j
       set deltas = '{}'::jsonb,
           lignes = case when d.lignes is null then null else
             (select coalesce(jsonb_agg(l.v || '{"mots": {}}'::jsonb order by l.i), '[]'::jsonb)
                from jsonb_array_elements(d.lignes) with ordinality l(v, i)) end
     where j.hash = d.hash;
    v_n := v_n + 1;
  end loop;

  delete from public.facturation_wordpool where count <= 0;
  delete from public.facturation_wordpool_emetteur where count <= 0;
  return v_n;
end;
$$;

create or replace function public.facturation_vider_mots(p_hashes text[], p_issuers text[])
  returns integer
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_vider_mots(p_hashes, p_issuers) $$;

revoke all on function private.facturation_vider_mots(text[], text[]) from public, anon;
revoke all on function public.facturation_vider_mots(text[], text[]) from public, anon;
grant execute on function private.facturation_vider_mots(text[], text[]) to authenticated, service_role;
grant execute on function public.facturation_vider_mots(text[], text[]) to authenticated, service_role;

-- Marquer un fournisseur SANS rien effacer (au tampon, au regroupement) : les mots
-- déjà retenus ne partent que par le geste explicite ci-dessus.
create or replace function private.facturation_marquer_sans_mots(p_issuer text)
  returns void
  language plpgsql
  security definer
  set search_path to 'public'
as $$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  update public.facturation_issuers set sans_mots = true
   where name = p_issuer and not sans_mots;
end;
$$;

create or replace function public.facturation_marquer_sans_mots(p_issuer text)
  returns void
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_marquer_sans_mots(p_issuer) $$;

revoke all on function private.facturation_marquer_sans_mots(text) from public, anon;
revoke all on function public.facturation_marquer_sans_mots(text) from public, anon;
grant execute on function private.facturation_marquer_sans_mots(text) to authenticated, service_role;
grant execute on function public.facturation_marquer_sans_mots(text) to authenticated, service_role;

-- Corps repris du catalogue ; seul ajout : la marque « sans mots ».
CREATE OR REPLACE FUNCTION private.facturation_learn_document_v2(p_hash text, p_issuer text, p_display text, p_codes text[], p_deltas jsonb, p_comptes jsonb, p_method text, p_lignes jsonb, p_refus jsonb, p_montants jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_issuer text := nullif(p_issuer, '');
  v_codes text[] := coalesce(p_codes, '{}');
  v_lignes jsonb := coalesce(p_lignes, '[]'::jsonb);
  v_refus jsonb := coalesce(p_refus, '[]'::jsonb);
  v_montants jsonb := nullif(p_montants, '{}'::jsonb);
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- Validation AVANT toute écriture (le journal n'est pas encore touché).
  if jsonb_typeof(v_lignes) is distinct from 'array'
     or exists (
       select 1 from jsonb_array_elements(v_lignes) l(v)
        where jsonb_typeof(l.v) is distinct from 'object'
           or jsonb_typeof(l.v -> 'code') is distinct from 'string'
           or coalesce(jsonb_typeof(l.v -> 'montant'), 'null') not in ('number', 'null')
           or coalesce(jsonb_typeof(l.v -> 'mots'), 'object') <> 'object'
           or coalesce(jsonb_typeof(l.v -> 'claire'), 'boolean') <> 'boolean'
           or coalesce(l.v ->> 'provenance', 'clique') not in ('clique', 'tape', 'facture')
           or exists (
             select 1 from jsonb_each(coalesce(l.v -> 'mots', '{}'::jsonb)) m
              where jsonb_typeof(m.value) <> 'number'
                 or (m.value)::numeric <> trunc((m.value)::numeric)
                 or (m.value)::numeric < 0
                 or (m.value)::numeric > 1000000)
     ) then
    raise exception 'Lignes invalides' using errcode = '22023';
  end if;
  if jsonb_array_length(v_lignes) > 500 then
    raise exception 'Trop de lignes (500 au plus)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lignes) l(v)
              where (select count(*) from jsonb_object_keys(coalesce(l.v -> 'mots', '{}'::jsonb))) > 2000)
     or (select count(*) from jsonb_array_elements(v_lignes) l(v),
                jsonb_object_keys(coalesce(l.v -> 'mots', '{}'::jsonb)) k) > 10000 then
    raise exception 'Trop de mots (2000 au plus par ligne et par facture)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lignes) l(v),
                    jsonb_object_keys(coalesce(l.v -> 'mots', '{}'::jsonb)) k
              where char_length(k) > 64) then
    raise exception 'Mot trop long (64 caractères au plus)' using errcode = '22023';
  end if;

  if jsonb_typeof(v_refus) is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(v_refus) r(v)
                 where jsonb_typeof(r.v) <> 'string') then
    raise exception 'Refus invalides' using errcode = '22023';
  end if;
  -- Dédoublonnés (ordre de première apparition), puis bornés et vérifiés.
  select coalesce(jsonb_agg(to_jsonb(x.code) order by x.i), '[]'::jsonb)
    into v_refus
    from (select r.code, min(r.i) as i
            from jsonb_array_elements_text(v_refus) with ordinality r(code, i)
           group by r.code) x;
  if jsonb_array_length(v_refus) > 50 then
    raise exception 'Trop de refus (50 au plus)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements_text(v_refus) r(code)
              where not exists (select 1 from public.facturation_ref_imputations ri
                                 where ri.code_analytique = r.code)) then
    raise exception 'Refus invalides' using errcode = '22023';
  end if;

  if v_montants is not null and (
       jsonb_typeof(v_montants) <> 'object'
       or exists (select 1 from jsonb_each(v_montants) e
                   where jsonb_typeof(e.value) <> 'number')) then
    raise exception 'Montants invalides' using errcode = '22023';
  end if;

  -- Fournisseur marqué « sans mots » : rien de retenu, quoi que l'app envoie
  -- (nom changé depuis, onglet resté sur une ancienne version).
  if exists (select 1 from public.facturation_issuers i
              where i.name = v_issuer and i.sans_mots) then
    p_deltas := '{}'::jsonb;
    select coalesce(jsonb_agg(l.v || '{"mots": {}}'::jsonb order by l.i), '[]'::jsonb)
      into v_lignes
      from jsonb_array_elements(v_lignes) with ordinality l(v, i);
  end if;

  -- Journal (bornes des deltas comprises), émetteur → codes, dictionnaire :
  -- le journal décide toujours de l'idempotence. PAS de produit cartésien.
  if not private.facturation_learn_journal(
       p_hash, p_issuer, p_display, p_codes, p_deltas, p_comptes, p_method) then
    return false;                       -- déjà appris (ou hash invalide) : rien de plus
  end if;

  update public.facturation_learned_docs
     set lignes = v_lignes,
         refus = v_refus,
         montants = v_montants
   where hash = p_hash;

  -- Nuage global : mêmes apports que par émetteur, émetteur connu ou non.
  insert into public.facturation_wordpool (code, token, count)
  select a.code, a.token, a.n
    from private.facturation_apports_global(v_codes, p_deltas, v_lignes) a
  on conflict (code, token)
  do update set count = facturation_wordpool.count + excluded.count,
                updated_at = now();

  if char_length(coalesce(v_issuer, '')) < 4 then
    return true;                        -- émetteur trop court : rien par émetteur
  end if;

  -- Apports (une seule définition : private.facturation_apports_emetteur).
  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select v_issuer, a.code, a.token, a.n
    from private.facturation_apports_emetteur(v_codes, p_deltas, v_lignes) a
  on conflict (issuer, code, token)
  do update set count = facturation_wordpool_emetteur.count + excluded.count,
                updated_at = now();

  insert into public.facturation_refus (issuer, code, count)
  select v_issuer, r.code, 1
    from private.facturation_refus_apports(v_codes, v_refus) r(code)
  on conflict (issuer, code)
  do update set count = facturation_refus.count + 1,
                updated_at = now();

  return true;
end;
$function$;
