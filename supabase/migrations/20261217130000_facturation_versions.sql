-- VERSIONS D'UNE FACTURE (2026-12-17, demande utilisateur : « un seul
-- apprentissage, mais ne pas oublier les autres versions de cette facture qui
-- ont été passées »).
--
-- Une facture n'a qu'UN apprentissage (`facturation_learned_docs`, une ligne
-- par empreinte), celui de son dernier tampon. Chaque passage est en plus
-- GARDÉ ici, dans l'ordre : version 1, 2, 3… avec ses imputations, ses
-- montants, sa date, qui l'a tamponnée et l'empreinte (octets) du PDF tamponné
-- produit. Rien n'est jamais retiré : oublier l'apprentissage, le corriger ou le
-- remplacer laisse les versions passées.
--
-- Écriture :
--  - une version par APPRENTISSAGE, posée par un trigger différé sur le
--    journal : apprendre, corriger (`facturation_reapprendre_document`) ou
--    corriger depuis l'historique écrivent une ligne du journal ; à la fin de la
--    transaction, son état FINAL devient une version (`nature` apprentissage) ;
--  - `facturation_version_pdf(hash, empreinte)` : l'empreinte du PDF tamponné,
--    posée sur la dernière version ; un PDF retamponné sans nouvel apprentissage
--    (doublon tamponné tel quel) devient une version `copie` du même état.
-- Lecture : la gestion… et quiconque lit le journal (même règle).
--
-- Reprise : chaque facture déjà apprise reçoit sa version 1 (son état actuel,
-- sa date). Les passages d'avant ce jour ne sont pas connus.

create table public.facturation_versions (
  id bigint generated always as identity primary key,
  hash text not null,
  version integer not null check (version >= 1),
  nature text not null default 'apprentissage'
    check (nature in ('apprentissage', 'copie')),
  issuer text,
  codes text[] not null default '{}',
  comptes jsonb,
  montants jsonb,
  nom_fichier text,
  empreinte_pdf text check (empreinte_pdf is null or empreinte_pdf ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  unique (hash, version)
);
create index facturation_versions_empreinte_pdf_idx
  on public.facturation_versions (empreinte_pdf) where empreinte_pdf is not null;
create index facturation_versions_created_by_idx
  on public.facturation_versions (created_by);

alter table public.facturation_versions enable row level security;
revoke all on public.facturation_versions from public, anon, authenticated;
grant select on public.facturation_versions to authenticated;
grant all on public.facturation_versions to service_role;
create policy "versions read (page:facturation)" on public.facturation_versions
  for select to authenticated
  using ((select private.page_level_rank(private.get_page_level('facturation'))) >= 1);

-- Une version par apprentissage, à son état FINAL (le trigger est différé : il
-- voit les lignes, montants et la date posés plus tard dans la transaction).
create or replace function private.facturation_noter_version()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $function$
declare
  d record;
begin
  select hash, issuer, codes, comptes, montants, nom_fichier
    into d
    from public.facturation_learned_docs
   where hash = new.hash;
  if not found then
    return null; -- apprise puis oubliée dans la même transaction
  end if;
  insert into public.facturation_versions
    (hash, version, nature, issuer, codes, comptes, montants, nom_fichier)
  select d.hash,
         coalesce((select max(v.version) from public.facturation_versions v
                    where v.hash = d.hash), 0) + 1,
         'apprentissage', nullif(d.issuer, ''), coalesce(d.codes, '{}'),
         d.comptes, d.montants, d.nom_fichier;
  return null;
end;
$function$;
revoke all on function private.facturation_noter_version() from public, anon, authenticated;

create constraint trigger facturation_learned_docs_version
  after insert on public.facturation_learned_docs
  deferrable initially deferred
  for each row execute function private.facturation_noter_version();

-- L'empreinte du PDF tamponné, sur la dernière version (gestion seule). Déjà
-- posée (le même document retamponné sans nouvel apprentissage) : une version
-- `copie` du même état. Une empreinte déjà connue pour ce document : rien.
create or replace function private.facturation_version_pdf(p_hash text, p_empreinte text)
  returns integer
  language plpgsql
  security definer
  set search_path to ''
as $function$
declare
  v record;
begin
  if private.get_page_level('facturation') is distinct from 'gestion' then
    raise exception 'not authorized';
  end if;
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' then
    raise exception 'Empreinte invalide' using errcode = '22023';
  end if;
  perform 1 from public.facturation_learned_docs where hash = p_hash for update;
  select * into v from public.facturation_versions
   where hash = p_hash order by version desc limit 1;
  if not found then
    return null; -- jamais apprise : rien à rattacher
  end if;
  if exists (select 1 from public.facturation_versions
              where hash = p_hash and empreinte_pdf = p_empreinte) then
    return (select version from public.facturation_versions
             where hash = p_hash and empreinte_pdf = p_empreinte
             order by version desc limit 1);
  end if;
  if v.empreinte_pdf is null then
    update public.facturation_versions set empreinte_pdf = p_empreinte where id = v.id;
    return v.version;
  end if;
  insert into public.facturation_versions
    (hash, version, nature, issuer, codes, comptes, montants, nom_fichier, empreinte_pdf)
  values (v.hash, v.version + 1, 'copie', v.issuer, v.codes, v.comptes, v.montants,
          v.nom_fichier, p_empreinte);
  return v.version + 1;
end;
$function$;

create or replace function public.facturation_version_pdf(p_hash text, p_empreinte text)
  returns integer
  language sql
  security invoker
  set search_path to 'public'
as $$ select private.facturation_version_pdf(p_hash, p_empreinte) $$;

revoke all on function private.facturation_version_pdf(text, text) from public, anon;
revoke all on function public.facturation_version_pdf(text, text) from public, anon;
grant execute on function private.facturation_version_pdf(text, text) to authenticated, service_role;
grant execute on function public.facturation_version_pdf(text, text) to authenticated, service_role;

-- Reprise : la version 1 de chaque facture déjà apprise.
insert into public.facturation_versions
  (hash, version, nature, issuer, codes, comptes, montants, nom_fichier, created_at, created_by)
select d.hash, 1, 'apprentissage', nullif(d.issuer, ''), coalesce(d.codes, '{}'),
       d.comptes, d.montants, d.nom_fichier, d.created_at, null
  from public.facturation_learned_docs d;
