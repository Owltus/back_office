-- 2026-12-09 — Facturation : apprendre l'imputation à la LIGNE et par ÉMETTEUR
-- (plan `plan/facturation-apprentissage-par-ligne-2026-12-09/`, étape 4).
--
-- Migration d'AJOUT seulement : l'ancien modèle (nuages globaux
-- `facturation_wordpool`, `facturation_learn_document`) reste intact pour
-- comparer. Aucune donnée écrite.
--
-- 1. Journal `facturation_learned_docs` : `lignes` (liste
--    `{code, montant, mots: {token: n}, claire, provenance}`) et `refus` (liste
--    de codes proposés puis retirés). Nullables : `lignes is null` = facture
--    apprise par l'ANCIEN chemin ; elle n'a rien apporté aux deux tables
--    ci-dessous, et `forget` ne leur retire donc rien (symétrie).
-- 2. `facturation_wordpool_emetteur(issuer, code, token, count)` : nuage de
--    mots PAR ÉMETTEUR et par imputation.
-- 3. `facturation_refus(issuer, code, count)` : compteur des refus.
-- 4. `facturation_learn_document_v2` : `facturation_learn_document` (inchangée,
--    appelée telle quelle : le journal décide toujours de l'idempotence) PUIS,
--    seulement si l'entrée est nouvelle, dans la même transaction : lignes,
--    refus et montants au journal, puis les apports aux deux tables.
--
--    APPORTS d'une facture (UNE règle, recopiée à l'identique dans `forget`) :
--    - émetteur valide seulement (au moins 4 caractères, même règle que
--      `facturation_issuer_learn`), facture apprise par v2 (`lignes` non nul) ;
--    - mots d'une ligne CLAIRE (`claire = true`) dont le code est une des
--      imputations de la facture → (émetteur, code de la ligne, mot, n) ;
--    - aucune ligne claire et UN seul code (scan, montant tapé : D3) → les mots
--      de la facture entière pour ce code, poids réduit : ceil(n / 2) ;
--    - refus : +1 par code refusé distinct qui n'est pas une imputation retenue.
--    Les lignes non claires, ou d'un code absent de la facture, restent au
--    journal sans rien apprendre.
-- 5. Symétrie : `forget` retire ces apports ; `corriger` garde montants, lignes
--    et refus (règle en tête de la fonction) ; `emetteurs_regrouper`,
--    `issuer_merge`, `issuer_rename` additionnent les comptes sous la cible et
--    déplacent le journal ; `issuer_delete` efface les deux tables.
--
-- Gardes : gestion de la page facturation, AVANT toute validation d'argument.
-- Relais `security invoker` de même signature dans public.

-- ----------------------------------------------------------------- journal ---
alter table public.facturation_learned_docs
  add column if not exists lignes jsonb
  constraint facturation_learned_docs_lignes_tableau
    check (lignes is null or jsonb_typeof(lignes) = 'array');

alter table public.facturation_learned_docs
  add column if not exists refus jsonb
  constraint facturation_learned_docs_refus_tableau
    check (refus is null or jsonb_typeof(refus) = 'array');

-- ------------------------------------------------------ nuages par émetteur ---
create table if not exists public.facturation_wordpool_emetteur (
  issuer text not null,
  code text not null,
  token text not null,
  count integer not null default 0
    constraint facturation_wordpool_emetteur_count_positif check (count >= 0),
  updated_at timestamptz not null default now(),
  constraint facturation_wordpool_emetteur_pkey primary key (issuer, code, token)
);
-- Lectures `.in('issuer', …)` : servies par la clé primaire (issuer en tête).

alter table public.facturation_wordpool_emetteur enable row level security;
create policy "wordpool_emetteur read (page:facturation)"
  on public.facturation_wordpool_emetteur for select to authenticated
  using ((( select private.page_level_rank(private.get_page_level('facturation'::text)) as page_level_rank) >= 1));

-- ------------------------------------------------------------------- refus ---
create table if not exists public.facturation_refus (
  issuer text not null,
  code text not null,
  count integer not null default 0
    constraint facturation_refus_count_positif check (count >= 0),
  updated_at timestamptz not null default now(),
  constraint facturation_refus_pkey primary key (issuer, code)
);

alter table public.facturation_refus enable row level security;
create policy "refus read (page:facturation)"
  on public.facturation_refus for select to authenticated
  using ((( select private.page_level_rank(private.get_page_level('facturation'::text)) as page_level_rank) >= 1));

