import { beforeEach, describe, expect, it, vi } from 'vitest'

import { etat, reinitialiser } from '#/lib/auth/testClientSupabase.ts'
import {
  changerMonMotDePasse,
  lireMonAcces,
  verifierMonMotDePasse,
} from '#/lib/auth/profil.ts'

vi.mock('#/lib/supabase.ts', async () =>
  (await import('#/lib/auth/testClientSupabase.ts')).mockSupabase(),
)

beforeEach(() => {
  reinitialiser()
})

describe('lireMonAcces', () => {
  it('appelle la RPC get_my_access sans paramètre', async () => {
    etat.reponse = { data: { profile: null }, error: null }
    const donnees = await lireMonAcces()
    expect(donnees).toEqual({ profile: null })
    expect(etat.journal).toEqual([['rpc', 'get_my_access', undefined]])
  })

  it('lève l’erreur de la RPC telle quelle', async () => {
    const erreur = { message: 'réseau' }
    etat.reponse = { data: null, error: erreur }
    await expect(lireMonAcces()).rejects.toBe(erreur)
  })
})

describe('verifierMonMotDePasse', () => {
  it('vérifie le mot de passe actuel par signInWithPassword', async () => {
    etat.reponseAuth = { error: null }
    const res = await verifierMonMotDePasse('a@b.fr', 'Actuel123456')
    expect(res).toEqual({ ok: true })
    expect(etat.journal).toEqual([
      ['signInWithPassword', { email: 'a@b.fr', password: 'Actuel123456' }],
    ])
  })

  it('refuse un mot de passe actuel faux, sans rien écrire', async () => {
    etat.reponseAuth = { error: { message: 'Invalid login credentials' } }
    const res = await verifierMonMotDePasse('a@b.fr', 'mauvais')
    expect(res.ok).toBe(false)
  })
})

describe('changerMonMotDePasse', () => {
  it('envoie le nouveau ET le mot de passe actuel à updateUser', async () => {
    etat.reponse = { data: null, error: null }
    const res = await changerMonMotDePasse('Nouveau123456', 'Actuel123456')
    expect(res.error).toBeNull()
    expect(etat.journal).toEqual([
      [
        'updateUser',
        { password: 'Nouveau123456', current_password: 'Actuel123456' },
      ],
    ])
  })
})
