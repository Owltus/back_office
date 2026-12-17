-- CORRIGER UNE FACTURE DÉJÀ APPRISE (2026-12-17, demande utilisateur : une
-- facture mal imputée, redéposée — PDF d'origine ou PDF tamponné, dont l'app
-- retire le tampon — se refait comme une nouvelle, et le nouveau tampon
-- REMPLACE l'ancien apprentissage).
--
-- `public.facturation_reapprendre_document` = ce qu'apprend le tampon
-- (`facturation_learn_document_v2`, mêmes paramètres, mêmes contrôles), précédé
-- de l'oubli EXACT de l'ancienne entrée du même document
-- (`facturation_learned_docs_forget`), le tout dans UNE transaction : une
-- erreur pendant l'apprentissage annule aussi l'oubli, la facture n'est jamais
-- laissée désapprise. Sans ancienne entrée, c'est un apprentissage simple.
-- Gestion de la page seule (comme les deux fonctions qu'elle enchaîne).
create or replace function private.facturation_reapprendre_document(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_deltas jsonb,
  p_comptes jsonb,
  p_method text,
  p_lignes jsonb,
  p_refus jsonb,
  p_montants jsonb
) returns boolean
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  -- Une correction à la fois sur ce document (deux onglets).
  perform 1 from public.facturation_learned_docs where hash = p_hash for update;
  if found then
    perform private.facturation_learned_docs_forget(p_hash);
  end if;
  return private.facturation_learn_document_v2(
    p_hash, p_issuer, p_display, p_codes, p_deltas, p_comptes, p_method,
    p_lignes, p_refus, p_montants);
end;
$function$;

create or replace function public.facturation_reapprendre_document(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_deltas jsonb,
  p_comptes jsonb,
  p_method text,
  p_lignes jsonb,
  p_refus jsonb,
  p_montants jsonb
) returns boolean
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_reapprendre_document(p_hash, p_issuer, p_display, p_codes, p_deltas, p_comptes, p_method, p_lignes, p_refus, p_montants) $$;

revoke all on function private.facturation_reapprendre_document(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.facturation_reapprendre_document(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function private.facturation_reapprendre_document(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.facturation_reapprendre_document(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) to authenticated, service_role;
