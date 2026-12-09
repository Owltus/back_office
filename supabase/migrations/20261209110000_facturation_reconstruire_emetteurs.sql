-- 2026-12-09 — Facturation : reconstruire les nuages PAR ÉMETTEUR depuis le
-- journal (plan `plan/facturation-apprentissage-par-ligne-2026-12-09/`,
-- étape 7, décision D4 = (A)).
--
-- Migration d'AJOUT : aucune donnée écrite ici. La reconstruction est un GESTE
-- de la gestion (bouton de la Revue), jamais un `insert … select` livré.
--
-- 1. UNE définition des apports d'une facture, partagée par les trois chemins
--    (apprendre v2, oublier, reconstruire) :
--    - `private.facturation_apports_emetteur(codes, deltas, lignes)` : mots
--      d'une ligne CLAIRE dont le code est une imputation de la facture → son
--      code ; aucune ligne claire et UN seul code → les mots de la facture
--      entière à moitié, ceil(n / 2) ; rien d'autre ;
--    - `private.facturation_refus_apports(codes, refus)` : codes refusés
--      distincts qui ne sont pas une imputation retenue (+1 chacun).
--    La condition « émetteur valide (au moins 4 caractères) et `lignes` non
--    nul » reste chez l'appelant. `learn_document_v2` et `learned_docs_forget`
--    sont redéfinies sous le même nom pour lire ces aides (règle inchangée).
-- 2. `private.facturation_reconstruire_emetteurs()` + relais invoker :
--    - garde gestion ; verrou des trois tables (aucun apprentissage pendant) ;
--    - facture à UN code, émetteur valide, `lignes` nul (apprise par l'ancien
--      chemin) : `lignes = '[]'`. Elle entre ainsi dans la règle « un code sans
--      ligne claire » et `forget` la soustraira exactement plus tard ;
--    - les factures à plusieurs codes sans lignes restent nulles (mélangées) ;
--    - vide puis RECALCULE `facturation_wordpool_emetteur` et
--      `facturation_refus` depuis toutes les factures à `lignes` non nul ;
--    - idempotente ; rend un résumé jsonb.

-- ------------------------------------------------------------------- aides ---
create or replace function private.facturation_apports_emetteur(
  p_codes text[],
  p_deltas jsonb,
  p_lignes jsonb
) returns table (code text, token text, n integer)
  language sql
  immutable
  set search_path to ''
as $$
  select a.code, a.token, sum(a.n)::int
    from (
      select l.v ->> 'code' as code, m.key as token, (m.value)::numeric as n
        from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l(v),
             jsonb_each(coalesce(l.v -> 'mots', '{}'::jsonb)) m
       where (l.v ->> 'claire')::boolean is true
         and (l.v ->> 'code') = any (coalesce(p_codes, '{}'))
      union all
      select p_codes[1], d.key, ceil((d.value)::numeric / 2)
        from jsonb_each_text(coalesce(p_deltas, '{}'::jsonb)) d
       where cardinality(coalesce(p_codes, '{}')) = 1
         and not exists (
           select 1 from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l(v)
            where (l.v ->> 'claire')::boolean is true
              and (l.v ->> 'code') = any (coalesce(p_codes, '{}')))
    ) a
   where a.n > 0
   group by a.code, a.token
$$;

create or replace function private.facturation_refus_apports(
  p_codes text[],
  p_refus jsonb
) returns setof text
  language sql
  immutable
  set search_path to ''
as $$
  select distinct r.code
    from jsonb_array_elements_text(coalesce(p_refus, '[]'::jsonb)) r(code)
   where r.code <> all (coalesce(p_codes, '{}'))
$$;

revoke all on function private.facturation_apports_emetteur(text[], jsonb, jsonb) from public, anon, authenticated;
revoke all on function private.facturation_refus_apports(text[], jsonb) from public, anon, authenticated;
grant execute on function private.facturation_apports_emetteur(text[], jsonb, jsonb) to service_role;
grant execute on function private.facturation_refus_apports(text[], jsonb) to service_role;

