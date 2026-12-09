-- 2026-12-09 — Facturation : gardes de l'apprentissage par émetteur (relecture
-- adverse des migrations 20261209100000 et 20261209110000).
--
-- Migration d'AJOUT : corps de fonctions redéfinis sous le même nom et la même
-- signature (relais `public` inchangés). Aucune donnée écrite.
--
-- 1. SUPPRIMER UN ÉMETTEUR DÉTACHE SES FACTURES DU JOURNAL (`issuer = null`).
--    Avant, `issuer_delete` vidait les tables mais laissait le nom au journal :
--    une reconstruction ressuscitait l'émetteur supprimé, et oublier plus tard
--    une facture d'avant la suppression soustrayait des comptes d'une facture
--    apprise ensuite sous le même nom (nuages par émetteur ET ancien modèle :
--    `facturation_issuer_codes`, `facturation_issuers`), masqué par
--    `greatest(0, …)`. CHOIX : la facture reste au journal (historique, montants,
--    oubli des mots globaux `facturation_wordpool` toujours exact), sans
--    émetteur. `forget` ne soustrait rien par émetteur quand `issuer` est nul
--    (étapes 2 et 3 : `issuer is not null` ; étape 4 : au moins 4 caractères),
--    la reconstruction l'ignore (au moins 4 caractères) : symétrie gardée,
--    puisque la suppression a déjà tout retiré par émetteur.
-- 2. RENOMMER / FUSIONNER vers un nom de moins de 4 caractères : refusé (22023).
--    Même règle que l'apprentissage (`facturation_issuer_learn`) : sous ce
--    seuil, `forget` et la reconstruction sautent l'émetteur, les comptes
--    déplacés resteraient orphelins.
-- 3. RENOMMER / FUSIONNER un émetteur vers lui-même : refusé (22023, même
--    message que `emetteurs_regrouper`). Avant, les comptes étaient doublés puis
--    la ligne supprimée : tout était perdu.
-- 4. BORNES DE VOLUME (22023, message clair) :
--    - `learn_document_v2` : au plus 500 lignes ; au plus 2 000 mots par ligne,
--      10 000 sur toutes les lignes ; un mot fait au plus 64 caractères (la
--      découpe du client garde 3 à 24) ; refus : chaînes, codes du référentiel
--      des imputations (`facturation_ref_imputations.code_analytique`, celui
--      que le client lit), au plus 50 codes distincts, gardés DÉDOUBLONNÉS au
--      journal (les apports comptaient déjà chaque code une fois) ;
--    - `learn_document` (ancien chemin, appelé aussi par v2) : deltas = un
--      objet d'au plus 2 000 mots de 64 caractères au plus, comptes ENTIERS de 0
--      à 1 000 000 (un compte fractionnaire faisait échouer l'oubli, qui le lit
--      en entier). Une entrée normale passe comme avant.
--    `corriger` réapprend avec les refus ENCORE au référentiel : un code retiré
--    du référentiel depuis ne bloque pas la correction d'une vieille facture.
-- 5. Correction qui n'est pas un remplacement UN pour UN : règle INCHANGÉE
--    (décision), écrite en tête de `corriger` (lignes gardées au journal, celles
--    d'un code retiré n'apprennent plus rien, montants des codes retirés ôtés).

-- --------------------------------------------- apprendre (ancien chemin) ---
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

  -- Incréments UNE seule fois, dans la même transaction, via les RPC existantes
  -- (mêmes corps que ceux que `forget` inverse → symétrie garantie).
  perform private.facturation_wordpool_learn(coalesce(p_codes, '{}'), v_deltas);
  if nullif(p_issuer, '') is not null then
    perform private.facturation_issuer_codes_learn(nullif(p_issuer, ''), coalesce(p_codes, '{}'));
    perform private.facturation_issuer_learn(nullif(p_issuer, ''), nullif(p_display, ''));
  end if;

  return true;                          -- nouvellement appris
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

  -- L'ancien apprentissage (bornes des deltas comprises) : le journal décide
  -- toujours de l'idempotence.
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

