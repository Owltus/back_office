-- PDJ : repères du tableau de bord (prix de la carte à une date + moyennes par
-- jour) calculés EN BASE. Le navigateur ne reçoit plus l'historique complet de
-- `pdj_daily_agg` à chaque ouverture du petit-déjeuner : une seule ligne.
--
-- Équivalence voulue, pas approchée. Chaque étape reprend la fonction TypeScript
-- correspondante, dans le même ordre d'opérations en double précision :
--   round2      = Math.round((n + EPSILON) * 100) / 100        (lib/caisse/calc.ts)
--   fromTTC     = ttc / (1 + 10 / 100)                          (lib/repjour/constants.ts)
--   cardPrices  = mode des 21 dernières observations par code, à égalité le plus
--                 récent, 3 observations minimum, repli sur p_fallback
--                 (lib/pdj/pricing.ts)
--   computeAggBenchmarks et computeAggDailyTotals (lib/pdj/amounts.ts)
--
-- SECURITY INVOKER : la RLS de `pdj_daily_agg` s'applique au demandeur, comme
-- avant. Lecture seule : aucune table modifiée.

create or replace function private.pdj_arrondi2(x float8)
returns float8
language sql
immutable
set search_path = ''
as $$
  select floor((x + 2.220446049250313e-16) * 100 + 0.5) / 100.0
$$;

revoke all on function private.pdj_arrondi2(float8) from public, anon;
grant execute on function private.pdj_arrondi2(float8) to authenticated;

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
-- Observations de la carte : quotient recette ÷ inclus, en centimes (Math.round).
obs as (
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
-- Les 21 dernières observations par code (CARD_WINDOW).
fen as (
  select code, service_date, cents
  from (
    select code, service_date, cents,
           row_number() over (partition by code order by service_date desc) as rn
    from obs_ok
  ) t
  where rn <= 21
),
tailles as (select code, count(*) as n_obs from fen group by code),
comptes as (
  select code, cents, count(*) as n, max(service_date) as dernier
  from fen
  group by code, cents
),
-- Le plus fréquent ; à égalité, le plus récent. Au moins 3 observations.
mode as (
  select distinct on (c.code) c.code, c.cents
  from comptes c
  join tailles t on t.code = c.code and t.n_obs >= 3
  order by c.code, c.n desc, c.dernier desc
),
-- Prix de la carte à p_as_of : le mode, sinon le repli.
prix as (
  select m.code, m.cents::float8 / 100.0 as price from mode m
  union all
  select f.key, f.value::float8
  from jsonb_each_text(coalesce(p_fallback, '{}'::jsonb)) f
  where f.value::float8 > 0
    and not exists (select 1 from mode m where m.code = f.key)
),
-- Prix HT unitaire par code, et prix fort HT (le plus haut de la carte).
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
-- Par jour, tous codes confondus (computeAggDailyTotals et computeAggBenchmarks).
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
-- CA HT du jour : la recette facturée fait foi quand elle existe.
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
-- Captage : taux quotidiens, jours servis (servi > 0, clients > 0).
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

revoke all on function public.pdj_reperes(date, jsonb) from public, anon;
grant execute on function public.pdj_reperes(date, jsonb) to authenticated;
