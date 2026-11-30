-- Tarifs de la carte PDJ : les montants TTC distincts par code, avec le nombre de
-- jours où chacun est apparu. Remplace la lecture complète de pdj_addon_production
-- (toute la table, sans filtre, pour retrouver un prix unitaire) : quelques dizaines
-- de lignes au lieu de milliers.
--
-- Même règle de sécurité que les autres vues du PDJ : security_invoker = true, donc
-- la politique « pdj addon read (page:pdj) » de la table s'applique à l'appelant.
-- Aucune donnée nominative : code, montant, nombre de jours.
--
-- Vérification : pnpm db:reset, puis comparer sum(nb) à count(*) de la table.

create or replace view public.pdj_addon_revenus_distincts
  with (security_invoker = true) as
select
  code,
  revenue_ttc,
  count(*)::integer as nb
from public.pdj_addon_production
group by code, revenue_ttc;

-- Lecture seule : aucun droit d'écriture, même pour les comptes connectés.
revoke all on public.pdj_addon_revenus_distincts from public, anon, authenticated;
grant select on public.pdj_addon_revenus_distincts to authenticated;
