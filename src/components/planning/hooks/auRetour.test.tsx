// @vitest-environment jsdom
import type { ReactNode } from 'react'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'

import {
  AGE_PERIME_MS,
  ECART_RETOUR_MS,
  useRelireAuRetour,
} from '#/components/planning/hooks/auRetour.ts'

/*
 * Relecture au retour sur l'onglet. Oracles :
 * - visibilitychange et focus ensemble = UNE relecture au plus (écart 2 s) ;
 * - une lecture planning lue il y a moins de 60 s n'est PAS relue ;
 * - une lecture périmée (plus de 60 s) est relue ;
 * - les lectures hors planning ne sont jamais relues.
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function monter(staleTime = Infinity) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime } },
  })
  const planning = vi.fn(() => Promise.resolve(1))
  const autre = vi.fn(() => Promise.resolve(2))
  const enveloppe = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  renderHook(
    () => {
      useRelireAuRetour()
      useRelireAuRetour()
      useQuery({ queryKey: ['planning', 'essai'], queryFn: planning })
      useQuery({ queryKey: ['parking', 'essai'], queryFn: autre })
    },
    { wrapper: enveloppe },
  )
  return { planning, autre }
}

const revenir = () =>
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })

const attendre = () => new Promise((r) => setTimeout(r, 20))

describe('useRelireAuRetour', () => {
  it('une donnée fraîche (moins de 60 s) n est pas relue au retour', async () => {
    let maintenant = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => maintenant)
    const { planning, autre } = monter()
    await waitFor(() => expect(planning).toHaveBeenCalledTimes(1))
    expect(autre).toHaveBeenCalledTimes(1)

    maintenant += AGE_PERIME_MS - 1
    revenir()
    await attendre()
    expect(planning).toHaveBeenCalledTimes(1)
    expect(autre).toHaveBeenCalledTimes(1)
  })

  it('une donnée périmée (plus de 60 s) est relue, une seule fois par retour, hors planning jamais', async () => {
    let maintenant = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => maintenant)
    const { planning, autre } = monter()
    await waitFor(() => expect(planning).toHaveBeenCalledTimes(1))

    maintenant += AGE_PERIME_MS
    revenir()
    await waitFor(() => expect(planning).toHaveBeenCalledTimes(2))
    await attendre()
    expect(planning).toHaveBeenCalledTimes(2)
    expect(autre).toHaveBeenCalledTimes(1)
  })

  it('écart de 2 s entre deux retours : pas de seconde relecture', async () => {
    let maintenant = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => maintenant)
    const { planning } = monter()
    await waitFor(() => expect(planning).toHaveBeenCalledTimes(1))

    maintenant += AGE_PERIME_MS
    revenir()
    await waitFor(() => expect(planning).toHaveBeenCalledTimes(2))

    // Même donnée, de nouveau périmée (même instant pour le client), mais
    // moins de 2 s après la dernière relecture.
    maintenant += ECART_RETOUR_MS - 1
    revenir()
    await attendre()
    expect(planning).toHaveBeenCalledTimes(2)
  })

  it('onglet caché : rien', async () => {
    let maintenant = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => maintenant)
    const { planning } = monter()
    await waitFor(() => expect(planning).toHaveBeenCalledTimes(1))
    maintenant += AGE_PERIME_MS
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    revenir()
    await attendre()
    expect(planning).toHaveBeenCalledTimes(1)
  })
})
