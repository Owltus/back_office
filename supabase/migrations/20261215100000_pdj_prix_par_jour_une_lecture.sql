-- Prix de la carte par jour : UNE lecture de l'historique au lieu d'une par
-- date demandée (2026-12-15).
--
-- Constat en production : `pdj_prix_par_jour` appelait `private.pdj_prix_au`
-- pour CHAQUE date, et chaque appel relisait tout `pdj_daily_agg` (~130 ms).
-- 31 dates = 4 s ; la page d'analyse mensuelle envoyait en plus chaque date
-- une fois par ligne (~3 par jour), ce qui dépassait le délai de 8 s
-- (« canceling statement due to statement timeout », 57014).
--
-- Même règle que `private.pdj_prix_au(jour, p_fallback, null)`, ligne pour
-- ligne : observations (recette / inclus, en centimes) jusqu'au jour, les 21
-- plus récentes par code, au moins 3, le prix le plus fréquent, à égalité le
-- plus récent ; sinon le prix de repli. Les observations sont lues une seule
-- fois (CTE matérialisée) ; `k` garde une date répétée ou vide à sa place.
-- `private.pdj_prix_au` reste telle quelle (lue par `pdj_reperes`).

create or replace function public.pdj_prix_par_jour(
  p_dates date[],
  p_fallback jsonb default '{}'::jsonb
)
returns table(service_date date, code text, price double precision)
language sql
stable
set search_path to ''
as $function$
with
jours as (
  select d.jour, d.k
  from unnest(p_dates) with ordinality as d(jour, k)
),
obs as materialized (
  select a.code, a.service_date,
         floor((a.revenue_ttc::float8 / a.included::float8) * 100 + 0.5) as cents
  from public.pdj_daily_agg a
  where a.code is not null
    and a.included > 0
    and a.revenue_ttc is not null
    and a.revenue_ttc > 0
    and a.service_date <= (select max(j.jour) from jours j)
),
obs_ok as materialized (
  select o.code, o.service_date, o.cents from obs o where o.cents > 0
),
fen as (
  select j.k, t.code, t.service_date, t.cents
  from jours j
  cross join lateral (
    select o.code, o.service_date, o.cents,
           row_number() over (partition by o.code order by o.service_date desc) as rn
    from obs_ok o
    where o.service_date <= j.jour
  ) t
  where t.rn <= 21
),
tailles as (select f.k, f.code, count(*) as n_obs from fen f group by f.k, f.code),
comptes as (
  select f.k, f.code, f.cents, count(*) as n, max(f.service_date) as dernier
  from fen f
  group by f.k, f.code, f.cents
),
mode as (
  select distinct on (c.k, c.code) c.k, c.code, c.cents
  from comptes c
  join tailles t on t.k = c.k and t.code = c.code and t.n_obs >= 3
  order by c.k, c.code, c.n desc, c.dernier desc
)
select j.jour, m.code, m.cents::float8 / 100.0
from jours j
join mode m on m.k = j.k
union all
select j.jour, f.key, f.value::float8
from jours j
cross join jsonb_each_text(coalesce(p_fallback, '{}'::jsonb)) f
where f.value::float8 > 0
  and not exists (select 1 from mode m where m.k = j.k and m.code = f.key)
$function$;
