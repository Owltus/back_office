// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const etat = vi.hoisted(() => ({ fetchRooms: vi.fn() }))

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))
vi.mock('#/components/auth/AuthContext.tsx', () => ({
  useAuth: () => ({ can: () => true }),
}))
vi.mock('#/lib/literie/service.ts', () => ({
  fetchRooms: etat.fetchRooms,
  toggleBedding: vi.fn(),
}))
vi.mock('#/components/literie/BabyCotBoard.tsx', () => ({
  BabyCotBoard: () => <div data-testid="planning-lits" />,
}))

import { LiterieBoard } from '#/components/literie/LiterieBoard.tsx'

function rendre() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <LiterieBoard />
    </QueryClientProvider>,
  )
}

describe('LiterieBoard, chargement des chambres', () => {
  afterEach(() => {
    cleanup()
    etat.fetchRooms.mockReset()
  })

  it('affiche le squelette pendant le chargement', () => {
    etat.fetchRooms.mockReturnValue(new Promise(() => {}))
    const { container } = rendre()
    expect(container.querySelector('.animate-pulse')).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('remplace le squelette par le message d’échec, sans grille vide', async () => {
    etat.fetchRooms.mockRejectedValue(new Error('réseau'))
    const { container } = rendre()
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'Impossible de charger les chambres',
      ),
    )
    expect(container.querySelector('.animate-pulse')).toBeNull()
    expect(container.querySelector('.literie-room')).toBeNull()
  })
})
