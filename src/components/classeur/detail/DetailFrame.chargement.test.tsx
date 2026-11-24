// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'

import { TooltipProvider } from '#/components/ui/tooltip.tsx'

/*
 * Silhouette d'une page de détail : l'en-tête reprend celui de la page réelle
 * (Retour au chapitre, titre, puis le groupe d'actions à droite), et le
 * groupe est dessiné en silhouette, sans libellé inventé.
 */

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children: ReactNode }) => (
    <a href="#" {...props}>
      {children}
    </a>
  ),
}))
vi.mock('#/components/classeur/ChapterDrawer.tsx', () => ({
  ChapterDrawerButton: () => null,
}))

const { DetailSkeleton } =
  await import('#/components/classeur/detail/DetailFrame.tsx')

afterEach(cleanup)

describe('DetailSkeleton — en-tête de la page de détail', () => {
  it('garde Retour au chapitre et place un groupe d’actions en silhouette', () => {
    const { container } = render(
      <TooltipProvider>
        <DetailSkeleton retour={{ classeurId: '1', chapterId: '2' }} />
      </TooltipProvider>,
    )
    expect(
      screen.getByRole('link', { name: 'Retour au chapitre' }),
    ).toBeTruthy()

    const groupe = container.querySelector(
      '[aria-hidden="true"] > [data-slot="skeleton"]',
    )?.parentElement
    expect(groupe).toBeTruthy()
    expect(groupe!.querySelectorAll('[data-slot="skeleton"]').length).toBe(2)
    // Aucun bouton ni libellé d'action inventé pendant le chargement.
    expect(
      screen.queryByRole('button', { name: /Imprimer|Modifier/ }),
    ).toBeNull()
  })
})
