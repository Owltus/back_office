-- 2026-12-07 — Un admin change le mot de passe de TOUT compte, admins compris
-- (décision utilisateur : « si je suis admin je peux changer le mot de passe
-- d'un autre admin aussi »).
--
-- Retire la garde « Cible administrateur : réinitialisation interdite (passer
-- par le dashboard) » posée par la remédiation du pentest n° 2 (2026-08-05).
-- Tout le reste est inchangé : garde is_admin() NULL-sûre, refus de NULL,
-- règles du mot de passe (12 caractères, majuscule, minuscule, chiffre,
-- caractère spécial), sessions de la cible fermées, journal audit_log (qui
-- garde le rôle de la cible).
--
-- Innocuité : `create or replace`, même signature, même propriétaire et mêmes
-- droits ; aucune écriture de contenu.

CREATE OR REPLACE FUNCTION private.admin_update_password(target_user_id uuid, new_password text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
begin
  -- 2026-09-28 : `is_admin()` (coalesce → false) et non plus `<> 'admin'`,
  -- qui laissait passer un appelant SANS profil (NULL <> 'admin' = NULL).
  if not private.is_admin() then
    raise exception 'Accès refusé : rôle admin requis';
  end if;
  -- 2026-10-17 : NULL passait toutes les gardes ci-dessous et vidait
  -- encrypted_password (crypt(NULL, …) = NULL).
  if target_user_id is null then
    raise exception 'Compte cible manquant' using errcode = '22004';
  end if;
  if new_password is null then
    raise exception 'Le mot de passe est obligatoire' using errcode = '22004';
  end if;
  if length(new_password) < 12 then
    raise exception 'Le mot de passe doit faire au moins 12 caractères';
  end if;
  if new_password !~ '[A-Z]' then
    raise exception 'Le mot de passe doit contenir au moins une majuscule';
  end if;
  if new_password !~ '[a-z]' then
    raise exception 'Le mot de passe doit contenir au moins une minuscule';
  end if;
  if new_password !~ '[0-9]' then
    raise exception 'Le mot de passe doit contenir au moins un chiffre';
  end if;
  if new_password !~ '[^a-zA-Z0-9]' then
    raise exception 'Le mot de passe doit contenir au moins un caractère spécial';
  end if;
  update auth.users
  set encrypted_password = crypt(new_password, gen_salt('bf'))
  where id = target_user_id;
  -- 2026-10-17 : un nouveau mot de passe coupe les sessions ouvertes de la
  -- cible (refresh tokens supprimés en cascade).
  delete from auth.sessions where user_id = target_user_id;
  insert into public.audit_log (table_name, record_id, action, old_data, performed_by, performed_at)
  values (
    'auth.users', target_user_id::text, 'admin_password_reset',
    jsonb_build_object('target_role', (select role from public.profiles where id = target_user_id)),
    auth.uid(), now()
  );
end;
$function$;
