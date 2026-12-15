// @vitest-environment jsdom
import type { ReactNode } from 'react'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'

import type { DonneesShifts } from '#/lib/planning/service.ts'
import type { Affectation } from '#/lib/planning/types.ts'

/*
 * Écriture d'une case de la grille (2026-12-15, « ce n'est pas fluide »).
 * Oracle : la demande. Un geste ne relit que ses semaines (la lecture de
 * Ctrl+Z), jamais le cache entier ni les réglages ; deux gestes rapides
 * s'enchaînent au lieu d'être refusés ; la case change tout de suite.
 */

let base: DonneesShifts = { affectations: [], absences: [] }
const service = vi.hoisted(() => ({
  fetchShifts: vi.fn(),
  restaurerCases: vi.fn(),
  fetchReferentiel: vi.fn(),
  fetchSemaine: vi.fn(),
  fetchSemainePourGeneration: vi.fn(),
  fetchEtatSemaine: vi.fn(),
  appliquerGeneration: vi.fn(),
}))
vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))
vi.mock('#/lib/planning/service.ts', () => service)
vi.mock('#/lib/planning/solveur.ts', () => ({
  CalculArrete: class extends Error {},
  resoudre: vi.fn(),
}))
vi.mock('#/components/auth/AuthContext.tsx', () => ({
  useAuth: () => ({ can: () => true, permsResolved: true }),
}))

const { useEcritureGrille, validationAttendue } =
  await import('#/components/planning/hooks/usePlanning.ts')
const { viderHistorique, peutAnnuler } =
  await import('#/lib/planning/annulation.ts')

const LUNDI = '2026-12-07'
const CLE = ['planning', 'mois', LUNDI, 1] as const
const REF = ['planning', 'referentiel'] as const
const shift = (id: number, champs: Partial<Affectation> = {}): Affectation => ({
  id,
  lundi: LUNDI,
  salarie_id: id,
  poste_id: 1,
  jour: 0,
  horaire_id: 3,
  debut: '07:00',
  fin: '15:45',
  pause: 45,
  epinglee: false,
  ...champs,
})

const lectureCache = vi.fn(async () => structuredClone(base))
const lectureRef = vi.fn(async () => ({ n: 1 }))

function monter() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const r = renderHook(
    () => {
      const cache = useQuery({ queryKey: CLE, queryFn: lectureCache })
      useQuery({ queryKey: REF, queryFn: lectureRef })
      return { cache, grille: useEcritureGrille([LUNDI], CLE) }
    },
    { wrapper },
  )
  return { ...r, client }
}
const valides = (d: DonneesShifts | undefined) =>
  d?.affectations.map((a) => a.epinglee)

