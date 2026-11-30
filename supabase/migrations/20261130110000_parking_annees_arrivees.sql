-- Liste des années ayant au moins une arrivée parking (menu de l'analytique annuelle).
-- Remplace la lecture de TOUTE la vue parking_arrivals_agg (une ligne par jour
-- d'arrivée, tout l'historique) pour n'en tirer que la liste des années : une ligne
-- par année renvoyée au lieu de milliers.
--
-- security invoker : la vue porte security_invoker = true, donc l'appelant ne voit
-- que ce que la vue lui laisse voir (RLS des réservations). Aucune donnée nominative.
-- Pas de SECURITY DEFINER : rien à élever.
--
-- Testée : pnpm db:reset (local). La fonction ne dépend d'aucun chemin de recherche.
-- (fetchParkingYears) l'appelle : la migration doit partir AVANT ou AVEC le code.

create or replace function public.parking_annees_arrivees()
returns table (annee integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct left(a.start_date, 4)::integer as annee
  from public.parking_arrivals_agg a
  order by annee;
$$;

revoke all on function public.parking_annees_arrivees() from public, anon;
grant execute on function public.parking_annees_arrivees() to authenticated;
