-- ÉCHÉANCE LUE SUR LA PAGE (2026-12-18, demande utilisateur : « les PDF
-- construits sans XML… tu ne sais pas me renseigner les dates d'émission et
-- d'échéance alors qu'elles sont là »). Ajout seul.
--
-- L'échéance est désormais une case (facultative) de l'en-tête de la facture :
-- lue dans le XML quand il y en a un, sinon sur la page, toujours corrigeable.
-- `facturation_version_echeance(hash, date)` (gestion) la pose sur la DERNIÈRE
-- version, APRÈS `facturation_noter_xml` (qui y recopie celle du XML) : la
-- valeur de l'en-tête fait foi. `null` efface.

create or replace function private.facturation_version_echeance(
  p_hash text,
  p_echeance date
)
  returns integer
  language plpgsql
  security definer
  set search_path to ''
as $function$
declare
  v_id bigint;
  v_version integer;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  select id, version into v_id, v_version
    from public.facturation_versions
   where hash = p_hash
   order by version desc
   limit 1
   for update;
  if not found then
    return null; -- jamais apprise : rien à compléter
  end if;
  update public.facturation_versions
     set date_echeance = p_echeance
   where id = v_id;
  return v_version;
end;
$function$;

create or replace function public.facturation_version_echeance(
  p_hash text,
  p_echeance date
)
  returns integer
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_version_echeance(p_hash, p_echeance) $$;

revoke all on function private.facturation_version_echeance(text, date) from public, anon;
revoke all on function public.facturation_version_echeance(text, date) from public, anon;
grant execute on function private.facturation_version_echeance(text, date) to authenticated, service_role;
grant execute on function public.facturation_version_echeance(text, date) to authenticated, service_role;