-- ------------------------------------------------------ apprendre (v2) ---
create or replace function private.facturation_learn_document_v2(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_deltas jsonb,
  p_comptes jsonb,
  p_method text,
  p_lignes jsonb,
  p_refus jsonb,
  p_montants jsonb
) returns boolean
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
declare
  v_issuer text := nullif(p_issuer, '');
  v_codes text[] := coalesce(p_codes, '{}');
  v_lignes jsonb := coalesce(p_lignes, '[]'::jsonb);
  v_refus jsonb := coalesce(p_refus, '[]'::jsonb);
  v_montants jsonb := nullif(p_montants, '{}'::jsonb);
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- Validation AVANT toute écriture (le journal n'est pas encore touché).
  if jsonb_typeof(v_lignes) is distinct from 'array'
     or exists (
       select 1 from jsonb_array_elements(v_lignes) l(v)
        where jsonb_typeof(l.v) is distinct from 'object'
           or jsonb_typeof(l.v -> 'code') is distinct from 'string'
           or coalesce(jsonb_typeof(l.v -> 'montant'), 'null') not in ('number', 'null')
           or coalesce(jsonb_typeof(l.v -> 'mots'), 'object') <> 'object'
           or coalesce(jsonb_typeof(l.v -> 'claire'), 'boolean') <> 'boolean'
           or coalesce(l.v ->> 'provenance', 'clique') not in ('clique', 'tape', 'facture')
           or exists (
             select 1 from jsonb_each(coalesce(l.v -> 'mots', '{}'::jsonb)) m
              where jsonb_typeof(m.value) <> 'number'
                 or (m.value)::numeric <> trunc((m.value)::numeric)
                 or (m.value)::numeric < 0
                 or (m.value)::numeric > 1000000)
     ) then
    raise exception 'Lignes invalides' using errcode = '22023';
  end if;
  if jsonb_typeof(v_refus) is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(v_refus) r(v)
                 where jsonb_typeof(r.v) <> 'string') then
    raise exception 'Refus invalides' using errcode = '22023';
  end if;
  if v_montants is not null and (
       jsonb_typeof(v_montants) <> 'object'
       or exists (select 1 from jsonb_each(v_montants) e
                   where jsonb_typeof(e.value) <> 'number')) then
    raise exception 'Montants invalides' using errcode = '22023';
  end if;

  -- L'ancien apprentissage, inchangé : le journal décide de l'idempotence.
  if not private.facturation_learn_document(
       p_hash, p_issuer, p_display, p_codes, p_deltas, p_comptes, p_method) then
    return false;                       -- déjà appris (ou hash invalide) : rien de plus
  end if;

  update public.facturation_learned_docs
     set lignes = v_lignes,
         refus = v_refus,
         montants = v_montants
   where hash = p_hash;

  if char_length(coalesce(v_issuer, '')) < 4 then
    return true;                        -- émetteur trop court : rien par émetteur
  end if;

  -- Apports (une seule définition : private.facturation_apports_emetteur).
  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select v_issuer, a.code, a.token, a.n
    from private.facturation_apports_emetteur(v_codes, p_deltas, v_lignes) a
  on conflict (issuer, code, token)
  do update set count = facturation_wordpool_emetteur.count + excluded.count,
                updated_at = now();

  insert into public.facturation_refus (issuer, code, count)
  select v_issuer, r.code, 1
    from private.facturation_refus_apports(v_codes, v_refus) r(code)
  on conflict (issuer, code)
  do update set count = facturation_refus.count + 1,
                updated_at = now();

  return true;
end;
$function$;

