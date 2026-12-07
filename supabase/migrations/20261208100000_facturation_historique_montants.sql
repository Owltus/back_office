-- Montant HT de chaque imputation d'une facture, gardé dans l'historique
-- (demande utilisateur du 2026-12-08 : afficher la somme de chaque imputation et
-- le total d'une facture dans « Historique des factures »).
--
-- 1. `facturation_learned_docs.montants` : objet code -> montant HT (euros),
--    nullable. Les factures apprises avant ce jour n'en ont pas : l'historique
--    n'affiche alors rien.
-- 2. `private.facturation_learned_docs_chiffrer(hash, montants)` : pose les
--    montants après l'apprentissage, une seule fois (jamais réécrit), comme le
--    nom du fichier (`facturation_learned_docs_nommer`).
--
-- Gardes : gestion de la page facturation (comme toutes les écritures du
-- journal). Relais `security invoker` dans public (convention du schéma private).
-- Migration d'AJOUT seulement.

alter table public.facturation_learned_docs
  add column if not exists montants jsonb
  constraint facturation_learned_docs_montants_objet
    check (montants is null or jsonb_typeof(montants) = 'object');

create or replace function private.facturation_learned_docs_chiffrer(
  p_hash text,
  p_montants jsonb
) returns void
  language plpgsql
  security definer
  set search_path to ''
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if p_montants is null
     or jsonb_typeof(p_montants) <> 'object'
     or p_montants = '{}'::jsonb then
    return;
  end if;
  -- Seulement des nombres (code -> euros).
  if exists (
    select 1 from jsonb_each(p_montants) e where jsonb_typeof(e.value) <> 'number'
  ) then
    raise exception 'Montants invalides' using errcode = '22023';
  end if;
  update public.facturation_learned_docs
     set montants = p_montants
   where hash = p_hash
     and montants is null;
end;
$function$;

create or replace function public.facturation_learned_docs_chiffrer(
  p_hash text,
  p_montants jsonb
) returns void
  language sql
  security invoker
  set search_path to ''
as $$ select private.facturation_learned_docs_chiffrer(p_hash, p_montants) $$;

revoke all on function private.facturation_learned_docs_chiffrer(text, jsonb) from public, anon;
revoke all on function public.facturation_learned_docs_chiffrer(text, jsonb) from public, anon;
grant execute on function private.facturation_learned_docs_chiffrer(text, jsonb) to authenticated, service_role;
grant execute on function public.facturation_learned_docs_chiffrer(text, jsonb) to authenticated, service_role;
