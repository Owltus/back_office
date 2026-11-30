import { beforeEach, describe, expect, it, vi } from 'vitest'

import { matchRoom } from '#/lib/parking/pdjMatch.ts'

/*
 * Lecture PDJ du clic « imprimer » : seules la chambre et le nom sont lus, et
 * les lignes sans nom sont écartées côté base. Le client est simulé : il
 * enregistre les colonnes demandées et les filtres, et applique `not is null`
 * comme PostgREST.
 */

const appels = vi.hoisted(() => ({
  select: [] as string[],
  filtres: [] as Array<[string, string, unknown]>,
  lignes: [] as Array<{
    service_date: string
    room: number
    guest_name: string | null
    status?: string
  }>,
}))

vi.mock('#/lib/supabase.ts', () => ({
  supabase: {
    from: () => {
      let jour: unknown = null
      const q = {
        select(cols: string) {
          appels.select.push(cols)
          return q
        },
        eq(c: string, v: unknown) {
          appels.filtres.push(['eq', c, v])
          if (c === 'service_date') jour = v
          return q
        },
        not(c: string, op: string, v: unknown) {
          appels.filtres.push(['not', c, `${op} ${String(v)}`])
          return q
        },
        then(ok: (r: unknown) => unknown) {
          const data = appels.lignes.filter(
            (l) => l.service_date === jour && l.guest_name != null,
          )
          return Promise.resolve({ data, error: null }).then(ok)
        },
      }
      return q
    },
  },
}))

const { fetchPdjNomsJour, PDJ_NOMS_COLUMNS } =
  await import('#/lib/parking/service.ts')

describe('fetchPdjNomsJour (impression parking)', () => {
  beforeEach(() => {
    appels.select.length = 0
    appels.filtres.length = 0
    appels.lignes.length = 0
  })

  it('ne demande que la chambre et le nom, pas le reste de la ligne PDJ', async () => {
    await fetchPdjNomsJour('2026-11-30')
    expect(appels.select).toEqual([PDJ_NOMS_COLUMNS])
    expect(PDJ_NOMS_COLUMNS).toBe('room,guest_name')
    expect(appels.select[0]).not.toMatch(/status|vip|adults|addons|adr/)
  })

  it('filtre le jour et écarte les lignes sans nom côté base', async () => {
    expect(appels.filtres).toEqual([])
    await fetchPdjNomsJour('2026-11-30')
    expect(appels.filtres).toEqual([
      ['eq', 'service_date', '2026-11-30'],
      ['not', 'guest_name', 'is null'],
    ])
  })

  it('donne le même numéro de chambre qu’avec les lignes complètes', async () => {
    appels.lignes.push(
      {
        service_date: '2026-11-30',
        room: 101,
        guest_name: 'DUPONT, Marie',
        status: 'paye',
      },
      {
        service_date: '2026-11-30',
        room: 102,
        guest_name: null,
        status: 'paye',
      },
      {
        service_date: '2026-11-30',
        room: 103,
        guest_name: 'MARTIN, Paul',
        status: 'paye',
      },
      {
        service_date: '2026-11-29',
        room: 104,
        guest_name: 'DUPONT, Marie',
        status: 'paye',
      },
    )
    const lues = await fetchPdjNomsJour('2026-11-30')
    // Référence : les mêmes lignes, toutes colonnes, du même jour.
    const complet = appels.lignes.filter((l) => l.service_date === '2026-11-30')
    for (const client of ['Marie Dupont', 'MARTIN Paul', 'Inconnu Client']) {
      expect(matchRoom(client, lues)).toBe(matchRoom(client, complet))
    }
    expect(matchRoom('Marie Dupont', lues)).toBe(101)
  })
})
