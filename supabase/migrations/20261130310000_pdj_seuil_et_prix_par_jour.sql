-- PDJ, vue mensuelle : seuil de rupture et prix de la carte par jour, calculés EN
-- BASE. Le navigateur ne reçoit plus tout l'historique de `pdj_daily_agg`.
--
-- Équivalence voulue, pas approchée :
--   computeRuptureThreshold(aggregatePdjLoadPoints(rows))   (lib/pdj/analytics.ts)
--   cardPricesByDate(rows, dates, repli)                    (lib/pdj/pricing.ts)
-- Mêmes filtres, même mode des 21 dernières observations, mêmes arrondis.
--
-- Pour le prix de la carte, la logique de `pdj_reperes` est extraite dans
-- `private.pdj_prix_au` (un jour donné) et réutilisée. SECURITY INVOKER partout,
-- lecture seule, aucune table modifiée.

-- Prix de la carte à une date : le mode des 21 dernières observations par code,
-- à égalité le plus récent, 3 observations minimum, repli sur p_fallback.
create or replace function private.pdj_prix_au(
  p_as_of date,
  p_fallback jsonb default '{}'::jsonb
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

revoke all on function private.pdj_prix_au(date, jsonb) from public, anon;
grant execute on function private.pdj_prix_au(date, jsonb) to authenticated;

-- Prix de la carte pour une liste de dates (un jeu de prix par date).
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
cross join lateral private.pdj_prix_au(d.jour, p_fallback) p
$$;

revoke all on function public.pdj_prix_par_jour(date[], jsonb) from public, anon;
grant execute on function public.pdj_prix_par_jour(date[], jsonb) to authenticated;

-- Seuil de rupture : coupure, sur les jours renseignés triés par volume inclus,
-- qui maximise l'écart du taux de non-servis moyen de part et d'autre.
-- NULL si moins de 20 jours, ou si l'écart est sous 3 points.
create or replace function public.pdj_rupture_seuil()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
with par_jour as (
  select a.service_date,
         sum(a.included::float8) as inc,
         sum(a.served::float8) as srv,
         sum(a.no_show::float8) as ns
  from public.pdj_daily_agg a
  group by a.service_date
),
pts as (
  select service_date, inc,
         (ns / inc) * 100 as taux,
         row_number() over (order by inc, service_date) as k
  from par_jour
  where srv > 0 and inc > 0
),
n as (select count(*) as n from pts),
coupures as (
  select g.i,
         (select sum(p.taux) from pts p where p.k <= g.i) / g.i::float8 as moyenne_bas,
         (select sum(p.taux) from pts p where p.k > g.i) / (n.n - g.i)::float8 as moyenne_haut,
         a.inc as inc_a,
         b.inc as inc_b
  from n
  cross join lateral generate_series(6, n.n - 6) as g(i)
  join pts a on a.k = g.i
  join pts b on b.k = g.i + 1
  where n.n >= 20
    and a.inc <> b.inc
),
meilleure as (
  select c.*, (c.moyenne_haut - c.moyenne_bas) as ecart
  from coupures c
  order by (c.moyenne_haut - c.moyenne_bas) desc, c.i asc
  limit 1
)
select case
  when (select n from n) >= 20
   and (select ecart from meilleure) >= 3
  then json_build_object(
    'threshold', floor((m.inc_a + m.inc_b) / 2 + 0.5),
    'belowRate', m.moyenne_bas,
    'aboveRate', m.moyenne_haut,
    'sampleSize', (select n from n)
  )
  else null
end
from (select 1) as ancre
left join meilleure m on true
$$;

revoke all on function public.pdj_rupture_seuil() from public, anon;
grant execute on function public.pdj_rupture_seuil() to authenticated;

-- `pdj_reperes` reprend désormais le prix de la carte de `private.pdj_prix_au`
-- au lieu de sa propre copie (une seule définition du mode). Le reste est inchangé.
create or replace function public.pdj_reperes(
  p_as_of date,
  p_fallback jsonb default '{}'::jsonb
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with
prix as (select pa.code, pa.price from private.pdj_prix_au(p_as_of, p_fallback) pa),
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
  from public.pdj_daily_agg a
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
)
select jsonb_build_object(
  'tarifs',
    coalesce((select jsonb_object_agg(p.code, p.price) from prix p), '{}'::jsonb),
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
