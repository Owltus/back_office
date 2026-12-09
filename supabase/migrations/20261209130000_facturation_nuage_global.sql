-- 2026-12-09 — Facturation : le NUAGE GLOBAL (`facturation_wordpool`) suit la
-- même définition que les nuages par émetteur (plan
-- `plan/facturation-apprentissage-par-ligne-2026-12-09/`, `10-nuage-global.md`).
--
-- Migration d'AJOUT : corps de fonctions redéfinis sous le même nom et la même
-- signature (relais `public` inchangés), deux aides privées nouvelles. Aucune
-- donnée écrite : la reconstruction reste un GESTE de la gestion.
--
-- Avant : `learn_document_v2` appelait l'ancien apprentissage, qui donnait TOUS
-- les mots de la facture à CHACUNE de ses imputations (produit cartésien). Une
-- facture à 4 imputations mettait ses 79 mots dans les 4 nuages, à chaque tampon.
--
-- 1. `private.facturation_apports_global(codes, deltas, lignes)` : UNE définition
--    des apports d'une facture au nuage global, lue par apprendre, oublier et
--    reconstruire :
--    - `lignes` non nul (apprentissage à la ligne, ou facture reprise) : les
--      MÊMES apports que par émetteur (`private.facturation_apports_emetteur`) :
--      mots des lignes claires vers leur imputation ; aucune ligne claire et UN
--      code : la facture entière à moitié ; plusieurs codes sans ligne : rien.
--      L'émetteur ne compte pas : une facture sans émetteur (ou à émetteur de
--      moins de 4 caractères) nourrit le global quand même ;
--    - `lignes` nul (ancien chemin `facturation_learn_document`, pas encore
--      repris) : le produit cartésien, EXACTEMENT ce que l'ancien chemin a
--      ajouté. Oublier une telle facture retire donc exactement son apport.
-- 2. `private.facturation_learn_journal(...)` : le cœur commun des deux
--    apprentissages (bornes des mots, journal qui décide de l'idempotence,
--    émetteur → codes, dictionnaire des émetteurs), SANS nuage global.
--    `facturation_learn_document` (ancien chemin, aucun appelant dans l'app ;
--    `corriger` l'utilise encore pour une facture à `lignes` nul) = cœur +
--    produit cartésien, inchangé. `facturation_learn_document_v2` = cœur +
--    apports globaux + apports par émetteur.
-- 3. `learned_docs_forget` soustrait les apports globaux (même définition).
--    `corriger` (oublier puis réapprendre), `emetteurs_regrouper`,
--    `issuer_rename` / `issuer_merge` / `issuer_delete` : inchangés. Le nuage
--    global ne dépend pas de l'émetteur, ils ne le touchent pas.
-- 4. `facturation_reconstruire_emetteurs()` rebâtit AUSSI le nuage global depuis
--    le journal : toutes les factures de l'ancien chemin sont reprises
--    (`lignes = '[]'`, quel que soit leur émetteur ou leur nombre de codes :
--    une facture à plusieurs codes n'apporte alors plus aucun mot), puis le
--    global est vidé et recalculé. La GRAINE (`SEED_RULES`) n'est pas en base
--    (elle est ajoutée côté client, `seedPool`) : rien à garder. Les mots du
--    global sans facture au journal (appris avant le journal, ou par l'ancien
--    `facturation_wordpool_learn` direct) sont RETIRÉS : on ne peut ni dire de
--    quelle facture ils viennent ni les oublier un jour. Effet assumé : un
--    nuage « réinitialisé » ou élagué à la main reprend les mots de ses
--    factures encore au journal (pour oublier une facture, l'historique).
--    Résumé enrichi : `lignes_global`, `global_retires` (couples code × mot
--    qui disparaissent), `global_compte_avant` / `global_compte_apres`.

-- ------------------------------------------------------------------- aides ---
create or replace function private.facturation_apports_global(
  p_codes text[],
  p_deltas jsonb,
  p_lignes jsonb
) returns table (code text, token text, n integer)
  language sql
  immutable
  set search_path to ''
as $$
  select c.code, d.key, sum((d.value)::numeric)::int
    from (select distinct x from unnest(coalesce(p_codes, '{}')) x) c(code),
         jsonb_each_text(coalesce(p_deltas, '{}'::jsonb)) d
   where p_lignes is null
     and (d.value)::numeric > 0
   group by c.code, d.key
  union all
  select a.code, a.token, a.n
    from private.facturation_apports_emetteur(p_codes, p_deltas, p_lignes) a
   where p_lignes is not null
$$;

revoke all on function private.facturation_apports_global(text[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.facturation_apports_global(text[], jsonb, jsonb) to service_role;

-- Cœur commun des apprentissages (sans nuage global).
create or replace function private.facturation_learn_journal(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_deltas jsonb,
  p_comptes jsonb,
  p_method text
) returns boolean
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
declare
  v_deltas jsonb := coalesce(p_deltas, '{}'::jsonb);
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- Bornes des mots de la facture (avant toute écriture).
  if jsonb_typeof(v_deltas) <> 'object'
     or exists (
       select 1 from jsonb_each(v_deltas) e
        where jsonb_typeof(e.value) <> 'number'
           or (e.value)::numeric <> trunc((e.value)::numeric)
           or (e.value)::numeric < 0
           or (e.value)::numeric > 1000000) then
    raise exception 'Mots invalides' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(v_deltas)) > 2000 then
    raise exception 'Trop de mots (2000 au plus par ligne et par facture)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(v_deltas) k where char_length(k) > 64) then
    raise exception 'Mot trop long (64 caractères au plus)' using errcode = '22023';
  end if;

  if char_length(coalesce(p_hash, '')) < 16 then
    return false;                       -- hash invalide : rien appris
  end if;

  -- Journal en PREMIER : c'est lui qui décide de l'idempotence.
  insert into public.facturation_learned_docs (hash, issuer, codes, deltas, method, comptes)
  values (
    p_hash,
    nullif(p_issuer, ''),
    coalesce(p_codes, '{}'),
    v_deltas,
    coalesce(nullif(p_method, ''), 'native'),
    coalesce(p_comptes, '{}'::jsonb)
  )
  on conflict (hash) do nothing;

  if not found then
    return false;                       -- déjà appris → AUCUN incrément (idempotent)
  end if;

  if nullif(p_issuer, '') is not null then
    perform private.facturation_issuer_codes_learn(nullif(p_issuer, ''), coalesce(p_codes, '{}'));
    perform private.facturation_issuer_learn(nullif(p_issuer, ''), nullif(p_display, ''));
  end if;

  return true;
end;
$function$;

revoke all on function private.facturation_learn_journal(text, text, text, text[], jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function private.facturation_learn_journal(text, text, text, text[], jsonb, jsonb, text) to service_role;

-- --------------------------------------------- apprendre (ancien chemin) ---
-- Inchangé dans son effet : journal (`lignes` nul) + produit cartésien, que
-- `facturation_apports_global` rend à l'identique pour l'oubli.
create or replace function private.facturation_learn_document(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_deltas jsonb,
  p_comptes jsonb,
  p_method text
) returns boolean
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  if not private.facturation_learn_journal(
       p_hash, p_issuer, p_display, p_codes, p_deltas, p_comptes, p_method) then
    return false;
  end if;

  perform private.facturation_wordpool_learn(coalesce(p_codes, '{}'), coalesce(p_deltas, '{}'::jsonb));
  return true;
end;
$function$;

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
  if jsonb_array_length(v_lignes) > 500 then
    raise exception 'Trop de lignes (500 au plus)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lignes) l(v)
              where (select count(*) from jsonb_object_keys(coalesce(l.v -> 'mots', '{}'::jsonb))) > 2000)
     or (select count(*) from jsonb_array_elements(v_lignes) l(v),
                jsonb_object_keys(coalesce(l.v -> 'mots', '{}'::jsonb)) k) > 10000 then
    raise exception 'Trop de mots (2000 au plus par ligne et par facture)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lignes) l(v),
                    jsonb_object_keys(coalesce(l.v -> 'mots', '{}'::jsonb)) k
              where char_length(k) > 64) then
    raise exception 'Mot trop long (64 caractères au plus)' using errcode = '22023';
  end if;

  if jsonb_typeof(v_refus) is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(v_refus) r(v)
                 where jsonb_typeof(r.v) <> 'string') then
    raise exception 'Refus invalides' using errcode = '22023';
  end if;
  -- Dédoublonnés (ordre de première apparition), puis bornés et vérifiés.
  select coalesce(jsonb_agg(to_jsonb(x.code) order by x.i), '[]'::jsonb)
    into v_refus
    from (select r.code, min(r.i) as i
            from jsonb_array_elements_text(v_refus) with ordinality r(code, i)
           group by r.code) x;
  if jsonb_array_length(v_refus) > 50 then
    raise exception 'Trop de refus (50 au plus)' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements_text(v_refus) r(code)
              where not exists (select 1 from public.facturation_ref_imputations ri
                                 where ri.code_analytique = r.code)) then
    raise exception 'Refus invalides' using errcode = '22023';
  end if;

  if v_montants is not null and (
       jsonb_typeof(v_montants) <> 'object'
       or exists (select 1 from jsonb_each(v_montants) e
                   where jsonb_typeof(e.value) <> 'number')) then
    raise exception 'Montants invalides' using errcode = '22023';
  end if;

  -- Journal (bornes des deltas comprises), émetteur → codes, dictionnaire :
  -- le journal décide toujours de l'idempotence. PAS de produit cartésien.
  if not private.facturation_learn_journal(
       p_hash, p_issuer, p_display, p_codes, p_deltas, p_comptes, p_method) then
    return false;                       -- déjà appris (ou hash invalide) : rien de plus
  end if;

  update public.facturation_learned_docs
     set lignes = v_lignes,
         refus = v_refus,
         montants = v_montants
   where hash = p_hash;

  -- Nuage global : mêmes apports que par émetteur, émetteur connu ou non.
  insert into public.facturation_wordpool (code, token, count)
  select a.code, a.token, a.n
    from private.facturation_apports_global(v_codes, p_deltas, v_lignes) a
  on conflict (code, token)
  do update set count = facturation_wordpool.count + excluded.count,
                updated_at = now();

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

  -- 1. Nuage global : ses apports (même définition qu'à l'apprentissage :
  --    produit cartésien pour l'ancien chemin, apports à la ligne sinon).
  update public.facturation_wordpool w
     set count = greatest(0, w.count - a.n),
         updated_at = now()
    from private.facturation_apports_global(d.codes, d.deltas, d.lignes) a
   where w.code = a.code and w.token = a.token;
  delete from public.facturation_wordpool where count <= 0;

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
  v_global integer;
  v_retires integer;
  v_compte_avant bigint;
  v_compte_apres bigint;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  -- Aucun apprentissage ni oubli pendant la reconstruction (ils attendent).
  lock table public.facturation_learned_docs,
             public.facturation_wordpool,
             public.facturation_wordpool_emetteur,
             public.facturation_refus
    in share row exclusive mode;

  -- Toutes les factures de l'ancien chemin entrent dans la règle des apports :
  -- un code sans ligne → la facture à moitié ; plusieurs codes → aucun mot.
  update public.facturation_learned_docs
     set lignes = '[]'::jsonb
   where lignes is null;
  get diagnostics v_marquees = row_count;

  -- Nuage global : comparé au nouveau AVANT d'être remplacé (résumé).
  with nouveau as (
    select distinct a.code, a.token
      from public.facturation_learned_docs d
           cross join lateral private.facturation_apports_global(d.codes, d.deltas, d.lignes) a
  )
  select coalesce(sum(w.count), 0), count(*) filter (where n.code is null)
    into v_compte_avant, v_retires
    from public.facturation_wordpool w
    left join nouveau n on n.code = w.code and n.token = w.token;

  delete from public.facturation_wordpool where true;
  insert into public.facturation_wordpool (code, token, count)
  select a.code, a.token, sum(a.n)::int
    from public.facturation_learned_docs d
         cross join lateral private.facturation_apports_global(d.codes, d.deltas, d.lignes) a
   group by a.code, a.token;
  get diagnostics v_global = row_count;
  select coalesce(sum(count), 0) into v_compte_apres from public.facturation_wordpool;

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

  -- Utilisée : la facture apporte au moins un mot (au nuage global, donc aussi
  -- à son émetteur s'il est valide). Laissée de côté : plusieurs imputations
  -- sans ligne claire, ou aucun mot.
  select count(*) filter (where exists (
           select 1 from private.facturation_apports_global(d.codes, d.deltas, d.lignes))),
         count(*) filter (where not exists (
           select 1 from private.facturation_apports_global(d.codes, d.deltas, d.lignes)))
    into v_utilisees, v_ignorees
    from public.facturation_learned_docs d;

  return jsonb_build_object(
    'factures_utilisees', v_utilisees,
    'factures_ignorees', v_ignorees,
    'factures_reprises', v_marquees,
    'lignes_nuages', v_mots,
    'lignes_refus', v_refus,
    'lignes_global', v_global,
    'global_retires', v_retires,
    'global_compte_avant', v_compte_avant,
    'global_compte_apres', v_compte_apres
  );
end;
$function$;
