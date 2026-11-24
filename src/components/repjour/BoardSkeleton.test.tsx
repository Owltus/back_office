// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

const droits = vi.hoisted(() => ({ pages: new Set<string>() }))

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))
vi.mock('#/components/auth/AuthContext.tsx', () => ({
  useAuth: () => ({
    can: (page: string) => droits.pages.has(page),
  }),
}))

import { BoardSkeleton } from '#/components/repjour/BoardSkeleton.tsx'

/*
 * Bande de synthèse du squelette : un bloc par page accessible (PDJ 4 tuiles,
 * Parking 3, Rapro 4), rien pour une page sans droit. Les 4 tuiles de la
 * rangée du haut sont toujours là.
 */
describe('BoardSkeleton, bande de synthèse selon les droits', () => {
  afterEach(() => {
    cleanup()
    droits.pages.clear()
  })

  it('sans aucun droit, n’affiche aucun bloc de bande', () => {
    const { container } = render(<BoardSkeleton />)
    expect(container.querySelectorAll('section').length).toBe(0)
    expect(container.querySelectorAll('.stat-tile').length).toBe(4)
  })

  it('n’affiche que le bloc des pages accordées', () => {
    droits.pages.add('pdj')
    const { container } = render(<BoardSkeleton />)
    expect(container.querySelectorAll('section > div').length).toBe(1)
    expect(container.querySelectorAll('.stat-tile').length).toBe(4 + 4)
  })

  it('affiche les trois blocs quand toutes les pages sont accordées', () => {
    droits.pages.add('pdj')
    droits.pages.add('parking')
    droits.pages.add('rapro')
    const { container } = render(<BoardSkeleton />)
    expect(container.querySelectorAll('section > div').length).toBe(3)
    expect(container.querySelectorAll('.stat-tile').length).toBe(4 + 4 + 3 + 4)
  })
})
