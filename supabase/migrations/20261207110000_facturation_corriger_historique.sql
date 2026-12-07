-- 2026-12-07 — Facturation : corriger une facture de l'historique (demande
-- utilisateur : « j'ai oublié de mettre un émetteur… tout est passé à défaut sur
-- OKKO ; je voudrais pouvoir changer les choses via un menu contextuel dans
-- l'historique »).
--
-- 1. `facturation_learned_docs.nom_fichier` : nom du PDF tamponné, pour
--    reconnaître une facture dans l'historique (le journal n'avait que l'émetteur,
--    les imputations et la date). Ajout seul, nullable : les factures déjà
--    apprises n'en ont pas.
--
-- 2. `private.facturation_learned_docs_corriger(hash, émetteur, nom affiché,
--    codes, comptes)` : en UNE transaction, rejoue en soustraction ce que la
--    facture avait appris (`facturation_learned_docs_forget`, inchangée), puis la
--    réapprend avec le nouvel émetteur et les nouvelles imputations à partir des
--    MÊMES mots figés au tampon (`facturation_learn_document`, inchangée). Date
--    d'apprentissage et nom de fichier conservés. Pas besoin du PDF.
--
-- 3. `private.facturation_learned_docs_nommer(hash, nom)` : pose le nom du
--    fichier après l'apprentissage, une seule fois (jamais réécrit).
--
-- Gardes : gestion de la page facturation (comme toutes les écritures du
-- journal). Relais `security invoker` dans public (convention du schéma private).

alter table public.facturation_learned_docs
  add column if not exists nom_fichier text
  constraint facturation_learned_docs_nom_fichier_len
    check (nom_fichier is null or char_length(nom_fichier) between 1 and 255);

create or replace function private.facturation_learned_docs_corriger(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_comptes jsonb
) returns void
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
declare
  d record;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if p_codes is null or cardinality(p_codes) = 0 then
    raise exception 'Choisissez au moins une imputation' using errcode = '22023';
  end if;

  select hash, deltas, method, created_at, nom_fichier into d
    from public.facturation_learned_docs
   where hash = p_hash
   for update;
  if not found then
    raise exception 'Facture introuvable dans l''historique' using errcode = 'P0002';
  end if;

  -- Ce que la facture avait appris, retiré exactement (nuages, émetteur→codes,
  -- dictionnaire des émetteurs), puis l'entrée elle-même.
  perform private.facturation_learned_docs_forget(p_hash);

  -- Réapprise avec les mêmes mots, le nouvel émetteur et les nouvelles imputations.
  perform private.facturation_learn_document(
    p_hash, coalesce(p_issuer, ''), coalesce(p_display, ''), p_codes,
    d.deltas, coalesce(p_comptes, '{}'::jsonb), d.method
  );

  -- Elle garde sa date et son nom de fichier.
  update public.facturation_learned_docs
     set created_at = d.created_at,
         nom_fichier = d.nom_fichier
   where hash = p_hash;
end;
$function$;

create or replace function private.facturation_learned_docs_nommer(
  p_hash text,
  p_nom text
) returns void
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  update public.facturation_learned_docs
     set nom_fichier = left(btrim(p_nom), 255)
   where hash = p_hash
     and nom_fichier is null
     and nullif(btrim(coalesce(p_nom, '')), '') is not null;
end;
$function$;

create or replace function public.facturation_learned_docs_corriger(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_comptes jsonb
) returns void
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_learned_docs_corriger(p_hash, p_issuer, p_display, p_codes, p_comptes) $$;

create or replace function public.facturation_learned_docs_nommer(
  p_hash text,
  p_nom text
) returns void
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_learned_docs_nommer(p_hash, p_nom) $$;

revoke all on function private.facturation_learned_docs_corriger(text, text, text, text[], jsonb) from public, anon;
revoke all on function private.facturation_learned_docs_nommer(text, text) from public, anon;
revoke all on function public.facturation_learned_docs_corriger(text, text, text, text[], jsonb) from public, anon;
revoke all on function public.facturation_learned_docs_nommer(text, text) from public, anon;
grant execute on function private.facturation_learned_docs_corriger(text, text, text, text[], jsonb) to authenticated, service_role;
grant execute on function private.facturation_learned_docs_nommer(text, text) to authenticated, service_role;
grant execute on function public.facturation_learned_docs_corriger(text, text, text, text[], jsonb) to authenticated, service_role;
grant execute on function public.facturation_learned_docs_nommer(text, text) to authenticated, service_role;
