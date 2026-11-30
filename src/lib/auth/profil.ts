import { supabase } from '#/lib/supabase.ts'
import { verifierMotDePasseActuel } from '#/lib/auth/motDePasseActuel.ts'
import type { VerificationMotDePasse } from '#/lib/auth/motDePasseActuel.ts'

/*
 * Accès base de l'utilisateur courant : lecture de son profil + droits
 * (RPC `get_my_access`, utilisée par AuthContext) et changement de SON mot de
 * passe (ProfilBoard). Extrait tel quel (plan organisation-base, étape 2.4).
 * Les appels `supabase.auth` qui gèrent la session (getSession, signIn,
 * signOut, onAuthStateChange, déconnexion durcie) sont dans `lib/auth/session.ts`.
 */

/** Profil + droits de la session serveur (`auth.uid()`). Lève sur erreur. */
export async function lireMonAcces(): Promise<unknown> {
  const { data, error } = await supabase.rpc('get_my_access')
  if (error) throw error
  return data
}

/**
 * Vérifie le mot de passe ACTUEL avant tout changement (audit 2026-10-17).
 * Délègue à `verifierMotDePasseActuel` avec le client d'authentification.
 */
export function verifierMonMotDePasse(
  email: string | null | undefined,
  actuel: string,
): Promise<VerificationMotDePasse> {
  return verifierMotDePasseActuel(supabase.auth, email, actuel)
}

/**
 * Change SON mot de passe. Le mot de passe actuel part aussi au serveur (audit
 * 2026-11-17, option « Require current password when updating »). Renvoie
 * `{ error }` tel quel.
 */
export function changerMonMotDePasse(motDePasse: string, actuel: string) {
  return supabase.auth.updateUser({
    password: motDePasse,
    current_password: actuel,
  })
}
