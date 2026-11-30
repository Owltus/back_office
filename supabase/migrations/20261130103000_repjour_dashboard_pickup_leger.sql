-- Tableau de bord RepJour : la courbe « pris depuis le début du mois » ne lit
-- que le jour et le CA projeté. La RPC ne rend plus la ligne entière de chaque
-- jour du mois (31 lignes × ~40 colonnes) mais seulement les jours jusqu'à la
-- date affichée, avec deux champs. Le client ne lisait déjà que ceux-là
-- (DashboardBoard, pickupSeries : filtre day_of_month <= jour affiché).
--
-- Seul `rapportsDuMois` change. Le reste de la fonction est recopié À
-- L'IDENTIQUE de la définition en vigueur (20261031160000_repjour_ht.sql).
-- `security invoker` par défaut (pas de SECURITY DEFINER) : les RLS de
-- daily_reports, budget et forecast_days s'appliquent à l'appelant.
-- Les privilèges de la fonction sont conservés par CREATE OR REPLACE.
--
-- Non testée sur la base locale (écrite sans jouer). Retour arrière : rejouer
-- la définition de 20261031160000_repjour_ht.sql.

CREATE OR REPLACE FUNCTION public.repjour_dashboard(p_date date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with reperes as (
    select
      extract(year  from p_date)::int as an,
      extract(month from p_date)::int as mois
  )
  select jsonb_build_object(

    -- fetchReportByDate(date)
    'rapport', (
      select to_jsonb(d) from daily_reports d where d.date = p_date
    ),

    -- fetchBudget(year, month)
    'budget', (
      select to_jsonb(b) from budget b, reperes r
      where b.year = r.an and b.month = r.mois
    ),

    -- fetchForecastMonthTotal(year, month) — null si AUCUNE prévision du mois.
    'forecastTotal', (
      select case when count(*) = 0 then null else jsonb_build_object(
        'occ', coalesce(sum(f.occ), 0),
        'revHT', coalesce(sum(f.rev_ht), 0)
      ) end
      from forecast_days f, reperes r
      where f.year = r.an and f.month = r.mois
    ),

    -- fetchForecastFreshness(year, month) — les NULL sont ignorés.
    'forecastFraicheur', (
      select max(f.imported_at)
      from forecast_days f, reperes r
      where f.year = r.an and f.month = r.mois and f.imported_at is not null
    ),

    -- fetchLatestReportOfMonth(year, month)
    'dernierDuMois', (
      select to_jsonb(d) from daily_reports d, reperes r
      where d.year = r.an and d.month = r.mois
      order by d.day_of_month desc limit 1
    ),

    -- fetchPreviousReportInMonth(date, year, month) — borné au MÊME mois.
    'rapportPrecedent', (
      select to_jsonb(d) from daily_reports d, reperes r
      where d.year = r.an and d.month = r.mois and d.date < p_date
      order by d.date desc limit 1
    ),

    -- Courbe « pris depuis le début du mois » (fetchMonthReports, réduit) :
    -- seulement les jours jusqu'à la date affichée, deux champs. Le client
    -- filtre déjà sur day_of_month <= jour affiché : résultat identique.
    'rapportsDuMois', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'day_of_month', d.day_of_month,
          'pm_room_revenue', d.pm_room_revenue
        )
        order by d.day_of_month
      )
      from daily_reports d, reperes r
      where d.year = r.an and d.month = r.mois
        and d.day_of_month <= extract(day from p_date)::int
    ), '[]'::jsonb),

    -- fetchAvailableDates() — plafond explicite, cf. AVAILABLE_DATES_MAX.
    'datesDisponibles', coalesce((
      select jsonb_agg(x.date order by x.date desc)
      from (
        select d.date from daily_reports d
        order by d.date desc limit 5000
      ) x
    ), '[]'::jsonb)
  )
  from reperes;
$function$;
