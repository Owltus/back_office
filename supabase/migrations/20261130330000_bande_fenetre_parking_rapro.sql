-- Bande RepJour : résumés des fenêtres de 30 jours du Parking et du Rapprochement,
-- calculés EN BASE. Une ligne renvoyée au lieu des lignes de la fenêtre.
--
-- Les moyennes restent calculées côté client, à l'identique : la base ne rend que
-- des SOMMES ENTIÈRES (exactes) et les nombres de jours ; le client divise comme
-- avant (sum / jours). Résultats identiques au centime.
--
-- Deux fonctions distinctes, pour que chaque lecture garde ses droits (parking et
-- rapprochement). SECURITY INVOKER : la RLS des vues s'applique au demandeur.

-- Parking : somme d'occupation, d'arrivées et de départs ; jours calendaires de la
-- fenêtre (les jours sans ligne comptent 0) ; valeurs du jour p_to.
create or replace function public.parking_bande_fenetre(p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
select jsonb_build_object(
  'jours', (p_to - p_from + 1),
  'occupied', coalesce(sum(v.occupied), 0),
  'arrivals', coalesce(sum(v.arrivals), 0),
  'departures', coalesce(sum(v.departures), 0),
  'jour', jsonb_build_object(
    'occupied', coalesce(sum(v.occupied) filter (where v.date::date = p_to), 0),
    'arrivals', coalesce(sum(v.arrivals) filter (where v.date::date = p_to), 0),
    'departures', coalesce(sum(v.departures) filter (where v.date::date = p_to), 0)
  )
)
from public.parking_daily_occupation v
where v.date::date between p_from and p_to
$$;

revoke all on function public.parking_bande_fenetre(date, date) from public, anon;
grant execute on function public.parking_bande_fenetre(date, date) to authenticated;

-- Rapprochement : sommes des décomptes par statut sur les jours clôturés porteurs
-- de données (une ligne par jour) ; `jours` = nombre de ces jours.
create or replace function public.rapro_bande_fenetre(p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
select jsonb_build_object(
  'jours', count(*),
  'nettoyee', coalesce(sum(v.nettoyee), 0),
  'rattrapage', coalesce(sum(v.rattrapage), 0),
  'bloquee', coalesce(sum(v.bloquee), 0),
  'refus', coalesce(sum(v.refus), 0)
)
from public.rapro_daily_agg v
where v.report_date::date between p_from and p_to
$$;

revoke all on function public.rapro_bande_fenetre(date, date) from public, anon;
grant execute on function public.rapro_bande_fenetre(date, date) to authenticated;
