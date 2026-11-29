import { beforeEach, describe, expect, it, vi } from 'vitest'

import { supabase } from '#/lib/supabase.ts'
import { makeRecipientsService } from '#/lib/repjour/services/recipients.ts'

// Figeage du comportement actuel du CRUD des destinataires. Aucun appel réseau :
// `supabase.from` est remplacé par un faux constructeur de requêtes qui enregistre
// chaque étape (colonnes, filtres, charge utile) et rend le résultat voulu.

vi.mock('#/lib/supabase.ts', () => ({
  supabase: { from: vi.fn() },
}))

interface Reponse {
  data?: unknown
  error?: { message: string } | null
}

/** Faux constructeur de requête : chaque méthode enregistre son appel. */
function fauxConstructeur(reponse: Reponse = { data: [], error: null }) {
  const trace: Record<string, unknown[]> = {}
  const chainable: Record<string, unknown> = {}
  const enregistrer = (nom: string) =>
    vi.fn((...args: unknown[]) => {
      trace[nom] = args
      return chainable
    })
  chainable.select = enregistrer('select')
  chainable.order = enregistrer('order')
  chainable.insert = enregistrer('insert')
  chainable.update = enregistrer('update')
  chainable.delete = enregistrer('delete')
  chainable.eq = enregistrer('eq')
  // Les lectures et écritures se terminent par un `await` : `then` rend la réponse.
  chainable.then = (
    resolve: (v: Reponse) => unknown,
    reject?: (e: unknown) => unknown,
  ) => Promise.resolve(reponse).then(resolve, reject)
  return { chainable, trace }
}

const from = vi.mocked(supabase.from)

beforeEach(() => {
  from.mockReset()
  vi.restoreAllMocks()
})

describe('makeRecipientsService : lecture (fetch)', () => {
  it('lit la table donnée, toutes colonnes, triée par nom croissant', async () => {
    const { chainable, trace } = fauxConstructeur({
      data: [
        { id: 1, email: 'a@hotel.fr', name: 'Anne', type: 'to', active: true },
      ],
      error: null,
    })
    from.mockReturnValue(chainable as never)

    const liste = await makeRecipientsService('table_test').fetch()

    expect(from).toHaveBeenCalledWith('table_test')
    expect(trace.select).toEqual(['*'])
    expect(trace.order).toEqual(['name', { ascending: true }])
    expect(liste).toEqual([
      { id: 1, email: 'a@hotel.fr', name: 'Anne', type: 'to', active: true },
    ])
  })

  it('une erreur de lecture (ex. refus RLS) rend une liste VIDE et la journalise', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { chainable } = fauxConstructeur({
      data: null,
      error: { message: 'permission denied' },
    })
    from.mockReturnValue(chainable as never)

    const liste = await makeRecipientsService('table_test').fetch()

    expect(liste).toEqual([])
    expect(journal).toHaveBeenCalledWith(
      '[repjour]',
      'Lecture des destinataires refusée :',
      'permission denied',
    )
  })

  it('une réponse sans données rend une liste vide sans journaliser', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { chainable } = fauxConstructeur({ data: null, error: null })
    from.mockReturnValue(chainable as never)

    expect(await makeRecipientsService('table_test').fetch()).toEqual([])
    expect(journal).not.toHaveBeenCalled()
  })
})

