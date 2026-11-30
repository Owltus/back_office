// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'

import { useItem } from '#/components/classeur/hooks/useClasseur.ts'
import * as service from '#/lib/classeur/service.ts'

/*
 * Pages de détail (plan prouver-allegement-lectures, étape 7) : un élément
 * est lu seul (`fetchItem`). Le contenu du chapitre n'est jamais lu.
 */

vi.mock('#/lib/classeur/service.ts', async (importOriginal) => {
  const reel =
    await importOriginal<typeof import('#/lib/classeur/service.ts')>()
  return {
    ...reel,
    fetchItem: vi.fn(async () => ({ id: 7, title: 'Procédure', content: 'x' })),
    fetchChapterContent: vi.fn(async () => ({
      documents: [],
      tracking_sheets: [],
      signature_sheets: [],
      intercalaires: [],
    })),
    fetchContentParChapitres: vi.fn(async () => ({
      documents: [],
      tracking_sheets: [],
      signature_sheets: [],
      intercalaires: [],
    })),
  }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('useItem — un seul élément', () => {
  it('lit l’élément demandé et jamais le chapitre entier', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const enveloppe = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useItem('document', 7), {
      wrapper: enveloppe,
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(service.fetchItem).toHaveBeenCalledWith('document', 7)
    expect(result.current.data).toMatchObject({ id: 7, title: 'Procédure' })
    expect(service.fetchChapterContent).not.toHaveBeenCalled()
    expect(service.fetchContentParChapitres).not.toHaveBeenCalled()
  })
})
