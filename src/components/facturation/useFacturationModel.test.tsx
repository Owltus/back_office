// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'

import * as cloud from '#/lib/facturation/cloudService.ts'
import {
  LECTURES_ATELIER,
  useFacturationModel,
} from '#/components/facturation/useFacturationModel.ts'

/*
 * Lectures à la demande (plan prouver-allegement-lectures, étape 7) : chaque
 * consommateur ne lit que ce qu'il affiche. Le journal (fetchJournal) n'est
 * lu que par l'historique et la revue ; l'écran principal ne le lit jamais.
 */

vi.mock('#/lib/facturation/cloudService.ts', () => ({
  fetchClouds: vi.fn(async () => ({ perCode: {} })),
  fetchIssuers: vi.fn(async () => []),
  fetchIssuerCodes: vi.fn(async () => ({ perIssuer: {} })),
  fetchIssuerDenylist: vi.fn(async () => ({ perIssuer: {} })),
  fetchIssuerMemory: vi.fn(async () => ({ perIssuer: {} })),
  fetchJournal: vi.fn(async () => ({ entries: [] })),
  fetchBudgetLines: vi.fn(async () => []),
  fetchComptes: vi.fn(async () => []),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function monter(options?: Parameters<typeof useFacturationModel>[0]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const enveloppe = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  return renderHook(() => useFacturationModel(options), { wrapper: enveloppe })
}

describe('useFacturationModel — lectures à la demande', () => {
  it('l’écran principal ne lit jamais le journal', async () => {
    expect(LECTURES_ATELIER).not.toContain('journal')
    const { result } = monter({ lire: LECTURES_ATELIER })
    await waitFor(() => expect(result.current.chargement.pool).toBe(false))
    expect(cloud.fetchJournal).not.toHaveBeenCalled()
    expect(cloud.fetchComptes).toHaveBeenCalledTimes(1)
  })

  it('la galaxie ne lit que pool, émetteurs, codes et imputations', async () => {
    const { result } = monter({
      lire: ['pool', 'issuers', 'issuerCodes', 'budgetLines'],
    })
    await waitFor(() =>
      expect(result.current.chargement.budgetLines).toBe(false),
    )
    expect(cloud.fetchClouds).toHaveBeenCalledTimes(1)
    expect(cloud.fetchIssuers).toHaveBeenCalledTimes(1)
    expect(cloud.fetchIssuerCodes).toHaveBeenCalledTimes(1)
    expect(cloud.fetchBudgetLines).toHaveBeenCalledTimes(1)
    expect(cloud.fetchJournal).not.toHaveBeenCalled()
    expect(cloud.fetchIssuerDenylist).not.toHaveBeenCalled()
    expect(cloud.fetchIssuerMemory).not.toHaveBeenCalled()
    expect(cloud.fetchComptes).not.toHaveBeenCalled()
  })

  it('un dialogue fermé ne lit rien (actif: false)', async () => {
    monter({ actif: false, lire: ['journal', 'issuers'] })
    await new Promise((r) => setTimeout(r, 20))
    expect(cloud.fetchJournal).not.toHaveBeenCalled()
    expect(cloud.fetchIssuers).not.toHaveBeenCalled()
  })

  it('l’historique lit le journal une fois ouvert', async () => {
    const { result } = monter({ actif: true, lire: ['journal', 'issuers'] })
    await waitFor(() => expect(result.current.chargement.journal).toBe(false))
    expect(cloud.fetchJournal).toHaveBeenCalledTimes(1)
  })
})
