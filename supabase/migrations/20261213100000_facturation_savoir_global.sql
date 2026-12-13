-- 2026-12-13 — Facturation : ce que tous les fournisseurs disent ensemble (plan
-- `plan/facturation-mots-pertinents-2026-12-13/`, étape 3). Migration d'AJOUT :
-- une LECTURE, aucune écriture, rien de stocké. Miroir pur côté app :
-- `src/lib/facturation/motsPertinents.ts`.
--
-- Avant : une seule facture de maintenance apprise en entier faisait proposer la
-- maintenance à presque tout nouveau fournisseur, par ses mentions légales.
--
-- `public.facturation_savoir_global()` rend un seul jsonb :
--  - `courants` : mots vus dans le TEXTE ENTIER (`deltas`) des factures d'au moins
--    3 fournisseurs (et 15 % d'entre eux) ET sous au moins 2 imputations (« siret »,
--    « banque ») ; un mot d'une ligne claire ne compte que sous SON imputation. Le
--    moteur les ignore. Compté sur les 1 000 factures les plus récentes : le coût
--    reste borné, et un mot courant l'est sur n'importe quelle tranche ;
--  - `voix` : imputation → mot → nombre de FOURNISSEURS chez qui il y a été appris
--    (dix factures d'un même fournisseur = une voix) ;
--  - `total` : mot → nombre de fournisseurs, toutes imputations.
-- Une voix exige que le mot soit encore au nuage global : « Réinitialiser » une
-- imputation et l'élagage n'agissent que sur lui, et gardent ainsi leur effet.
-- Une facture sans émetteur valide (4 caractères) ne compte pas.
create or replace function public.facturation_savoir_global()
  returns jsonb
  language sql
  stable
  security invoker
  set search_path to ''
as $$
  with docs as materialized (
    select d.hash, d.issuer, d.codes, d.deltas, d.lignes
      from public.facturation_learned_docs d
     where char_length(coalesce(d.issuer, '')) >= 4
     order by d.created_at desc, d.hash
     limit 1000
  ), mots as materialized (
    select d.hash, d.issuer, d.codes, m.key as token
      from docs d,
           jsonb_each(case when jsonb_typeof(d.deltas) = 'object' then d.deltas else '{}'::jsonb end) m
     -- `case` : une entrée mal formée est ignorée, jamais une erreur pour tous.
     where case when jsonb_typeof(m.value) = 'number' then (m.value)::numeric > 0 else false end
  ), lignes_claires as (
    select distinct d.hash, l.v ->> 'code' as code, m.key as token
      from docs d,
           jsonb_array_elements(case when jsonb_typeof(d.lignes) = 'array' then d.lignes else '[]'::jsonb end) l(v),
           jsonb_each(case when jsonb_typeof(l.v -> 'mots') = 'object' then l.v -> 'mots' else '{}'::jsonb end) m
     where l.v -> 'claire' = 'true'::jsonb
       and (l.v ->> 'code') = any (d.codes)
       and case when jsonb_typeof(m.value) = 'number' then (m.value)::numeric > 0 else false end
  ), sous as (
    select m.token, c.code
      from mots m join lignes_claires c on c.hash = m.hash and c.token = m.token
    union
    select m.token, c.code
      from mots m
           left join lignes_claires l on l.hash = m.hash and l.token = m.token
           cross join lateral unnest(m.codes) c(code)
     where l.hash is null
  ), courants as (
    select f.token
      from (select token from (select distinct issuer, token from mots) x
             group by token
            having count(*) >= 3
               and count(*) * 100 >= 15 * (select count(distinct issuer) from docs)) f
      join (select token from sous group by token having count(*) >= 2) i using (token)
  ), appris as materialized (
    select e.issuer, e.code, e.token
      from public.facturation_wordpool_emetteur e
      join public.facturation_wordpool w on w.code = e.code and w.token = e.token
     where e.count > 0
  )
  select jsonb_build_object(
    'courants', coalesce((select jsonb_agg(token order by token collate "C") from courants), '[]'::jsonb),
    'voix', coalesce((select jsonb_object_agg(v.code, v.mots)
                        from (select n.code, jsonb_object_agg(n.token, n.voix) as mots
                                from (select code, token, count(*) as voix
                                        from appris group by code, token) n
                               group by n.code) v), '{}'::jsonb),
    'total', coalesce((select jsonb_object_agg(t.token, t.n)
                         from (select token, count(distinct issuer) as n
                                 from appris group by token) t), '{}'::jsonb))
$$;

revoke all on function public.facturation_savoir_global() from public, anon;
grant execute on function public.facturation_savoir_global() to authenticated, service_role;
