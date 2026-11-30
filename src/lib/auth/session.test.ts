import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('#/lib/supabase.ts', () => ({ supabase: { auth } }))

import {
  connecter,
  deconnecterDurci,
  fermerSessionInactiveDurci,
  lireSession,
  surveillerAuth,
} from '#/lib/auth/session.ts'

function stockageFactice() {
  const map = new Map<string, string>([
    ['sb-abc-auth-token', 'session'],
    ['bo.query.cache.v2', 'donnees'],
  ])
  return {
    map,
    get length() {
      return map.size
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (c: string) => {
      map.delete(c)
    },
  }
}

describe('lib/auth/session', () => {
  let stockage: ReturnType<typeof stockageFactice>

  beforeEach(() => {
    vi.clearAllMocks()
    stockage = stockageFactice()
    vi.stubGlobal('window', { localStorage: stockage })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('lireSession', () => {
    it('appelle getSession sans argument et rend sa réponse telle quelle', async () => {
      const reponse = { data: { session: null }, error: null }
      auth.getSession.mockResolvedValue(reponse)

      const resultat = await lireSession()

      expect(auth.getSession).toHaveBeenCalledTimes(1)
      expect(auth.getSession).toHaveBeenCalledWith()
      expect(resultat).toBe(reponse)
    })

    it('propage une erreur de getSession sans la masquer', async () => {
      const erreur = new Error('panne')
      auth.getSession.mockRejectedValue(erreur)

      await expect(lireSession()).rejects.toBe(erreur)
    })
  })

  describe('surveillerAuth', () => {
    it('passe l’écouteur à onAuthStateChange à l’identique et rend l’abonnement', () => {
      const abonnement = { data: { subscription: { unsubscribe: vi.fn() } } }
      auth.onAuthStateChange.mockReturnValue(abonnement)
      const ecouteur = vi.fn()

      const resultat = surveillerAuth(ecouteur)

      expect(auth.onAuthStateChange).toHaveBeenCalledTimes(1)
      expect(auth.onAuthStateChange).toHaveBeenCalledWith(ecouteur)
      expect(resultat).toBe(abonnement)
    })
  })

  describe('connecter', () => {
    it('appelle signInWithPassword avec exactement { email, password }', async () => {
      auth.signInWithPassword.mockResolvedValue({ error: null })

      await connecter('a@exemple.test', 'secret')

      expect(auth.signInWithPassword).toHaveBeenCalledTimes(1)
      expect(auth.signInWithPassword).toHaveBeenCalledWith({
        email: 'a@exemple.test',
        password: 'secret',
      })
    })

    it('rend l’erreur de connexion telle quelle (le contexte la relève)', async () => {
      const erreur = { message: 'Invalid login credentials' }
      auth.signInWithPassword.mockResolvedValue({ error: erreur })

      const { error } = await connecter('a@exemple.test', 'mauvais')

      expect(error).toBe(erreur)
    })
  })

  describe('deconnecterDurci', () => {
    it('appelle signOut une fois, sans argument', async () => {
      auth.signOut.mockResolvedValue({ error: null })

      const resultat = await deconnecterDurci()

      expect(auth.signOut).toHaveBeenCalledTimes(1)
      expect(auth.signOut).toHaveBeenCalledWith()
      expect(resultat).toEqual({ error: null })
      // Réussite : aucun effacement local.
      expect(stockage.map.has('sb-abc-auth-token')).toBe(true)
    })

    it('si signOut échoue, rend l’erreur ET efface la session locale du window.localStorage', async () => {
      const erreur = new Error('réseau')
      auth.signOut.mockResolvedValue({ error: erreur })

      const resultat = await deconnecterDurci()

      expect(resultat).toEqual({ error: erreur })
      expect(stockage.map.has('sb-abc-auth-token')).toBe(false)
      // Les données hors session ne sont jamais touchées.
      expect(stockage.map.has('bo.query.cache.v2')).toBe(true)
    })

    it('si signOut lève, ne lève pas et efface la session locale', async () => {
      auth.signOut.mockRejectedValue(new Error('panne'))

      const resultat = await deconnecterDurci()

      expect(resultat.error).toBeInstanceOf(Error)
      expect(stockage.map.has('sb-abc-auth-token')).toBe(false)
    })
  })

  describe('fermerSessionInactiveDurci', () => {
    it('appelle signOut une fois, sans argument', async () => {
      auth.signOut.mockResolvedValue({ error: null })

      await fermerSessionInactiveDurci()

      expect(auth.signOut).toHaveBeenCalledTimes(1)
      expect(auth.signOut).toHaveBeenCalledWith()
    })

    it('si signOut échoue, efface la session locale avant de rendre la main', async () => {
      auth.signOut.mockResolvedValue({ error: new Error('panne') })

      await fermerSessionInactiveDurci()

      expect(stockage.map.has('sb-abc-auth-token')).toBe(false)
      expect(stockage.map.has('bo.query.cache.v2')).toBe(true)
    })
  })
})
