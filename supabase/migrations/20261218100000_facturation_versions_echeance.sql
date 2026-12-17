-- ÉCHÉANCE D'UNE FACTURE DANS L'HISTORIQUE (2026-12-18, demande utilisateur :
-- « date d'échéance » à droite de la date de la facture dans une carte
-- dépliée). Ajout seul.
--
-- L'échéance est lue dans le XML de la facture électronique et gardée avec
-- ses données (`facturation_xml`, lecture gestion seule). Elle est recopiée
-- ici sur la DERNIÈRE version, lisible par qui lit l'historique, par
-- `facturation_noter_xml` (corps remplacé, même signature).

alter table public.facturation_versions add column date_echeance date;

create or replace function private.facturation_noter_xml(
  p_hash text,
  p_donnees jsonb,
  p_xml text
)
  returns boolean
  language plpgsql
  security definer
  set search_path to ''
as $function$
declare
  v_echeance text := p_donnees #>> '{paiement,echeance}';
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if p_donnees is null or jsonb_typeof(p_donnees) <> 'object'
     or p_xml is null or length(p_xml) not between 1 and 2000000 then
    raise exception 'Données invalides' using errcode = '22023';
  end if;
  if not exists (select 1 from public.facturation_versions where hash = p_hash) then
    return false; -- jamais passée au tampon : rien à garder
  end if;
  insert into public.facturation_xml (hash, donnees, xml)
  values (p_hash, p_donnees, p_xml)
  on conflict (hash) do update
     set donnees = excluded.donnees,
         xml = excluded.xml,
         updated_at = now(),
         updated_by = auth.uid();
  -- L'échéance sur la dernière version (une date lisible, sinon rien).
  update public.facturation_versions v
     set date_echeance = case
           when v_echeance ~ '^\d{4}-\d{2}-\d{2}$' then v_echeance::date
         end
   where v.hash = p_hash
     and v.version = (select max(version) from public.facturation_versions
                       where hash = p_hash);
  return true;
end;
$function$;
