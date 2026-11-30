import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchDay, setRoom, setStatus } from '#/lib/rapro/service.ts'

// Client simulé : on capte le payload de chaque upsert.
const upsert = vi.fn()
const del = vi.fn()
// Lecture en plage (fetchDay groupé) : on capte les appels et on rend `lignesLues`.
const selectCols = vi.fn()
const filtres = vi.fn()
const lignesLues: unknown[] = []
vi.mock('#/lib/supabase.ts', () => ({
  supabase: {
    from: () => ({
      select: (cols: string) => {
        selectCols(cols)
        const q = {
          gte: (c: string, v: string) => {
            filtres('gte', c, v)
            return q
          },
          lte: (c: string, v: string) => {
            filtres('lte', c, v)
            return q
          },
          then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
            Promise.resolve({ data: lignesLues, error: null }).then(ok, ko),
        }
        return q
      },
      upsert: (row: unknown, opts: unknown) => {
        upsert(row, opts)
        return Promise.resolve({ error: null })
      },
      delete: () => {
        del()
        const chain = {
          eq: () => chain,
          then: (ok: (v: { error: null }) => unknown) => ok({ error: null }),
        }
        return chain
      },
    }),
  },
}))

/*
 * Une action MANUELLE ne doit jamais laisser une ligne marquée
 * « matérialisée » : la réouverture suivante la purgerait et effacerait la
 * correction posée à la main.
 */
describe('écritures manuelles : materialized remis à false', () => {
  beforeEach(() => {
    upsert.mockClear()
    del.mockClear()
  })

  it('setStatus pose materialized: false', async () => {
    await setStatus('2026-09-28', 101, 'refus')
    expect(upsert).toHaveBeenCalledOnce()
    expect(upsert.mock.calls[0][0]).toMatchObject({
      report_date: '2026-09-28',
      room: 101,
      status: 'refus',
      materialized: false,
    })
  })

  it('setRoom pose materialized: false (couleur ou liseré seul)', async () => {
    await setRoom('2026-09-28', 102, 'non_nettoyee', false)
    await setRoom('2026-09-28', 103, null, true)
    expect(upsert).toHaveBeenCalledTimes(2)
    for (const [row] of upsert.mock.calls)
      expect(row).toMatchObject({ materialized: false })
  })

  it('setRoom sans couleur ni liseré efface la ligne', async () => {
    await setRoom('2026-09-28', 104, null, false)
    expect(del).toHaveBeenCalledOnce()
    expect(upsert).not.toHaveBeenCalled()
  })
})

/*
 * fetchDay : les jours demandés dans le même tour de boucle partent en UNE lecture
 * de plage, et chacun reçoit exactement l'état de son jour.
 */
describe('fetchDay groupé', () => {
  beforeEach(() => {
    selectCols.mockClear()
    filtres.mockClear()
    lignesLues.length = 0
  })

  it('une seule requête pour trois jours, chacun avec ses propres lignes', async () => {
    lignesLues.push(
      {
        report_date: '2026-11-10',
        room: 101,
        status: 'refus',
        carried_manual: false,
        materialized: false,
      },
      {
        report_date: '2026-11-11',
        room: 102,
        status: null,
        carried_manual: true,
        materialized: false,
      },
    )
    const [a, b, c] = await Promise.all([
      fetchDay('2026-11-10'),
      fetchDay('2026-11-11'),
      fetchDay('2026-11-12'),
    ])
    expect(selectCols).toHaveBeenCalledTimes(1)
    expect(filtres.mock.calls).toEqual([
      ['gte', 'report_date', '2026-11-10'],
      ['lte', 'report_date', '2026-11-12'],
    ])
    expect(a.reportDate).toBe('2026-11-10')
    expect([...a.statuses]).toEqual([[101, 'refus']])
    expect(b.statuses.size).toBe(0)
    expect([...b.carriedManual]).toEqual([102])
    expect(c.statuses.size).toBe(0)
    expect(c.carriedManual.size).toBe(0)
  })

  it('un appel isolé reste une lecture', async () => {
    await fetchDay('2026-11-20')
    expect(selectCols).toHaveBeenCalledTimes(1)
    expect(filtres.mock.calls).toEqual([
      ['gte', 'report_date', '2026-11-20'],
      ['lte', 'report_date', '2026-11-20'],
    ])
  })
})
