-- Capture des compteurs de requêtes (base LOCALE uniquement), pour mesurer une page :
--   1. capturer avant le chargement de la page ;
--   2. charger la page à froid (cache persisté vidé) ;
--   3. recapturer, puis faire la différence par queryid.
-- Le delta donne le nombre d'appels et de lignes produits par la page.
-- Lecture seule : aucune remise à zéro (pg_stat_statements_reset n'est pas utilisé).
select
  s.queryid::text as queryid,
  s.calls,
  s.rows,
  round(s.total_exec_time::numeric, 2) as total_ms,
  left(regexp_replace(s.query, '\s+', ' ', 'g'), 200) as requete
from extensions.pg_stat_statements s
join pg_database d on d.oid = s.dbid
where d.datname = current_database()
order by s.queryid;
