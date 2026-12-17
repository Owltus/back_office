-- DONNÉES DES FACTURES ÉLECTRONIQUES (2026-12-17, demande utilisateur :
-- « extrais un maximum de données organisées et range-les dans la base ; on les
-- utilisera plus tard s'il y a besoin »).
--
-- Une ligne par facture (empreinte du document) : le XML Factur-X tel qu'il
-- est joint au PDF (pièces jointes en base64 vidées par l'app) et sa forme
-- rangée (`donnees`, `src/lib/facturation/facturXDonnees.ts`, `version` dans
-- le JSON). Remplacée au tampon suivant de la même facture. Rien ne la lit
-- encore : c'est une réserve.
--
-- Lecture : la GESTION de la facturation seule (le XML porte des coordonnées
-- bancaires et des contacts). Écriture : `facturation_noter_xml` (gestion),
-- seulement pour une facture déjà passée au tampon. Ajout seul.

create table public.facturation_xml (
  hash text primary key,
  donnees jsonb not null check (jsonb_typeof(donnees) = 'object'),
  xml text not null check (length(xml) between 1 and 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null
);
create index facturation_xml_updated_by_idx on public.facturation_xml (updated_by);

alter table public.facturation_xml enable row level security;
revoke all on public.facturation_xml from public, anon, authenticated;
grant select on public.facturation_xml to authenticated;
grant all on public.facturation_xml to service_role;
create policy "xml read (page:facturation gestion)" on public.facturation_xml
  for select to authenticated
  using ((select private.get_page_level('facturation')) = 'gestion');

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
  return true;
end;
$function$;

create or replace function public.facturation_noter_xml(
  p_hash text,
  p_donnees jsonb,
  p_xml text
)
  returns boolean
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_noter_xml(p_hash, p_donnees, p_xml) $$;

revoke all on function private.facturation_noter_xml(text, jsonb, text) from public, anon;
revoke all on function public.facturation_noter_xml(text, jsonb, text) from public, anon;
grant execute on function private.facturation_noter_xml(text, jsonb, text) to authenticated, service_role;
grant execute on function public.facturation_noter_xml(text, jsonb, text) to authenticated, service_role;