-- Mêmes privilèges que les autres tables facturation : aucune écriture ne passe
-- (aucune policy d'écriture), anon n'a rien.
revoke all on table public.facturation_wordpool_emetteur from public, anon;
revoke all on table public.facturation_refus from public, anon;
grant select, insert, update, delete on table public.facturation_wordpool_emetteur to authenticated;
grant select, insert, update, delete on table public.facturation_refus to authenticated;
grant all on table public.facturation_wordpool_emetteur to service_role;
grant all on table public.facturation_refus to service_role;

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

  -- Apports au nuage de l'émetteur (règle en tête de la migration).
  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select v_issuer, a.code, a.token, sum(a.n)::int
    from (
      select l.v ->> 'code' as code, m.key as token, (m.value)::numeric as n
        from jsonb_array_elements(v_lignes) l(v),
             jsonb_each(coalesce(l.v -> 'mots', '{}'::jsonb)) m
       where (l.v ->> 'claire')::boolean is true
         and (l.v ->> 'code') = any (v_codes)
      union all
      select v_codes[1], d.key, ceil((d.value)::numeric / 2)
        from jsonb_each_text(coalesce(p_deltas, '{}'::jsonb)) d
       where cardinality(v_codes) = 1
         and not exists (
           select 1 from jsonb_array_elements(v_lignes) l(v)
            where (l.v ->> 'claire')::boolean is true
              and (l.v ->> 'code') = any (v_codes))
    ) a
   where a.n > 0
   group by a.code, a.token
  on conflict (issuer, code, token)
  do update set count = facturation_wordpool_emetteur.count + excluded.count,
                updated_at = now();

  insert into public.facturation_refus (issuer, code, count)
  select distinct v_issuer, r.code, 1
    from jsonb_array_elements_text(v_refus) r(code)
   where r.code <> all (v_codes)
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

  -- 4. Apports de `facturation_learn_document_v2` (même règle, recopiée) : seulement
  --    pour une facture apprise par v2 (`lignes` non nul) et un émetteur valide.
  if d.lignes is not null and char_length(coalesce(d.issuer, '')) >= 4 then
    update public.facturation_wordpool_emetteur w
       set count = greatest(0, w.count - a.n),
           updated_at = now()
      from (
        select x.code, x.token, sum(x.n)::int as n
          from (
            select l.v ->> 'code' as code, m.key as token, (m.value)::numeric as n
              from jsonb_array_elements(d.lignes) l(v),
                   jsonb_each(coalesce(l.v -> 'mots', '{}'::jsonb)) m
             where (l.v ->> 'claire')::boolean is true
               and (l.v ->> 'code') = any (d.codes)
            union all
            select d.codes[1], k.key, ceil((k.value)::numeric / 2)
              from jsonb_each_text(d.deltas) k
             where cardinality(d.codes) = 1
               and not exists (
                 select 1 from jsonb_array_elements(d.lignes) l(v)
                  where (l.v ->> 'claire')::boolean is true
                    and (l.v ->> 'code') = any (d.codes))
          ) x
         where x.n > 0
         group by x.code, x.token
      ) a
     where w.issuer = d.issuer and w.code = a.code and w.token = a.token;
    delete from public.facturation_wordpool_emetteur
     where issuer = d.issuer and count <= 0;

    update public.facturation_refus f
       set count = greatest(0, f.count - 1),
           updated_at = now()
      from (select distinct r.code
              from jsonb_array_elements_text(coalesce(d.refus, '[]'::jsonb)) r(code)
             where r.code <> all (d.codes)) a
     where f.issuer = d.issuer and f.code = a.code;
    delete from public.facturation_refus
     where issuer = d.issuer and count <= 0;
  end if;

  -- 5. Retirer l'entrée du journal.
  delete from public.facturation_learned_docs where hash = p_hash;
end;
$function$;

-- ------------------------------------------------------------------ corriger ---
-- RÈGLE (la plus simple qui ne perde rien) :
-- - montants, lignes et refus sont GARDÉS au journal ;
-- - remplacement UN pour UN (exactement un code retiré ET un code ajouté) : les
--   lignes et le montant de l'ancien code passent au nouveau ;
-- - sinon les lignes restent telles quelles au journal ; celles dont le code
--   n'est plus une imputation de la facture n'apprennent plus rien (règle des
--   apports), sans être effacées ;
-- - les montants d'un code qui n'est plus une imputation sont retirés (ils
--   s'afficheraient à tort dans l'historique) ;
-- - une facture apprise par l'ANCIEN chemin (`lignes` nul) est réapprise par
--   l'ancien chemin : elle n'apporte rien de plus aux nuages par émetteur.
create or replace function private.facturation_learned_docs_corriger(
  p_hash text,
  p_issuer text,
  p_display text,
  p_codes text[],
  p_comptes jsonb
) returns void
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
    if v_montants is not null and v_montants ? v_retire[1] then
      v_montants := (v_montants - v_retire[1])
                    || jsonb_build_object(v_ajoute[1], v_montants -> v_retire[1]);
    end if;
  end if;
  if v_montants is not null then
    select nullif(coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb), '{}'::jsonb)
      into v_montants
      from jsonb_each(v_montants) e
     where e.key = any (p_codes);
  end if;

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
      v_lignes, d.refus, v_montants
    );
  end if;

  -- Elle garde sa date et son nom de fichier.
  update public.facturation_learned_docs
     set created_at = d.created_at,
         nom_fichier = d.nom_fichier
   where hash = p_hash;