-- ------------------------------------------------------------------ corriger ---
-- RÈGLE (la plus simple qui ne perde rien) :
-- - montants, lignes et refus sont GARDÉS au journal ;
-- - remplacement UN pour UN (exactement un code retiré ET un code ajouté) : les
--   lignes et le montant de l'ancien code passent au nouveau ;
-- - sinon (deux pour deux, un pour deux, ajout seul, retrait seul…) les lignes
--   restent telles quelles au journal ; celles dont le code n'est plus une
--   imputation de la facture n'apprennent plus rien (règle des apports), sans
--   être effacées ; les montants d'un code qui n'est plus une imputation sont
--   retirés (ils s'afficheraient à tort dans l'historique). Décision : on ne
--   devine pas à quel nouveau code rattacher une ligne ou un montant ;
-- - les refus sont repris, sauf ceux dont le code a quitté le référentiel des
--   imputations depuis (sinon la réapprise serait refusée) ;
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

-- ------------------------------------------------- fusionner / renommer ---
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
  if char_length(coalesce(p_to_name, '')) < 4 then
    raise exception 'Nom d''émetteur trop court (4 caractères au moins)' using errcode = '22023';
  end if;
  if p_from_name is not distinct from p_to_name then
    raise exception 'Deux émetteurs différents sont nécessaires' using errcode = '22023';
  end if;

  update public.facturation_issuers t
     set count   = t.count + coalesce(f.count, 0),
         display = coalesce(p_display, t.display),
         updated_at = now()
  from public.facturation_issuers f
  where t.name = p_to_name and f.name = p_from_name;

  delete from public.facturation_issuers where name = p_from_name;

  if to_regclass('public.facturation_issuer_codes') is not null then
    insert into public.facturation_issuer_codes (issuer, code, count)
    select p_to_name, code, count
    from public.facturation_issuer_codes where issuer = p_from_name
    on conflict (issuer, code)
    do update set count = facturation_issuer_codes.count + excluded.count,
                  updated_at = now();
    delete from public.facturation_issuer_codes where issuer = p_from_name;
  end if;

  if to_regclass('public.facturation_issuer_denylist') is not null then
    insert into public.facturation_issuer_denylist (issuer, code)
    select p_to_name, code
    from public.facturation_issuer_denylist where issuer = p_from_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_issuer_denylist where issuer = p_from_name;
  end if;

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
  if char_length(coalesce(p_new_name, '')) < 4 then
    raise exception 'Nom d''émetteur trop court (4 caractères au moins)' using errcode = '22023';
  end if;
  if p_old_name is not distinct from p_new_name then
    raise exception 'Deux émetteurs différents sont nécessaires' using errcode = '22023';
  end if;

  insert into public.facturation_issuers (name, display, count)
  select p_new_name, p_display, coalesce(count, 0)
  from public.facturation_issuers where name = p_old_name
  on conflict (name)
  do update set count   = facturation_issuers.count + excluded.count,
                display = excluded.display,
                updated_at = now();

  delete from public.facturation_issuers where name = p_old_name;

  if to_regclass('public.facturation_issuer_codes') is not null then
    insert into public.facturation_issuer_codes (issuer, code, count)
    select p_new_name, code, count
    from public.facturation_issuer_codes where issuer = p_old_name
    on conflict (issuer, code)
    do update set count = facturation_issuer_codes.count + excluded.count,
                  updated_at = now();
    delete from public.facturation_issuer_codes where issuer = p_old_name;
  end if;

  if to_regclass('public.facturation_issuer_denylist') is not null then
    insert into public.facturation_issuer_denylist (issuer, code)
    select p_new_name, code
    from public.facturation_issuer_denylist where issuer = p_old_name
    on conflict (issuer, code) do nothing;
    delete from public.facturation_issuer_denylist where issuer = p_old_name;
  end if;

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
-- Tout ce que l'émetteur a appris est effacé, et ses factures sont DÉTACHÉES du
-- journal (`issuer = null`, voir le point 1 en tête) : ni la reconstruction ni
-- un oubli ultérieur ne le font revivre ou ne touchent un émetteur recréé sous
-- le même nom.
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

  if to_regclass('public.facturation_issuer_codes') is not null then
    delete from public.facturation_issuer_codes where issuer = p_name;
  end if;

  if to_regclass('public.facturation_issuer_denylist') is not null then
    delete from public.facturation_issuer_denylist where issuer = p_name;
  end if;

  delete from public.facturation_wordpool_emetteur where issuer = p_name;
  delete from public.facturation_refus where issuer = p_name;

  update public.facturation_learned_docs set issuer = null where issuer = p_name;
end;
$function$;
