-- 2026-12-13 — Facturation : vider les MOTS de factures déjà apprises (plan
-- `plan/facturation-mots-pertinents-2026-12-13/`, étape 5). Migration d'AJOUT :
-- une fonction de GESTE, rien n'est effacé par la migration elle-même.
--
-- Les factures d'un fournisseur de la liste livrée (Expedia, Booking…) portent des
-- noms de clients. L'app n'en apprend plus les mots ; cette fonction vide ceux déjà
-- retenus. DÉFINITIF : les mots quittent le journal (`deltas`, `lignes[].mots`) et
-- les deux nuages, par la même définition des apports que l'oubli (retrait EXACT).
-- Gardés : émetteur, imputations, comptes, montants (donc les dépenses), refus,
-- date, nom du fichier, et chaque ligne (code, montant, `claire`, provenance).
-- `deltas` est vidé AVEC les lignes : sinon, sans ligne claire, la règle des
-- apports réapprendrait la facture entière.
-- Factures visées : celles de `p_hashes`, et toutes celles des émetteurs
-- `p_issuers`. Rend le nombre de factures qui avaient encore des mots.
create or replace function private.facturation_vider_mots(p_hashes text[], p_issuers text[])
  returns integer
  language plpgsql
  security definer
  set search_path to 'public'
as $$
declare
  d record;
  v_n integer := 0;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;

  for d in
    select hash, issuer, codes, deltas, lignes
      from public.facturation_learned_docs
     where (hash = any (coalesce(p_hashes, '{}')) or issuer = any (coalesce(p_issuers, '{}')))
       and (coalesce(deltas, '{}'::jsonb) <> '{}'::jsonb
            or exists (select 1 from jsonb_array_elements(coalesce(lignes, '[]'::jsonb)) l(v)
                        where coalesce(l.v -> 'mots', '{}'::jsonb) <> '{}'::jsonb))
     order by hash
       for update
  loop
    update public.facturation_wordpool w
       set count = greatest(0, w.count - a.n), updated_at = now()
      from private.facturation_apports_global(d.codes, d.deltas, d.lignes) a
     where w.code = a.code and w.token = a.token;

    if d.lignes is not null and char_length(coalesce(d.issuer, '')) >= 4 then
      update public.facturation_wordpool_emetteur w
         set count = greatest(0, w.count - a.n), updated_at = now()
        from private.facturation_apports_emetteur(d.codes, d.deltas, d.lignes) a
       where w.issuer = d.issuer and w.code = a.code and w.token = a.token;
    end if;

    update public.facturation_learned_docs j
       set deltas = '{}'::jsonb,
           lignes = case when d.lignes is null then null else
             (select coalesce(jsonb_agg(l.v || '{"mots": {}}'::jsonb order by l.i), '[]'::jsonb)
                from jsonb_array_elements(d.lignes) with ordinality l(v, i)) end
     where j.hash = d.hash;
    v_n := v_n + 1;
  end loop;

  delete from public.facturation_wordpool where count <= 0;
  delete from public.facturation_wordpool_emetteur where count <= 0;
  return v_n;
end;
$$;

create or replace function public.facturation_vider_mots(p_hashes text[], p_issuers text[])
  returns integer
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_vider_mots(p_hashes, p_issuers) $$;

revoke all on function private.facturation_vider_mots(text[], text[]) from public, anon;
revoke all on function public.facturation_vider_mots(text[], text[]) from public, anon;
grant execute on function private.facturation_vider_mots(text[], text[]) to authenticated, service_role;
grant execute on function public.facturation_vider_mots(text[], text[]) to authenticated, service_role;
