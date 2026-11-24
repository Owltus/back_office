// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { TooltipProvider } from '#/components/ui/tooltip.tsx'
import type { Moi } from '#/lib/classeur/droits.ts'

/*
 * Silhouette de la liste des classeurs pendant le chargement : le nombre de
 * tableaux suit les droits, et ne compte les sections réservées à l'admin ou à
 * la gestion qu'une fois la page connue.
 */

const etat = vi.hoisted(() => ({
  moi: { page: null, userId: null, admin: false } as Moi,
}))

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))
vi.mock('#/lib/classeur/service.ts', () => ({
  rangerClasseur: vi.fn(),
  softDeleteClasseur: vi.fn(),
}))
vi.mock('#/components/classeur/hooks/useDroitsClasseur.ts', () => ({
  useDroitsPageClasseur: () => ({
    page: etat.moi.page,
    moi: etat.moi,
    canCreate: etat.moi.page !== null && etat.moi.page !== 'lecture',
    canManage: etat.moi.page === 'gestion',
    canReorderList: etat.moi.page === 'gestion',
  }),
  usePersonnesClasseur: () => ({ isPending: true, data: undefined }),
}))
vi.mock('#/components/classeur/hooks/useClasseur.ts', () => ({
  useClasseurs: () => ({
    isPending: true,
    isSuccess: false,
    isError: false,
    data: undefined,
  }),
  useStatsClasseurs: () => ({
    isPending: true,
    isError: false,
    data: undefined,
  }),
  useReorderClasseurs: () => ({ mutate: vi.fn(), isError: false }),
  useRangerClasseur: () => ({ mutate: vi.fn(), isError: false }),
  useInvaliderClasseur: () => vi.fn(),
}))
vi.mock('#/components/classeur/dialogs/ClasseurDialog.tsx', () => ({
  ClasseurDialog: () => null,
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a>,
  useNavigate: () => vi.fn(),
}))

const { ClasseurList, sectionsDuChargement } =
  await import('#/components/classeur/ClasseurList.tsx')

function rendre() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <ClasseurList />
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  etat.moi = { page: null, userId: null, admin: false }
})

describe('sectionsDuChargement', () => {
  it('droits pas encore lus : seules les deux sections toujours visibles', () => {
    expect(
      sectionsDuChargement({ page: null, userId: 'moi', admin: true }),
    ).toBe(2)
  })

  it('droits lus : le nombre de sections de la page (admin, gestion)', () => {
    expect(
      sectionsDuChargement({ page: 'ecriture', userId: 'moi', admin: false }),
    ).toBe(2)
    // La gestion (et l'admin, qui l'a toujours) ajoute la section Gestion ;
    // l'admin ajoute aussi « Privés des autres ».
    expect(
      sectionsDuChargement({ page: 'gestion', userId: 'moi', admin: false }),
    ).toBe(3)
    expect(
      sectionsDuChargement({ page: 'ecriture', userId: 'moi', admin: true }),
    ).toBe(4)
  })
})

describe('ClasseurList — silhouette pendant le chargement', () => {
  it('droits non lus : deux tableaux, même pour un admin', () => {
    etat.moi = { page: null, userId: 'moi', admin: true }
    const { container } = rendre()
    expect(container.querySelectorAll('thead').length).toBe(2)
  })

  it('droits lus, admin : quatre tableaux', () => {
    etat.moi = { page: 'ecriture', userId: 'moi', admin: true }
    const { container } = rendre()
    expect(container.querySelectorAll('thead').length).toBe(4)
  })

  it('droits lus, gestion sans admin : trois tableaux', () => {
    etat.moi = { page: 'gestion', userId: 'moi', admin: false }
    const { container } = rendre()
    expect(container.querySelectorAll('thead').length).toBe(3)
  })
})
