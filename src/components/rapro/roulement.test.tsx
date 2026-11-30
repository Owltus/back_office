// @vitest-environment jsdom
import {
  QueryClient,
  QueryClientProvider,
  useQueries,
} from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { raproKeys } from '#/lib/rapro/keys.ts'
import { fetchDay } from '#/lib/rapro/service.ts'
import { toRaproDay } from '#/lib/rapro/dayRows.ts'
import type { DatedRaproRoomRow } from '#/lib/rapro/dayRows.ts'

/*
 * Roulement du Rapprochement (RaproBoard) : sept jours lus par `useQueries`,
 * chacun via `fetchDay`. `fetchDay` groupe les appels d'un même tour de boucle
 * en UNE lecture de plage (`fetchRoomsRange`). Ce test prouve, contre un client
 * SIMULÉ qui filtre comme PostgREST (gte / lte sur report_date) :
 *  1. les sept jours partent en UNE seule requête ;
 *  2. chaque jour reçoit exactement l'état qu'il aurait eu seul (lecture d'un jour).
 */

const selectCols = vi.fn()
const filtres = vi.fn()
let base: DatedRaproRoomRow[] = []

vi.mock('#/lib/supabase.ts', () => ({
  supabase: {
    from: () => ({
      select: (cols: string) => {
        selectCols(cols)
        let from = ''
        let to = ''
        const q = {
          gte: (c: string, v: string) => {
            filtres('gte', c, v)
            from = v
            return q
          },
          lte: (c: string, v: string) => {
            filtres('lte', c, v)
            to = v
            return q
          },
          then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
            const data = base.filter(
              (r) => r.report_date >= from && r.report_date <= to,
            )
            return Promise.resolve({ data, error: null }).then(ok, ko)
          },
        }
        return q
      },
    }),
  },
}))

const JOURS = [
  '2026-11-23',
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
  '2026-11-28',
  '2026-11-29',
]

function ligne(
  report_date: string,
  room: number,
  status: DatedRaproRoomRow['status'],
  carried = false,
): DatedRaproRoomRow {
  return {
    report_date,
    room,
    status,
    carried_manual: carried,
    materialized: false,
  }
}

// Jeu fixe : statuts variés, liserés seuls, et un jour sans aucune ligne.
const JEU: DatedRaproRoomRow[] = [
  ligne('2026-11-23', 101, 'non_nettoyee'),
  ligne('2026-11-23', 102, 'refus'),
  ligne('2026-11-24', 101, 'nettoyee'),
  ligne('2026-11-25', 103, null, true),
  ligne('2026-11-26', 104, 'non_nettoyee'),
  ligne('2026-11-27', 104, 'rattrapage'),
  ligne('2026-11-28', 105, 'non_vendue'),
  ligne('2026-11-29', 106, 'non_nettoyee', true),
  ligne('2026-11-22', 999, 'refus'), // hors plage : ne doit compter nulle part
]

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('roulement du Rapprochement : sept jours, une lecture', () => {
  beforeEach(() => {
    selectCols.mockClear()
    filtres.mockClear()
    base = JEU
  })

  it('sept jours montés ensemble partent en UNE lecture de plage', async () => {
    const { result } = renderHook(
      () =>
        useQueries({
          queries: JOURS.map((d) => ({
            queryKey: raproKeys.day(d),
            queryFn: () => fetchDay(d),
          })),
        }),
      { wrapper },
    )
    await waitFor(() =>
      expect(result.current.every((q) => q.isSuccess)).toBe(true),
    )
    expect(selectCols).toHaveBeenCalledTimes(1)
    expect(filtres.mock.calls).toEqual([
      ['gte', 'report_date', '2026-11-23'],
      ['lte', 'report_date', '2026-11-29'],
    ])
  })

  it("chaque jour a exactement l'état qu'il a en lecture seule (référence indépendante)", async () => {
    const { result } = renderHook(
      () =>
        useQueries({
          queries: JOURS.map((d) => ({
            queryKey: raproKeys.day(d),
            queryFn: () => fetchDay(d),
          })),
        }),
      { wrapper },
    )
    await waitFor(() =>
      expect(result.current.every((q) => q.isSuccess)).toBe(true),
    )
    JOURS.forEach((jour, i) => {
      // Référence indépendante du chemin groupé : les lignes de CE jour seulement,
      // passées à la conversion pure d'un jour (toRaproDay).
      const lignesDuJour = JEU.filter((r) => r.report_date === jour)
      const attendu = toRaproDay(jour, lignesDuJour)
      const obtenu = result.current[i].data!
      expect(obtenu.reportDate).toBe(attendu.reportDate)
      expect([...obtenu.statuses]).toEqual([...attendu.statuses])
      expect([...obtenu.carriedManual]).toEqual([...attendu.carriedManual])
      expect([...obtenu.materialized]).toEqual([...attendu.materialized])
    })
  })
})