beforeEach(() => {
  base = { affectations: [shift(1), shift(2)], absences: [] }
  service.fetchShifts.mockImplementation(async () => structuredClone(base))
  lectureCache.mockClear()
  lectureRef.mockClear()
  viderHistorique()
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('useEcritureGrille', () => {
  it('un geste : ses semaines relues, ni le cache entier ni les réglages', async () => {
    const { result, client } = monter()
    await waitFor(() => expect(result.current.cache.data).toBeDefined())
    expect(lectureCache).toHaveBeenCalledTimes(1)

    let r: { ok: boolean } | undefined
    await act(async () => {
      r = await result.current.grille.ecrire(async () => {
        base.affectations[0].epinglee = true
      })
    })
    expect(r?.ok).toBe(true)
    expect(valides(client.getQueryData<DonneesShifts>(CLE))).toEqual([
      true,
      false,
    ])
    // Avant et après (Ctrl+Z), rien d'autre.
    expect(service.fetchShifts).toHaveBeenCalledTimes(2)
    expect(lectureCache).toHaveBeenCalledTimes(1)
    expect(lectureRef).toHaveBeenCalledTimes(1)
    expect(peutAnnuler()).toBe(true)
  })

  it('deux gestes rapides s’enchaînent, dans l’ordre', async () => {
    const { result, client } = monter()
    await waitFor(() => expect(result.current.cache.data).toBeDefined())
    const ordre: string[] = []
    let liberer = () => {}
    const attente = new Promise<void>((ok) => (liberer = ok))
    let a: Promise<{ ok: boolean }>
    let b: Promise<{ ok: boolean }>
    act(() => {
      a = result.current.grille.ecrire(async () => {
        ordre.push('a début')
        await attente
        base.affectations[0].epinglee = true
        ordre.push('a fin')
      })
      b = result.current.grille.ecrire(async () => {
        ordre.push('b')
        base.affectations[1].epinglee = true
      })
    })
    expect(result.current.grille.enCours()).toBe(true)
    await waitFor(() => expect(ordre).toEqual(['a début']))
    liberer()
    await act(async () => {
      expect((await a).ok && (await b).ok).toBe(true)
    })
    expect(ordre).toEqual(['a début', 'a fin', 'b'])
    expect(valides(client.getQueryData<DonneesShifts>(CLE))).toEqual([
      true,
      true,
    ])
    expect(result.current.grille.enCours()).toBe(false)
  })

  it('la case change tout de suite, et reste pendant le geste d’avant', async () => {
    const { result, client } = monter()
    await waitFor(() => expect(result.current.cache.data).toBeDefined())
    let liberer = () => {}
    const attente = new Promise<void>((ok) => (liberer = ok))
    let a: Promise<unknown>
    let b: Promise<unknown>
    act(() => {
      a = result.current.grille.ecrire(async () => {
        base.affectations[0].epinglee = true
      })
      b = result.current.grille.ecrire(
        async () => {
          await attente
          base.affectations[1].epinglee = true
        },
        'Refusé',
        { optimiste: validationAttendue(LUNDI, 2, 0, true) },
      )
    })
    // Tout de suite, avant toute écriture.
    expect(valides(client.getQueryData<DonneesShifts>(CLE))).toEqual([
      false,
      true,
    ])
    // La relecture du premier geste ne contient pas le second : il reste.
    await act(async () => {
      await a
    })
    expect(valides(client.getQueryData<DonneesShifts>(CLE))).toEqual([
      true,
      true,
    ])
    liberer()
    await act(async () => {
      await b
    })
    expect(valides(client.getQueryData<DonneesShifts>(CLE))).toEqual([
      true,
      true,
    ])
  })

  it('écriture refusée : la case revient, le message est rendu', async () => {
    const { result, client } = monter()
    await waitFor(() => expect(result.current.cache.data).toBeDefined())
    let r: { ok: boolean; message?: string } | undefined
    await act(async () => {
      r = await result.current.grille.ecrire(
        async () => {
          throw new Error('refus')
        },
        'Validation impossible',
        { optimiste: validationAttendue(LUNDI, 1, 0, true) },
      )
    })
    expect(r?.ok).toBe(false)
    expect(r?.message).toContain('Validation impossible')
    expect(valides(client.getQueryData<DonneesShifts>(CLE))).toEqual([
      false,
      false,
    ])
  })

  it('lecture d’après impossible : le cache est relu en entier', async () => {
    const { result, client } = monter()
    await waitFor(() => expect(result.current.cache.data).toBeDefined())
    service.fetchShifts
      .mockResolvedValueOnce(structuredClone(base))
      .mockRejectedValueOnce(new Error('réseau'))
    await act(async () => {
      await result.current.grille.ecrire(async () => {
        base.affectations[0].epinglee = true
      })
    })
    await waitFor(() => expect(lectureCache).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(valides(client.getQueryData<DonneesShifts>(CLE))).toEqual([
        true,
        false,
      ]),
    )
  })

  it('les réglages ne sont relus que sur demande (cadenas)', async () => {
    const { result } = monter()
    await waitFor(() => expect(result.current.cache.data).toBeDefined())
    await act(async () => {
      await result.current.grille.ecrire(async () => undefined, 'x', {
        referentiel: true,
      })
    })
    await waitFor(() => expect(lectureRef).toHaveBeenCalledTimes(2))
  })
})
