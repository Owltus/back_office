-- Usage des motifs d'absence, calculé dans la base (lecture seule).
--
-- L'écran Horaires lisait TOUTE la table planning_absences (une ligne par jour
-- posé, pages de 1 000) à chaque montage et après chaque écriture, pour deux
-- chiffres par motif : le nombre de jours posés et les personnes concernées.
-- Cette fonction rend UNE ligne par motif : le nombre de jours, et la liste
-- des personnes qui ont ce motif sur au moins un jour posé. Le reste (les
-- personnes dont la semaine type porte le motif) se lit dans les fiches, déjà
-- chargées.
--
-- SECURITY INVOKER : la RLS de l'appelant s'applique (même lecture que la
-- table). Rien n'est écrit. Idempotente (create or replace).

create or replace function public.planning_usage_motifs()
returns table (
  motif_id bigint,
  jours bigint,
  salaries_absents bigint[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.motif_id,
         count(*)::bigint,
         array_agg(distinct a.salarie_id order by a.salarie_id)
  from public.planning_absences a
  group by a.motif_id
$$;

revoke all on function public.planning_usage_motifs() from public, anon;
grant execute on function public.planning_usage_motifs() to authenticated;

-- Supabase accorde EXECUTE à service_role par défaut : retiré explicitement (non utilisé par l app).
revoke execute on function public.planning_usage_motifs() from public, anon, service_role;
