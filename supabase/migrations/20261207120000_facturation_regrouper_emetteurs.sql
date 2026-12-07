-- Regrouper deux émetteurs qui sont le même fournisseur (demande utilisateur du
-- 2026-12-07 : « plusieurs émetteurs avec le même nom, mais pas considérés comme
-- identiques »).
--
-- Cause : la clé d'un émetteur est `siren:<n>` quand le SIREN est lu sur la
-- facture, sinon son nom normalisé. Une facture du même fournisseur sans SIREN lu
-- créait donc un second émetteur (« eurofins » à côté de « siren:880108501 »),
-- avec ses propres imputations apprises.
--
-- facturation_emetteurs_regrouper(source, cible) range tout ce qui est appris
-- sous `source` sous `cible`, puis retire `source` :
--   - facturation_learned_docs.issuer (la vue facturation_issuer_memory suit) ;
--   - facturation_issuer_codes : compteurs additionnés ;
--   - facturation_issuer_denylist : refus repris (sans doublon) ;
--   - facturation_issuers : compteur additionné, ligne source retirée.
-- Les nuages de mots (facturation_wordpool) ne dépendent pas de l'émetteur.
-- Tout dans la transaction de l'appel : un échec ne laisse rien à moitié.
--
-- Garde : gestion de la page facturation. Relais `security invoker` dans public.

create or replace function private.facturation_emetteurs_regrouper(
  p_source text,
  p_cible text
) returns void
  language plpgsql
  security definer
  set search_path to 'public'
as $$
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

  update facturation_issuers
     set count = count + n_source, updated_at = now()
   where name = p_cible;
  delete from facturation_issuers where name = p_source;
end;
$$;

create or replace function public.facturation_emetteurs_regrouper(
  p_source text,
  p_cible text
) returns void
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_emetteurs_regrouper(p_source, p_cible) $$;

revoke all on function private.facturation_emetteurs_regrouper(text, text) from public, anon;
revoke all on function public.facturation_emetteurs_regrouper(text, text) from public, anon;
grant execute on function private.facturation_emetteurs_regrouper(text, text) to authenticated, service_role;
grant execute on function public.facturation_emetteurs_regrouper(text, text) to authenticated, service_role;
