import { supabase } from '#/lib/supabase.ts'
import type { Profile } from '#/lib/repjour/types.ts'
import type { Grade, PageKey, PageLevel } from '#/lib/permissions/index.ts'

/*
 * Accès base de la gestion des comptes (ComptesBoard, admin) : table `profiles`,
 * `user_page_permissions`, RPC gardées admin, Edge Functions `create-user` /
 * `delete-user`. Extrait tel quel des composants (plan organisation-base, étape
 * 2.4) : mêmes requêtes, mêmes filtres, mêmes payloads, mêmes erreurs. Les
 * messages affichés restent dans le composant.
 */

/** Colonnes EXPLICITES : `profiles` porte des données personnelles. */
const PROFILE_COLUMNS =
  'id,email,display_name,first_name,last_name,role,created_at,page_order'

/** Liste des comptes, ancienneté croissante. Lève sur erreur. */
export async function listerProfils(): Promise<Profile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

/** Compte auth créé par l'Edge Function admin (le JWT de l'admin part seul). */
export function creerCompteAuth(payload: {
  email: string
  password: string
  displayName: string
}) {
  return supabase.functions.invoke<{ userId: string }>('create-user', {
    body: {
      email: payload.email,
      password: payload.password,
      displayName: payload.displayName,
    },
  })
}

/** Ligne `profiles` d'un compte créé. Renvoie `{ error }` tel quel. */
export function inscrireProfil(profil: {
  id: string
  email: string
  display_name: string
  first_name: string
  last_name: string
  role: Grade
}) {
  return supabase.from('profiles').insert({
    id: profil.id,
    email: profil.email,
    display_name: profil.display_name,
    first_name: profil.first_name,
    last_name: profil.last_name,
    role: profil.role,
  })
}

/** Annulation d'un compte auth orphelin (rollback). Résultat de `invoke` brut. */
export function annulerCompteCree(userId: string) {
  return supabase.functions.invoke('create-user', {
    body: { rollbackUserId: userId },
  })
}

/** Droits par page d'un compte (`page`, `level`). Renvoie `{ data, error }`. */
export async function lirePermissionsCompte(userId: string) {
  return supabase
    .from('user_page_permissions')
    .select('page, level')
    .eq('user_id', userId)
}

/** Retire le droit d'une page (RPC gardée admin). Renvoie `{ error }`. */
export function retirerPermission(userId: string, page: PageKey) {
  return supabase.rpc('remove_page_permission', {
    p_user: userId,
    p_page: page,
  })
}

/** Pose le droit d'une page à un niveau (RPC gardée admin). Renvoie `{ error }`. */
export function poserPermission(
  userId: string,
  page: PageKey,
  level: PageLevel,
) {
  return supabase.rpc('set_page_permission', {
    p_user: userId,
    p_page: page,
    p_level: level,
  })
}

/** Nom affiché et prénom / nom d'un compte (update direct de `profiles`). */
export function enregistrerNoms(
  userId: string,
  noms: { first_name: string; last_name: string; display_name: string },
) {
  return supabase
    .from('profiles')
    .update({
      first_name: noms.first_name,
      last_name: noms.last_name,
      display_name: noms.display_name,
    })
    .eq('id', userId)
}

/** Ordre des pages d'un compte (tableau complet). Renvoie `{ error }`. */
export function enregistrerOrdrePages(userId: string, pageOrder: string[]) {
  return supabase
    .from('profiles')
    .update({ page_order: pageOrder })
    .eq('id', userId)
}

/** Grade d'un compte (RPC serveur gardée admin). Renvoie `{ error }`. */
export function definirGrade(userId: string, grade: Grade) {
  return supabase.rpc('set_user_grade', {
    p_user: userId,
    p_grade: grade,
  })
}

/** Nouveau mot de passe posé par un admin (RPC serveur). Renvoie `{ error }`. */
export function definirMotDePasse(userId: string, motDePasse: string) {
  return supabase.rpc('admin_update_password', {
    target_user_id: userId,
    new_password: motDePasse,
  })
}

/** Suppression définitive via l'Edge Function `delete-user`. Résultat brut. */
export function supprimerCompte(userId: string) {
  return supabase.functions.invoke<{ warning?: string }>('delete-user', {
    body: { userId },
  })
}