describe('makeRecipientsService : ajout (add)', () => {
  it('refuse une adresse invalide AVANT tout appel réseau', async () => {
    const { chainable } = fauxConstructeur()
    from.mockReturnValue(chainable as never)

    await expect(
      makeRecipientsService('table_test').add('a@b.com?bcc=x@evil.tld', 'X'),
    ).rejects.toThrow("Cette adresse email n'est pas valide.")
    expect(from).not.toHaveBeenCalled()
  })

  it('refuse un domaine sans TLD alphabétique', async () => {
    const { chainable } = fauxConstructeur()
    from.mockReturnValue(chainable as never)

    await expect(
      makeRecipientsService('table_test').add('a@b.c1', 'X'),
    ).rejects.toThrow("Cette adresse email n'est pas valide.")
    expect(from).not.toHaveBeenCalled()
  })

  it("insère l'adresse TRIMÉE, le nom TRIMÉ, et le type « to » par défaut", async () => {
    const { chainable, trace } = fauxConstructeur({ data: null, error: null })
    from.mockReturnValue(chainable as never)

    await makeRecipientsService('table_test').add('  a@hotel.fr  ', '  Anne  ')

    expect(trace.insert).toEqual([
      { email: 'a@hotel.fr', name: 'Anne', type: 'to' },
    ])
  })

  it('transmet le type « cc » quand il est demandé', async () => {
    const { chainable, trace } = fauxConstructeur({ data: null, error: null })
    from.mockReturnValue(chainable as never)

    await makeRecipientsService('table_test').add('c@hotel.fr', 'Chloé', 'cc')

    expect(trace.insert).toEqual([
      { email: 'c@hotel.fr', name: 'Chloé', type: 'cc' },
    ])
  })

  it("remonte l'erreur Supabase telle quelle (objet, pas un message réécrit)", async () => {
    const erreur = { message: 'duplicate key', code: '23505' }
    const { chainable } = fauxConstructeur({ data: null, error: erreur })
    from.mockReturnValue(chainable as never)

    await expect(
      makeRecipientsService('table_test').add('a@hotel.fr', 'Anne'),
    ).rejects.toBe(erreur)
  })
})

describe('makeRecipientsService : modification (update)', () => {
  it('sans adresse dans le patch : pas de validation, le patch part tel quel', async () => {
    const { chainable, trace } = fauxConstructeur({ data: null, error: null })
    from.mockReturnValue(chainable as never)

    await makeRecipientsService('table_test').update(7, { active: false })

    expect(trace.update).toEqual([{ active: false }])
    expect(trace.eq).toEqual(['id', 7])
  })

  it('adresse invalide dans le patch : refus avant tout appel', async () => {
    const { chainable } = fauxConstructeur()
    from.mockReturnValue(chainable as never)

    await expect(
      makeRecipientsService('table_test').update(7, {
        email: 'pas-une-adresse',
      }),
    ).rejects.toThrow("Cette adresse email n'est pas valide.")
    expect(from).not.toHaveBeenCalled()
  })

  it('adresse valide : envoyée TRIMÉE, le reste du patch est conservé', async () => {
    const { chainable, trace } = fauxConstructeur({ data: null, error: null })
    from.mockReturnValue(chainable as never)

    await makeRecipientsService('table_test').update(7, {
      email: '  b@hotel.fr ',
      name: 'Brigitte',
    })

    expect(trace.update).toEqual([{ email: 'b@hotel.fr', name: 'Brigitte' }])
    expect(trace.eq).toEqual(['id', 7])
  })

  it('ne valide PAS le nom : un nom blanc part tel quel', async () => {
    const { chainable, trace } = fauxConstructeur({ data: null, error: null })
    from.mockReturnValue(chainable as never)

    await makeRecipientsService('table_test').update(7, { name: '  ' })

    expect(trace.update).toEqual([{ name: '  ' }])
  })
})

describe('makeRecipientsService : suppression (remove)', () => {
  it('supprime la ligne par id, sans contrôle préalable', async () => {
    const { chainable, trace } = fauxConstructeur({ data: null, error: null })
    from.mockReturnValue(chainable as never)

    await makeRecipientsService('table_test').remove(9)

    expect(trace.delete).toEqual([])
    expect(trace.eq).toEqual(['id', 9])
  })

  it("remonte l'erreur de suppression (ex. refus RLS) telle quelle", async () => {
    const erreur = { message: 'new row violates row-level security' }
    const { chainable } = fauxConstructeur({ data: null, error: erreur })
    from.mockReturnValue(chainable as never)

    await expect(makeRecipientsService('table_test').remove(9)).rejects.toBe(
      erreur,
    )
  })
})