end;
$function$;

-- --------------------------------------------------------------- regrouper ---
create or replace function private.facturation_emetteurs_regrouper(
  p_source text,
  p_cible text
) returns void
  language plpgsql
  security definer
  set search_path to 'public'
as $$
declare
  n_source integer;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if coalesce(p_source, '') = '' or coalesce(p_cible, '') = ''
     or p_source = p_cible then
    raise exception 'Deux émetteurs différents sont nécessaires'
      using errcode = '22023';
  end if;

  -- Verrou sur les deux fiches, dans un ordre fixe (pas d'interblocage).
  perform 1 from facturation_issuers
   where name in (p_source, p_cible)
   order by name
   for update;

  select count into n_source from facturation_issuers where name = p_source;
  if not found then
    raise exception 'Émetteur introuvable' using errcode = 'P0002';
  end if;
  if not exists (select 1 from facturation_issuers where name = p_cible) then
    raise exception 'Émetteur introuvable' using errcode = 'P0002';
  end if;

  update facturation_learned_docs set issuer = p_cible where issuer = p_source;

  insert into facturation_issuer_codes (issuer, code, count, updated_at)
  select p_cible, code, count, now()
    from facturation_issuer_codes
   where issuer = p_source
  on conflict (issuer, code) do update
    set count = facturation_issuer_codes.count + excluded.count,
        updated_at = now();
  delete from facturation_issuer_codes where issuer = p_source;

  insert into facturation_issuer_denylist (issuer, code)
  select p_cible, code from facturation_issuer_denylist where issuer = p_source
  on conflict (issuer, code) do nothing;
  delete from facturation_issuer_denylist where issuer = p_source;

  insert into facturation_wordpool_emetteur (issuer, code, token, count, updated_at)
  select p_cible, code, token, count, now()
    from facturation_wordpool_emetteur
   where issuer = p_source
  on conflict (issuer, code, token) do update
    set count = facturation_wordpool_emetteur.count + excluded.count,
        updated_at = now();
  delete from facturation_wordpool_emetteur where issuer = p_source;

  insert into facturation_refus (issuer, code, count, updated_at)
  select p_cible, code, count, now()
    from facturation_refus
   where issuer = p_source
  on conflict (issuer, code) do update
    set count = facturation_refus.count + excluded.count,
        updated_at = now();
  delete from facturation_refus where issuer = p_source;

  update facturation_issuers
     set count = count + n_source, updated_at = now()
   where name = p_cible;
  delete from facturation_issuers where name = p_source;
end;
$$;

-- ------------------------------------------------- fusionner / renommer ---
-- Le journal suit désormais l'émetteur (comme `emetteurs_regrouper`) : sans
-- cela, oublier une facture après une fusion ne retirait rien sous la cible.
create or replace function private.facturation_issuer_merge(p_from_name text, p_to_name text, p_display text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  update public.facturation_issuers t
     set count   = t.count + coalesce(f.count, 0),
         display = coalesce(p_display, t.display),
         updated_at = now()
  from public.facturation_issuers f
  where t.name = p_to_name and f.name = p_from_name;

  delete from public.facturation_issuers where name = p_from_name;

  -- Propager la co-occurrence émetteur→codes (si la table est déployée).
  if to_regclass('public.facturation_issuer_codes') is not null then
    insert into public.facturation_issuer_codes (issuer, code, count)
    select p_to_name, code, count
    from public.facturation_issuer_codes where issuer = p_from_name
    on conflict (issuer, code)
    do update set count = facturation_issuer_codes.count + excluded.count,
                  updated_at = now();
    delete from public.facturation_issuer_codes where issuer = p_from_name;
  end if;

  -- Propager la denylist émetteur↔code (si la table est déployée).
  if to_regclass('public.facturation_issuer_denylist') is not null then
    insert into public.facturation_issuer_denylist (issuer, code)
    select p_to_name, code
    from public.facturation_issuer_denylist where issuer = p_from_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_issuer_denylist where issuer = p_from_name;
  end if;

  -- Nuages par émetteur et refus : comptes additionnés sous la cible.
  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select p_to_name, code, token, count
  from public.facturation_wordpool_emetteur where issuer = p_from_name
  on conflict (issuer, code, token)
  do update set count = facturation_wordpool_emetteur.count + excluded.count,
                updated_at = now();
  delete from public.facturation_wordpool_emetteur where issuer = p_from_name;

  insert into public.facturation_refus (issuer, code, count)
  select p_to_name, code, count
  from public.facturation_refus where issuer = p_from_name
  on conflict (issuer, code)
  do update set count = facturation_refus.count + excluded.count,
                updated_at = now();
  delete from public.facturation_refus where issuer = p_from_name;

  update public.facturation_learned_docs set issuer = p_to_name
   where issuer = p_from_name;
end;
$function$;

create or replace function private.facturation_issuer_rename(p_old_name text, p_new_name text, p_display text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  insert into public.facturation_issuers (name, display, count)
  select p_new_name, p_display, coalesce(count, 0)
  from public.facturation_issuers where name = p_old_name
  on conflict (name)
  do update set count   = facturation_issuers.count + excluded.count,
                display = excluded.display,
                updated_at = now();

  delete from public.facturation_issuers where name = p_old_name;

  -- Propager la co-occurrence émetteur→codes (si la table est déployée).
  if to_regclass('public.facturation_issuer_codes') is not null then
    insert into public.facturation_issuer_codes (issuer, code, count)
    select p_new_name, code, count
    from public.facturation_issuer_codes where issuer = p_old_name
    on conflict (issuer, code)
    do update set count = facturation_issuer_codes.count + excluded.count,
                  updated_at = now();
    delete from public.facturation_issuer_codes where issuer = p_old_name;
  end if;

  -- Propager la denylist émetteur↔code (si la table est déployée).
  if to_regclass('public.facturation_issuer_denylist') is not null then
    insert into public.facturation_issuer_denylist (issuer, code)
    select p_new_name, code
    from public.facturation_issuer_denylist where issuer = p_old_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_issuer_denylist where issuer = p_old_name;
  end if;

  -- Nuages par émetteur et refus : comptes additionnés sous le nouveau nom.
  insert into public.facturation_wordpool_emetteur (issuer, code, token, count)
  select p_new_name, code, token, count
  from public.facturation_wordpool_emetteur where issuer = p_old_name
  on conflict (issuer, code, token)
  do update set count = facturation_wordpool_emetteur.count + excluded.count,
                updated_at = now();
  delete from public.facturation_wordpool_emetteur where issuer = p_old_name;

  insert into public.facturation_refus (issuer, code, count)
  select p_new_name, code, count
  from public.facturation_refus where issuer = p_old_name
  on conflict (issuer, code)
  do update set count = facturation_refus.count + excluded.count,
                updated_at = now();
  delete from public.facturation_refus where issuer = p_old_name;

  update public.facturation_learned_docs set issuer = p_new_name
   where issuer = p_old_name;
end;
$function$;

-- ---------------------------------------------------------------- supprimer ---
create or replace function private.facturation_issuer_delete(p_name text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  delete from public.facturation_issuers where name = p_name;

  -- Oublier aussi la co-occurrence émetteur→codes (si la table est déployée).
  if to_regclass('public.facturation_issuer_codes') is not null then
    delete from public.facturation_issuer_codes where issuer = p_name;
  end if;

  -- Oublier aussi la denylist émetteur↔code (si la table est déployée).
  if to_regclass('public.facturation_issuer_denylist') is not null then
    delete from public.facturation_issuer_denylist where issuer = p_name;
  end if;

  -- Oublier aussi les nuages par émetteur et les refus.
  delete from public.facturation_wordpool_emetteur where issuer = p_name;
  delete from public.facturation_refus where issuer = p_name;
end;
$function$;

-- ------------------------------------------------------------------- relais ---
create or replace function public.facturation_learn_document_v2(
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
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_learn_document_v2(p_hash, p_issuer, p_display, p_codes, p_deltas, p_comptes, p_method, p_lignes, p_refus, p_montants) $$;

revoke all on function private.facturation_learn_document_v2(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.facturation_learn_document_v2(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function private.facturation_learn_document_v2(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.facturation_learn_document_v2(text, text, text, text[], jsonb, jsonb, text, jsonb, jsonb, jsonb) to authenticated, service_role;
