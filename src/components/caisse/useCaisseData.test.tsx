// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'

/*
 * Garde `ready` du hook de caisse : la page ne s'ouvre pas tant que la feuille,
 * le report du fond (feuille précédente) et les cautions ne sont pas LUS. Une
 * caution en attente afficherait un fond de caisse faux (150 € sans caution).
 */

const service = vi.hoisted(() => ({
  fetchSheet: vi.fn(() => Promise.resolve(null)),
  fetchPreviousSheet: vi.fn(() => Promise.resolve(null)),
  fetchCautionsPeriode: vi.fn(() => Promise.resolve([])),
  fetchOldestSlot: vi.fn(() => Promise.resolve(null)),
  fetchRecentValidatedSlots: vi.fn(() => Promise.resolve([])),
}))

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))
vi.mock('#/lib/caisse/service.ts', () => service)
vi.mock('#/lib/pdj/service.ts', () => ({
  fetchOldestServiceDate: vi.fn(() => Promise.resolve(null)),
}))

import { useCaisseData } from '#/components/caisse/useCaisseData.ts'

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const args = {
  now: new Date('2026-11-29T15:00:00'),
  selectedDate: '2026-11-29',
  selectedShift: 'matin' as const,
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('useCaisseData — garde ready', () => {
  it('reste non prête tant que les cautions ne sont pas lues', async () => {
    service.fetchCautionsPeriode.mockImplementationOnce(
      () => new Promise<never>(() => {}),
    )
    const { result } = renderHook(() => useCaisseData(args), { wrapper })
    await waitFor(() => expect(result.current.sheet).toBeNull())
    expect(result.current.ready).toBe(false)
  })

  it('devient prête une fois feuille, report et cautions lus', async () => {
    const { result } = renderHook(() => useCaisseData(args), { wrapper })
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.needsCarry).toBe(true)
    expect(result.current.cautions).toEqual([])
  })
})
