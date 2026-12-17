-- Fournisseur reconnu à son EMPREINTE (2026-12-17, demande utilisateur : une
-- facture Fruidis n'était pas reconnue, donc traitée en inconnue : une seule
-- imputation, aucune ligne rangée). Son nom, son adresse et son SIREN sont dans
-- le logo, une image : le texte du PDF n'a que le bloc client et les produits.
--
-- `public.facturation_empreinte_emetteur(p_mots)` rend les deux fournisseurs dont
-- l'EMPREINTE couvre le plus de mots de la facture. L'empreinte d'un fournisseur :
-- les mots présents sur TOUTES ses dix dernières factures (texte entier, `deltas`)
-- et chez AUCUN autre fournisseur. Comptée sur les 1 000 factures les plus
-- récentes (coût borné, comme `facturation_savoir_global`). L'app décide
-- (`empreinte.ts`) : 8 mots au moins et 3 fois plus que le suivant, et seulement
-- quand aucun SIREN n'est lu sur la facture.
--
-- Mesuré sur les 59 factures de la prod, chacune contre les seules factures
-- tamponnées avant elle : 29 factures de fournisseurs déjà vus, 29 reconnues, 0
-- fausse ; Fruidis : 22 à 28 mots d'empreinte, 1 au plus chez un autre.
--
-- Lecture seule, `security invoker` : la RLS du journal s'applique.
create or replace function public.facturation_empreinte_emetteur(p_mots text[])
  returns table (issuer text, mots integer)
  language sql
  stable
  security invoker
  set search_path to ''
as $$
  with recents as materialized (
    select d.hash, d.issuer, d.deltas,
           row_number() over (partition by d.issuer order by d.created_at desc, d.hash) as rang
      from (select * from public.facturation_learned_docs
             where char_length(coalesce(issuer, '')) >= 4
             order by created_at desc, hash
             limit 1000) d
  ), docs as (
    select hash, issuer, deltas from recents where rang <= 10
  ), nb as (
    select issuer, count(*) as n from docs group by issuer
  ), mots as materialized (
    select distinct d.hash, d.issuer, m.key as token
      from docs d,
           jsonb_each(case when jsonb_typeof(d.deltas) = 'object' then d.deltas else '{}'::jsonb end) m
     where case when jsonb_typeof(m.value) = 'number' then (m.value)::numeric > 0 else false end
  ), seuls as (
    -- Mots d'un seul fournisseur.
    select token from mots group by token having count(distinct issuer) = 1
  ), empreinte as (
    select m.issuer, m.token
      from mots m join seuls s using (token) join nb using (issuer)
     group by m.issuer, m.token, nb.n
    having count(*) = nb.n
  )
  select e.issuer, count(*)::integer as mots
    from empreinte e
   where e.token = any (coalesce(p_mots, '{}'::text[]))
   group by e.issuer
   order by count(*) desc, e.issuer
   limit 2
$$;

revoke all on function public.facturation_empreinte_emetteur(text[]) from public, anon;
grant execute on function public.facturation_empreinte_emetteur(text[]) to authenticated, service_role;
