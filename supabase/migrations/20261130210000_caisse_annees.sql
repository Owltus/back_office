-- Caisse : liste des années ayant une feuille, en une ligne par année.
--
-- Remplace la lecture de TOUTE la colonne `report_date` de `caisse_sheets`
-- (paginée, une requête par tranche de 1000 lignes) faite par
-- `fetchSheetYears` : la base renvoie directement les années distinctes.
--
-- Périmètre : TOUTES les feuilles (brouillons compris), comme l'écran
-- aujourd'hui : la navigation annuelle affiche chaque année ayant une
-- feuille, même si l'analytique n'agrège que les feuilles clôturées.
--
-- `security invoker` : la RLS de `caisse_sheets` (lecture, page:caisse) reste
-- celle qui s'applique. `search_path` vide : tous les noms sont qualifiés.
-- Lecture seule, aucune écriture. Idempotente (create or replace, grants
-- rejoués sans effet).

create or replace function public.caisse_annees()
returns table (annee integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct extract(year from s.report_date)::integer as annee
  from public.caisse_sheets s
  order by annee;
$$;

revoke all on function public.caisse_annees() from public, anon;
grant execute on function public.caisse_annees() to authenticated;
