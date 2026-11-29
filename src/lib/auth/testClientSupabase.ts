/*
 * Faux client Supabase pour les tests des services d'accès base (plan
 * organisation-base, étape 2.4). Chaque appel est ENREGISTRÉ dans `journal`
 * (nom de l'appel puis ses arguments, dans l'ordre), et chaque chaîne
 * (`.select().eq()…`) rend `etat.reponse` quand on l'attend. Permet de figer
 * payload, filtre et erreur sans base.
 */
export interface Reponse {
  data: unknown
  error: unknown
}

export const etat = {
  journal: [] as Array<Array<unknown>>,
  reponse: { data: null, error: null } as Reponse,
  reponseAuth: { error: null } as { error: unknown },
}

export function reinitialiser(): void {
  etat.journal = []
  etat.reponse = { data: null, error: null }
  etat.reponseAuth = { error: null }
}

function enregistrer(...entree: Array<unknown>): void {
  etat.journal.push(entree)
}

function chaine(): unknown {
  return new Proxy(
    {},
    {
      get(_cible, prop) {
        if (prop === 'then') {
          return (ok: (v: Reponse) => unknown, ko?: (e: unknown) => unknown) =>
            Promise.resolve(etat.reponse).then(ok, ko)
        }
        return (...args: Array<unknown>) => {
          enregistrer(String(prop), ...args)
          return chaine()
        }
      },
    },
  )
}

export const clientFactice = {
  from: (table: string) => {
    enregistrer('from', table)
    return chaine()
  },
  rpc: (nom: string, args?: unknown) => {
    enregistrer('rpc', nom, args)
    return chaine()
  },
  functions: {
    invoke: (nom: string, options?: unknown) => {
      enregistrer('invoke', nom, options)
      return chaine()
    },
  },
  auth: {
    updateUser: (attributs: unknown) => {
      enregistrer('updateUser', attributs)
      return Promise.resolve(etat.reponse)
    },
    signInWithPassword: (identifiants: unknown) => {
      enregistrer('signInWithPassword', identifiants)
      return Promise.resolve(etat.reponseAuth)
    },
  },
}

/** À utiliser dans `vi.mock('#/lib/supabase.ts', async () => (await import('#/lib/auth/testClientSupabase.ts')).mockSupabase())`. */
export function mockSupabase() {
  return { supabase: clientFactice }
}
