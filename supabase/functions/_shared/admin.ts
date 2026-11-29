// Autorisation administrateur commune aux Edge Functions `create-user` et
// `delete-user` (plan organisation-base-2026-11-29, étape 4.2) : CORS, réponse
// JSON, dépendances injectées, identité de l'appelant (JWT) et contrôle du rôle
// `admin` dans `profiles`. Les gestionnaires (handler.ts) gardent leurs entrées,
// sorties, codes HTTP et messages : ce module ne change rien à ce qu'ils rendent.

import type { SupabaseClient, User } from 'jsr:@supabase/supabase-js@2.115.0'
import type { LireVariable } from './environnement.ts'

export type Dependances = {
  /** Lecture d'une variable d'environnement (`Deno.env.get` en vrai). */
  lire: LireVariable
  /** Client service_role, sans session persistée. */
  creerClient: (url: string, cle: string) => SupabaseClient
}

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

/**
 * Identité de l'appelant (JWT validé côté serveur), à condition qu'il soit
 * `admin`. Sinon, la réponse d'erreur à renvoyer telle quelle : 401 (pas de
 * jeton, ou session invalide) ou 403 (rôle différent de `admin`).
 *
 * `admin` est le client service_role : il lit `profiles` sans RLS.
 */
export async function appelantAdmin(
  req: Request,
  admin: SupabaseClient,
): Promise<User | Response> {
  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Non authentifié' }, 401)

  const {
    data: { user: caller },
    error: callerErr,
  } = await admin.auth.getUser(token)
  if (callerErr || !caller) return json({ error: 'Session invalide' }, 401)

  const { data: prof, error: profErr } = await admin
    .from('profiles')
    .select('role')
    .eq('id', caller.id)
    .single()
  if (profErr || prof?.role !== 'admin')
    return json({ error: 'Réservé aux administrateurs' }, 403)

  return caller
}
