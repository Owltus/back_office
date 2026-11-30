/*
 * Appels de SESSION supabase-js (getSession, onAuthStateChange, connexion,
 * déconnexion durcie, fermeture pour inactivité), sortis tels quels de
 * AuthContext. Chaque fonction reprend exactement les arguments, la gestion
 * d'erreur et le retour de l'appel d'origine : aucun changement de logique.
 * Les écouteurs gardent leur abonnement et leur désabonnement dans le
 * contexte ; ici, seul l'appel est fait.
 */

import type { AuthChangeEvent, Session } from '@supabase/supabase-js'

import { supabase } from '#/lib/supabase.ts'
import {
  deconnexionDurcie,
  fermerSessionInactive,
} from '#/lib/auth/sessionLocale.ts'

/** Écouteur de `onAuthStateChange` (le client l'accepte sans promesse). */
export type EcouteurAuth = (
  event: AuthChangeEvent,
  session: Session | null,
) => void

/** Session courante (`getSession`), rendue telle quelle. */
export function lireSession() {
  return supabase.auth.getSession()
}

/** Abonnement aux événements d'auth (`onAuthStateChange`), rendu tel quel. */
export function surveillerAuth(ecouteur: EcouteurAuth) {
  return supabase.auth.onAuthStateChange(ecouteur)
}

/** Connexion par e-mail et mot de passe (`signInWithPassword`), rendue telle quelle. */
export function connecter(email: string, password: string) {
  return supabase.auth.signInWithPassword({
    email,
    password,
  })
}

/** Déconnexion durcie (`signOut` puis effacement local en cas d'échec). */
export function deconnecterDurci() {
  return deconnexionDurcie(supabase.auth, () => window.localStorage)
}

/** Fermeture de session pour inactivité (déconnexion durcie puis horodatage effacé). */
export function fermerSessionInactiveDurci() {
  return fermerSessionInactive(supabase.auth, () => window.localStorage)
}
