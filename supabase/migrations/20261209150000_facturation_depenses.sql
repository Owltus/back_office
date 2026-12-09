-- 2026-12-09 — Facturation : la galaxie des dépenses, étape 1
-- (plan `plan/facturation-galaxie-depenses-2026-12-09/`, contrat `LigneDepense`).
--
-- Migration d'AJOUT : une fonction de lecture, aucune donnée écrite.
--
-- `facturation_depenses(p_du, p_au)` rend les TOTAUX HT par compte comptable,
-- code analytique et fournisseur : le calcul se fait dans la base, seuls les
-- totaux voyagent (règles « Lectures Supabase »).
--
-- - Période sur la date du TAMPON (`created_at`, seule date connue), en date
--   de Paris, bornes incluses. Borne NULL = pas de borne (décision utilisateur :
--   « tout » par défaut).
-- - Une facture à plusieurs codes : chaque code reçoit SON montant
--   (`montants->>code`), jamais la facture entière.
-- - Compte : celui choisi au tampon (`comptes->>code`), sinon le compte UNIQUE
--   du code au référentiel, sinon '' (compte non choisi).
-- - `factures` = factures distinctes (`hash`) du triplet ; `sans_montant` =
--   celles sans montant pour ce code, jamais comptées à 0 dans `total_ht`.
-- - `security invoker` : la RLS de `facturation_learned_docs` et des
--   référentiels s'applique (un compte sans la page facturation reçoit 0 ligne).

create or replace function public.facturation_depenses(
  p_du date default null,
  p_au date default null
) returns table (
  compte text,
  compte_libelle text,
  code text,
  code_libelle text,
  section text,
  emetteur text,
  emetteur_nom text,
  total_ht numeric,
  factures integer,
  sans_montant integer
)
  language sql
  stable
  security invoker
  set search_path to ''
as $$
  with lignes as (
    select d.hash,
           coalesce(d.issuer, '') as emetteur,
           c.code,
           nullif(d.comptes ->> c.code, '') as compte_choisi,
           case when jsonb_typeof(d.montants -> c.code) = 'number'
                then (d.montants ->> c.code)::numeric end as montant
      from public.facturation_learned_docs d
      cross join lateral (select distinct u.code from unnest(d.codes) u(code)) c
     where (p_du is null or (d.created_at at time zone 'Europe/Paris')::date >= p_du)
       and (p_au is null or (d.created_at at time zone 'Europe/Paris')::date <= p_au)
  ),
  compte_unique as (
    select r.code_analytique as code, min(r.compte) as compte
      from public.facturation_ref_imputations r
     group by r.code_analytique
    having count(distinct r.compte) = 1
  ),
  resolues as (
    select l.hash, l.emetteur, l.code, l.montant,
           coalesce(l.compte_choisi, u.compte, '') as compte
      from lignes l
      left join compte_unique u on u.code = l.code
  ),
  agregat as (
    select r.compte, r.code, r.emetteur,
           coalesce(sum(r.montant), 0) as total_ht,
           count(distinct r.hash)::integer as factures,
           count(distinct r.hash) filter (where r.montant is null)::integer as sans_montant
      from resolues r
     group by r.compte, r.code, r.emetteur
  )
  select a.compte,
         coalesce(rc.libelle, '') as compte_libelle,
         a.code,
         coalesce(ri.libelle, '') as code_libelle,
         coalesce(ri.section, '') as section,
         a.emetteur,
         coalesce(i.display, a.emetteur) as emetteur_nom,
         a.total_ht,
         a.factures,
         a.sans_montant
    from agregat a
    left join public.facturation_ref_comptes rc on rc.compte = a.compte
    -- Libellé du code : la ligne du référentiel au même compte, sinon la
    -- première du code (ordre du référentiel).
    left join lateral (
      select r.libelle, r.section
        from public.facturation_ref_imputations r
       where r.code_analytique = a.code
       order by (r.compte = a.compte) desc, r.sort_order, r.compte
       limit 1
    ) ri on true
    left join public.facturation_issuers i on i.name = a.emetteur
   order by a.compte, a.code, a.emetteur
$$;

revoke all on function public.facturation_depenses(date, date) from public, anon;
grant execute on function public.facturation_depenses(date, date) to authenticated, service_role;