-- ------------------------------------------------------------------ oublier ---
create or replace function private.facturation_learned_docs_forget(p_hash text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  d record;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- `for update` : verrouille la ligne-journal. Deux appels CONCURRENTS (double-clic) ne
  -- peuvent pas rejouer la soustraction deux fois — le 2e attend, retrouve la ligne supprimée
  -- (not found) et sort sans re-décrémenter des compteurs partagés.
  select hash, issuer, codes, deltas, lignes, refus into d
  from public.facturation_learned_docs where hash = p_hash
  for update;
  if not found then
    return;
  end if;

  -- 1. Nuages de mots : rejeu des deltas en soustraction (miroir de _wordpool_unlearn).
  if to_regclass('public.facturation_wordpool') is not null then
    update public.facturation_wordpool w
       set count = greatest(0, w.count - kv.value::int),
           updated_at = now()
    from unnest(d.codes) as c(code),
         jsonb_each_text(d.deltas) as kv(key, value)
    where w.code = c.code and w.token = kv.key;
    delete from public.facturation_wordpool where count <= 0;
  end if;

  -- 2. Co-occurrence émetteur→codes : -1 par code (miroir de _issuer_codes_unlearn).
  if d.issuer is not null and to_regclass('public.facturation_issuer_codes') is not null then
    update public.facturation_issuer_codes ic
       set count = greatest(0, ic.count - 1),
           updated_at = now()
    from unnest(d.codes) as c(code)
    where ic.issuer = d.issuer and ic.code = c.code;
    delete from public.facturation_issuer_codes where count <= 0;
  end if;

  -- 3. Dictionnaire émetteur : -1 (miroir de _issuer_unlearn).
  if d.issuer is not null and to_regclass('public.facturation_issuers') is not null then
    update public.facturation_issuers set count = greatest(0, count - 1), updated_at = now()
     where name = d.issuer;
    delete from public.facturation_issuers where name = d.issuer and count <= 0;
  end if;

  -- 4. Apports par émetteur (même définition que v2 et la reconstruction) :
  --    seulement pour `lignes` non nul et un émetteur valide.
  if d.lignes is not null and char_length(coalesce(d.issuer, '')) >= 4 then
    update public.facturation_wordpool_emetteur w
       set count = greatest(0, w.count - a.n),
           updated_at = now()
      from private.facturation_apports_emetteur(d.codes, d.deltas, d.lignes) a
     where w.issuer = d.issuer and w.code = a.code and w.token = a.token;
    delete from public.facturation_wordpool_emetteur
     where issuer = d.issuer and count <= 0;

    update public.facturation_refus f
       set count = greatest(0, f.count - 1),
           updated_at = now()
      from private.facturation_refus_apports(d.codes, d.refus) a(code)
     where f.issuer = d.issuer and f.code = a.code;
    delete from public.facturation_refus
     where issuer = d.issuer and count <= 0;
  end if;

  -- 5. Retirer l'entrée du journal.
  delete from public.facturation_learned_docs where hash = p_hash;
end;
$function$;

-- -------------------------------------------------------------- reconstruire ---
create or replace function private.facturation_reconstruire_emetteurs()
  returns jsonb
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
declare
  v_marquees integer;
  v_utilisees integer;
  v_ignorees integer;
  v_mots integer;
  v_refus integer;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- Aucun apprentissage ni oubli pendant la reconstruction (ils attendent).
  lock table public.facturation_learned_docs,
             public.facturation_wordpool_emetteur,
             public.facturation_refus
    in share row exclusive mode;

  -- Factures de l'ancien chemin à UN code : propres, elles entrent dans la
  -- règle « un code sans ligne claire » (et `forget` les soustraira).
  update public.facturation_learned_docs
     set lignes = '[]'::jsonb
   where lignes is null
     and cardinality(codes) = 1
     and char_length(coalesce(issuer, '')) >= 4;
  get diagnostics v_marquees = row_count;

  delete from public.facturation_wordpool_emetteur where true;
  delete from public.facturation_refus where true;

  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select d.issuer, a.code, a.token, sum(a.n)::int
    from public.facturation_learned_docs d
         cross join lateral private.facturation_apports_emetteur(d.codes, d.deltas, d.lignes) a
   where d.lignes is not null
     and char_length(coalesce(d.issuer, '')) >= 4
   group by d.issuer, a.code, a.token;
  get diagnostics v_mots = row_count;

  insert into public.facturation_refus (issuer, code, count)
  select d.issuer, r.code, count(*)::int
    from public.facturation_learned_docs d
         cross join lateral private.facturation_refus_apports(d.codes, d.refus) r(code)
   where d.lignes is not null
     and char_length(coalesce(d.issuer, '')) >= 4
   group by d.issuer, r.code;
  get diagnostics v_refus = row_count;

  select count(*) filter (where lignes is not null and char_length(coalesce(issuer, '')) >= 4),
         count(*) filter (where not (lignes is not null and char_length(coalesce(issuer, '')) >= 4))
    into v_utilisees, v_ignorees
    from public.facturation_learned_docs;

  return jsonb_build_object(
    'factures_utilisees', v_utilisees,
    'factures_ignorees', v_ignorees,
    'factures_reprises', v_marquees,
    'lignes_nuages', v_mots,
    'lignes_refus', v_refus
  );
end;
$function$;

create or replace function public.facturation_reconstruire_emetteurs()
  returns jsonb
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_reconstruire_emetteurs() $$;

revoke all on function private.facturation_reconstruire_emetteurs() from public, anon;
revoke all on function public.facturation_reconstruire_emetteurs() from public, anon;
grant execute on function private.facturation_reconstruire_emetteurs() to authenticated, service_role;
grant execute on function public.facturation_reconstruire_emetteurs() to authenticated, service_role;
