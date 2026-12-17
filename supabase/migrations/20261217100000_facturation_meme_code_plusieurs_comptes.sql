-- Un même code analytique imputé plusieurs fois sur une facture, sur des
-- comptes comptables différents (demande utilisateur du 2026-12-17).
--
-- Rangement (voir src/lib/facturation/cles.ts) :
-- - `facturation_learned_docs.codes` garde les codes PURS, comme avant :
--   l'apprentissage (nuages, émetteur → codes, refus) ne change pas ;
-- - la première imputation d'un code est rangée sous le code seul dans
--   `comptes` et `montants` ; les suivantes sous `code#2`, `code#3`…
-- - une clé `code#n` dont le code n'est pas dans `codes` est ignorée.
-- Une facture enregistrée avant ce jour n'a aucune clé `#` : rien ne change
-- pour elle.
--
-- Trois lecteurs des couples code + compte suivent, sans rien retirer :
-- la mémoire émetteur → compte, les dépenses, et la correction depuis
-- l'historique (qui gardait seulement les montants des codes purs).

-- 1. Mémoire émetteur → (code, compte) : chaque imputation compte.
create or replace view public.facturation_issuer_memory
  with (security_invoker = true) as
select d.issuer,
       c.code as code_analytique,
       coalesce(d.comptes ->> c.cle, '') as compte,
       count(*)::integer as n
  from public.facturation_learned_docs d
  cross join lateral (
    select u.code as cle, u.code
      from (select distinct x.code from unnest(d.codes) x(code)) u
    union
    select k.cle, split_part(k.cle, '#', 1)
      from (select jsonb_object_keys(coalesce(d.comptes, '{}'::jsonb)) as cle) k
     where k.cle ~ '^[^#]+#([2-9]|[1-9][0-9]+)$'
       and split_part(k.cle, '#', 1) = any (d.codes)
  ) c
 where d.issuer is not null
 group by d.issuer, c.code, coalesce(d.comptes ->> c.cle, '');

-- 2. Dépenses : une ligne par imputation (clé), totalisée par couple.
create or replace function public.facturation_depenses(
  p_du date default null,
  p_au date default null
)
  returns table (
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
           nullif(d.comptes ->> c.cle, '') as compte_choisi,
           case when jsonb_typeof(d.montants -> c.cle) = 'number'
                then (d.montants ->> c.cle)::numeric end as montant
      from public.facturation_learned_docs d
      cross join lateral (
        select u.code as cle, u.code
          from (select distinct x.code from unnest(d.codes) x(code)) u
        union
        select k.cle, split_part(k.cle, '#', 1)
          from (select jsonb_object_keys(coalesce(d.comptes, '{}'::jsonb)) as cle
                union
                select jsonb_object_keys(coalesce(d.montants, '{}'::jsonb))) k
         where k.cle ~ '^[^#]+#([2-9]|[1-9][0-9]+)$'
           and split_part(k.cle, '#', 1) = any (d.codes)
      ) c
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

-- 3. Correction depuis l'historique : les montants des imputations en plus
--    (`code#n`) restent tant que leur code reste ; un remplacement un pour un
--    d'un code fait suivre aussi ses imputations en plus.
create or replace function private.facturation_learned_docs_corriger(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_comptes jsonb
)
  returns void
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
declare
  d record;
  v_retire text[];
  v_ajoute text[];
  v_lignes jsonb;
  v_montants jsonb;
  v_refus jsonb;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if p_codes is null or cardinality(p_codes) = 0 then
    raise exception 'Choisissez au moins une imputation' using errcode = '22023';
  end if;

  select hash, codes, deltas, method, created_at, nom_fichier, montants, lignes, refus
    into d
    from public.facturation_learned_docs
   where hash = p_hash
   for update;
  if not found then
    raise exception 'Facture introuvable dans l''historique' using errcode = 'P0002';
  end if;

  v_retire := array(select unnest(d.codes) except select unnest(p_codes));
  v_ajoute := array(select unnest(p_codes) except select unnest(d.codes));

  v_lignes := d.lignes;
  v_montants := d.montants;
  if cardinality(v_retire) = 1 and cardinality(v_ajoute) = 1 then
    if v_lignes is not null then
      select coalesce(jsonb_agg(
               case when l.v ->> 'code' = v_retire[1]
                    then jsonb_set(l.v, '{code}', to_jsonb(v_ajoute[1]))
                    else l.v end order by l.i), '[]'::jsonb)
        into v_lignes
        from jsonb_array_elements(d.lignes) with ordinality l(v, i);
    end if;
    if v_montants is not null then
      -- Le code et ses imputations en plus (`code#n`) passent au nouveau code.
      select coalesce(jsonb_object_agg(
               case when e.key = v_retire[1] then v_ajoute[1]
                    when split_part(e.key, '#', 1) = v_retire[1]
                         and e.key like '%#%'
                    then v_ajoute[1] || '#' || split_part(e.key, '#', 2)
                    else e.key end,
               e.value), '{}'::jsonb)
        into v_montants
        from jsonb_each(v_montants) e;
    end if;
  end if;
  if v_montants is not null then
    select nullif(coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb), '{}'::jsonb)
      into v_montants
      from jsonb_each(v_montants) e
     where split_part(e.key, '#', 1) = any (p_codes);
  end if;

  select coalesce(jsonb_agg(r.v order by r.i), '[]'::jsonb)
    into v_refus
    from jsonb_array_elements(coalesce(d.refus, '[]'::jsonb)) with ordinality r(v, i)
   where exists (select 1 from public.facturation_ref_imputations ri
                  where ri.code_analytique = r.v #>> '{}');

  -- Ce que la facture avait appris, retiré exactement, puis l'entrée elle-même.
  perform private.facturation_learned_docs_forget(p_hash);

  -- Réapprise avec les mêmes mots, le nouvel émetteur et les nouvelles imputations.
  if d.lignes is null then
    perform private.facturation_learn_document(
      p_hash, coalesce(p_issuer, ''), coalesce(p_display, ''), p_codes,
      d.deltas, coalesce(p_comptes, '{}'::jsonb), d.method
    );
    update public.facturation_learned_docs
       set montants = v_montants
     where hash = p_hash;
  else
    perform private.facturation_learn_document_v2(
      p_hash, coalesce(p_issuer, ''), coalesce(p_display, ''), p_codes,
      d.deltas, coalesce(p_comptes, '{}'::jsonb), d.method,
      v_lignes, v_refus, v_montants
    );
  end if;

  -- Elle garde sa date et son nom de fichier.
  update public.facturation_learned_docs
     set created_at = d.created_at,
         nom_fichier = d.nom_fichier
   where hash = p_hash;
end;
$function$;
