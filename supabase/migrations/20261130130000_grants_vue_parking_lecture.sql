-- La vue parking_arrivals_agg est une agrégation en lecture seule. La baseline lui
-- accordait INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER et MAINTAIN à
-- « authenticated » : aucun usage légitime, et une vue agrégée ne doit rien écrire.
-- Retrait sans suppression d'objet (pas de DROP, pas de SUPPRIMER requis).
revoke insert, update, delete, truncate, references, trigger, maintain
  on public.parking_arrivals_agg from authenticated, anon;
grant select on public.parking_arrivals_agg to authenticated;
