import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * `updateEasterEgg` doit signaler un refus RLS : un UPDATE refusé ne lève pas
 * d'erreur côté Supabase, il modifie 0 ligne. Client simulé (la base n'est
 * jamais touchée), même modèle que lib/caisse/service.test.ts.
 */

const sim = vi.hoisted(() => ({
  appels: [] as Array<{
    table: string
    ops: Array<{ m: string; a: unknown[] }>
  }>,
  reponse: () =>
    ({ data: [], error: null }) as { data: unknown; error: unknown },
}))

vi.mock('#/lib/supabase.ts', () => {
  const from = (table: string) => {
    const ops: Array<{ m: string; a: unknown[] }> = []
    const q = {
      update: (...a: unknown[]) => (ops.push({ m: 'update', a }), q),
      eq: (...a: unknown[]) => (ops.push({ m: 'eq', a }), q),
      select: (...a: unknown[]) => (ops.push({ m: 'select', a }), q),
      then(resolve: (r: { data: unknown; error: unknown }) => void) {
        sim.appels.push({ table, ops })
        resolve(sim.reponse())
      },
    }
    return q
  }
  return { supabase: { from } }
})

const { updateEasterEgg } = await import('#/lib/easter-eggs/service.ts')

describe('updateEasterEgg', () => {
  beforeEach(() => {
    sim.appels.length = 0
    sim.reponse = () => ({ data: [], error: null })
  })

  it('0 ligne modifiée (refus RLS) lève une erreur explicite', async () => {
    await expect(updateEasterEgg('egg-1', { enabled: false })).rejects.toThrow(
      "Action refusée : la modification n'a pas été enregistrée",
    )
  })

  it('1 ligne modifiée réussit, avec la ligne relue au retour', async () => {
    sim.reponse = () => ({ data: [{ id: 'egg-1' }], error: null })
    await expect(
      updateEasterEgg('egg-1', { enabled: false }),
    ).resolves.toBeUndefined()
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'update')?.a[0]).toEqual({ enabled: false })
    expect(ops.find((o) => o.m === 'eq')?.a).toEqual(['id', 'egg-1'])
    expect(ops.find((o) => o.m === 'select')?.a).toEqual(['id'])
  })

  it('erreur Supabase : propagée', async () => {
    sim.reponse = () => ({ data: null, error: new Error('réseau') })
    await expect(updateEasterEgg('egg-1', { enabled: true })).rejects.toThrow(
      'réseau',
    )
  })
})
