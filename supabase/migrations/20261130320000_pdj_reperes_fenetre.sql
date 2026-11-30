-- PDJ : repères bornés à une PÉRIODE (fenêtre de la bande RepJour), en plus de
-- l'historique complet du tableau de bord. Une seule ligne renvoyée ; plus de
-- fenêtre de 30 jours de lignes téléchargées pour en tirer quatre nombres.
--
-- Même calcul que la version TypeScript appliquée à la même période
-- (DayCrossSummary : cardPrices, computeAggBenchmarks, billedRevenueTtc) :
--   p_from / p_to bornent les lignes ; NULL = pas de borne (tableau de bord).
--   La carte se lit dans la période, observations jusqu'à p_as_of (cardPrices).
--
-- Remplace les deux fonctions de la migration 20261130310000 par leurs versions
-- à période : le seuil de rupture et les autres fonctions ne changent pas.

drop function if exists public.pdj_reperes(date, jsonb);
drop function if exists public.pdj_prix_par_jour(date[], jsonb);
drop function if exists private.pdj_prix_au(date, jsonb);

-- Prix de la carte à une date, dans une période (p_from NULL = tout l'historique).
create or replace function private.pdj_prix_au(
  p_as_of date,
  p_fallback jsonb default '{}'::jsonb,
  p_from date default null
)
returns table(code text, price float8)
language sql
stable
security invoker
set search_path = ''
as $$
with obs as (
  select a.code, a.service_date,
         floor((a.revenue_ttc::float8 / a.included::float8) * 100 + 0.5) as cents
  from public.pdj_daily_agg a
  where a.code is not null
    and a.included > 0
    and a.revenue_ttc is not null
    and a.revenue_ttc > 0
    and a.service_date <= p_as_of
    and (p_from is null or a.service_date >= p_from)
),
obs_ok as (select code, service_date, cents from obs where cents > 0),
fen as (
  select code, service_date, cents
  from (
    select code, service_date, cents,
           row_number() over (partition by code order by service_date desc) as rn
    from obs_ok
  ) t
  where rn <= 21
),
tailles as (select f.code, count(*) as n_obs from fen f group by f.code),
comptes as (
  select f.code, f.cents, count(*) as n, max(f.service_date) as dernier
  from fen f
  group by f.code, f.cents
),
mode as (
  select distinct on (c.code) c.code, c.cents
  from comptes c
  join tailles t on t.code = c.code and t.n_obs >= 3
  order by c.code, c.n desc, c.dernier desc
)
select m.code, m.cents::float8 / 100.0 as price from mode m
union all
select f.key, f.value::float8
from jsonb_each_text(coalesce(p_fallback, '{}'::jsonb)) f
where f.value::float8 > 0
  and not exists (select 1 from mode m where m.code = f.key)
$$;

revoke all on function private.pdj_prix_au(date, jsonb, date) from public, anon;
grant execute on function private.pdj_prix_au(date, jsonb, date) to authenticated;

-- Prix de la carte pour une liste de dates (un jeu de prix par date), sans période.
create or replace function public.pdj_prix_par_jour(
  p_dates date[],
  p_fallback jsonb default '{}'::jsonb
)
returns table(service_date date, code text, price float8)
language sql
stable
security invoker
set search_path = ''
as $$
select d.jour, p.code, p.price
from unnest(p_dates) as d(jour)
cross join lateral private.pdj_prix_au(d.jour, p_fallback, null) p
$$;

revoke all on function public.pdj_prix_par_jour(date[], jsonb) from public, anon;
grant execute on function public.pdj_prix_par_jour(date[], jsonb) to authenticated;

-- Repères sur une période [p_from, p_to] (NULL = pas de borne), prix lus jusqu'à p_as_of.
create or replace function public.pdj_reperes(
  p_as_of date,
  p_fallback jsonb default '{}'::jsonb,
  p_from date default null,
  p_to date default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with
prix as (select pa.code, pa.price from private.pdj_prix_au(p_as_of, p_fallback, p_from) pa),
unite as (
  select p.code, private.pdj_arrondi2(p.price / (1 + 10.0 / 100.0)) as ht
  from prix p
),
prix_fort as (
  select coalesce(
    (select private.pdj_arrondi2(max(p.price) / (1 + 10.0 / 100.0))
       from prix p where p.price > 0),
    0
  ) as ht
),
lignes as (
  select a.*
  from public.pdj_daily_agg a
  where (p_from is null or a.service_date >= p_from)
    and (p_to is null or a.service_date <= p_to)
),
jour as (
  select a.service_date,
         sum(case when a.code is not null and a.included > 0
                  then a.included::float8 * coalesce(u.ht, 0)
                  else 0 end) as inclus_ht,
         coalesce(sum(a.revenue_ttc::float8), 0) as recette_ttc,
         bool_or(a.revenue_ttc is not null) as facturee,
         sum(a.extra::float8) as extra,
         sum(a.offert::float8) as offert,
         sum(a.included::float8) as inclus,
         sum(a.served::float8) as servi,
         sum(a.guests::float8) as clients,
         sum(a.rooms::float8) as chambres
  from lignes a
  left join unite u on u.code = a.code
  group by a.service_date
),
total_jour as (
  select j.service_date,
         private.pdj_arrondi2(
           (case when j.facturee
              then private.pdj_arrondi2(private.pdj_arrondi2(j.recette_ttc) / (1 + 10.0 / 100.0))
              else private.pdj_arrondi2(j.inclus_ht)
            end)
           + private.pdj_arrondi2(greatest(j.extra - j.offert, 0) * (select ht from prix_fort))
         ) as total
  from jour j
),
total_utile as (select total from total_jour where total > 0),
captage_jour as (
  select ((j.inclus + j.extra) / j.clients) * 100 as taux
  from jour j
  where j.servi > 0 and j.clients > 0
),
-- Recette facturée du jour p_to (lignes avec un code et une recette), arrondie.
recette_jour as (
  select private.pdj_arrondi2(sum(a.revenue_ttc::float8)) as montant
  from lignes a
  where a.service_date = p_to
    and a.code is not null
    and a.revenue_ttc is not null
  having count(*) > 0
)
select jsonb_build_object(
  'tarifs',
    coalesce((select jsonb_object_agg(p.code, p.price) from prix p), '{}'::jsonb),
  'recetteJour', (select montant from recette_jour),
  'total',
    jsonb_build_object(
      'avgTotalHT',
        case when (select count(*) from total_utile) > 0
          then private.pdj_arrondi2((select sum(total) from total_utile) / (select count(*) from total_utile)::float8)
          else null end,
      'days', (select count(*) from total_utile)
    ),
  'captage',
    jsonb_build_object(
      'avgCaptage',
        case when (select count(*) from captage_jour) > 0
          then private.pdj_arrondi2((select sum(taux) from captage_jour) / (select count(*) from captage_jour)::float8)
          else null end,
      'days', (select count(*) from captage_jour)
    ),
  'occupancy',
    jsonb_build_object(
      'avgRooms',
        case when (select count(*) from jour) > 0
          then private.pdj_arrondi2((select sum(chambres) from jour) / (select count(*) from jour)::float8)
          else null end,
      'avgGuests',
        case when (select count(*) from jour) > 0
          then private.pdj_arrondi2((select sum(clients) from jour) / (select count(*) from jour)::float8)
          else null end,
      'days', (select count(*) from jour)
    )
)
$$;

revoke all on function public.pdj_reperes(date, jsonb, date, date) from public, anon;
grant execute on function public.pdj_reperes(date, jsonb, date, date) to authenticated;
