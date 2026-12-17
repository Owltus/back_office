-- EN-TÊTE D'UNE FACTURE (2026-12-17, demande utilisateur : « le numéro de
-- facture, la date d'émission, la somme hors taxe totale et la somme toute taxe
-- comprise », lus dans le XML de la facture électronique ou saisis à la main).
--
-- Gardé sur chaque VERSION (`facturation_versions`) : un passage au tampon a
-- son en-tête, la dernière version fait foi. Ajout seul : quatre colonnes et
-- une fonction. Les versions d'avant ce jour n'ont pas d'en-tête.
--
-- `facturation_version_entete(hash, …)` (gestion) pose l'en-tête sur la
-- DERNIÈRE version de la facture, juste après `facturation_version_pdf`.

alter table public.facturation_versions
  add column numero text check (numero is null or length(numero) between 1 and 80),
  add column date_facture date,
  add column total_ht numeric(14, 2),
  add column total_ttc numeric(14, 2),
  add column entete_xml boolean not null default false;

create or replace function private.facturation_version_entete(
  p_hash text,
  p_numero text,
  p_date date,
  p_ht numeric,
  p_ttc numeric,
  p_xml boolean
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
  if nullif(btrim(coalesce(p_numero, '')), '') is null
     or p_date is null or p_ht is null or p_ttc is null then
    raise exception 'En-tête incomplet' using errcode = '22023';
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
     set numero = btrim(p_numero),
         date_facture = p_date,
         total_ht = round(p_ht, 2),
         total_ttc = round(p_ttc, 2),
         entete_xml = coalesce(p_xml, false)
   where id = v_id;
  return v_version;
end;
$function$;

create or replace function public.facturation_version_entete(
  p_hash text,
  p_numero text,
  p_date date,
  p_ht numeric,
  p_ttc numeric,
  p_xml boolean
)
  returns integer
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_version_entete(p_hash, p_numero, p_date, p_ht, p_ttc, p_xml) $$;

revoke all on function private.facturation_version_entete(text, text, date, numeric, numeric, boolean) from public, anon;
revoke all on function public.facturation_version_entete(text, text, date, numeric, numeric, boolean) from public, anon;
grant execute on function private.facturation_version_entete(text, text, date, numeric, numeric, boolean) to authenticated, service_role;
grant execute on function public.facturation_version_entete(text, text, date, numeric, numeric, boolean) to authenticated, service_role;
