// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import { TooltipProvider } from '#/components/ui/tooltip.tsx'

/*
 * Corps de l'accueil d'un classeur pendant le chargement : il ne doit ni
 * affirmer de vide, ni montrer d'actions réelles avant les données. Il reprend
 * les sections et le nombre de lignes que l'accueil affichera (silhouettes).
 */

const etat = vi.hoisted(() => ({
  pending: true,
  erreur: false,
  canWrite: true,
  page: 'ecriture' as 'lecture' | 'ecriture' | 'gestion',
}))

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))
vi.mock('#/lib/classeur/service.ts', () => ({
  softDeleteClasseur: vi.fn(),
  fetchCorbeille: vi.fn(),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: unknown }) => children,
  useNavigate: () => vi.fn(),
}))
vi.mock('#/components/classeur/ChapterDrawer.tsx', () => ({
  ChapterDrawerButton: () => null,
}))
vi.mock('#/components/classeur/dialogs/AccesClasseurDialog.tsx', () => ({
  AccesClasseurDialog: () => null,
}))
vi.mock('#/components/classeur/dialogs/ChapterDialog.tsx', () => ({
  ChapterDialog: () => null,
}))
vi.mock('#/components/classeur/dialogs/ClasseurDialog.tsx', () => ({
  ClasseurDialog: () => null,
}))
vi.mock('#/components/classeur/hooks/useDroitsClasseur.ts', () => ({
  useDroitsClasseur: () => ({
    canWrite: etat.canWrite,
    canManage: false,
    pret: !etat.pending,
  }),
  useDroitsPageClasseur: () => ({ page: etat.page }),
}))
vi.mock('#/components/classeur/hooks/useClasseur.ts', () => ({
  useClasseur: () =>
    etat.pending
      ? { data: undefined, isPending: true, isError: false, error: null }
      : etat.erreur
        ? {
            data: undefined,
            isPending: false,
            isError: true,
            error: new Error('réseau'),
          }
        : {
            data: {
              id: 24,
              name: 'Essai',
              icon: 'BookOpen',
              etablissement: '',
              etablissement_complement: '',
              visibilite: 'public',
              couleur: 'violet',
            },
            isPending: false,
            isError: false,
            error: null,
          },
  useChapters: () => ({ data: [], isPending: false, isError: false }),
  useClasseurContent: () =>
    etat.pending
      ? { data: undefined, isPending: true, isError: false, error: null }
      : {
          data: {
            chapters: [],
            content: {
              documents: [],
              tracking_sheets: [],
              signature_sheets: [],
              intercalaires: [],
            },
          },
          isPending: false,
          isError: false,
          error: null,
        },
  useInvaliderClasseur: () => vi.fn(),
}))

const { ClasseurDashboard } =
  await import('#/components/classeur/ClasseurDashboard.tsx')

function monter() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <ClasseurDashboard
          classeurId={24}
          onSommaire={vi.fn()}
          onExporterPdf={vi.fn()}
          onImprimerModifies={vi.fn()}
          onEchange={vi.fn()}
          onExporterMarkdown={vi.fn()}
          onHistorique={vi.fn()}
          onImages={vi.fn()}
          onCorbeille={vi.fn()}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

/** Les lignes d'une section, sans leur contenu : ses enfants directs. */
function lignesDe(section: Element): number {
  return section.children[1]?.children.length ?? -1
}

afterEach(() => {
  cleanup()
  etat.pending = true
  etat.erreur = false
  etat.canWrite = true
  etat.page = 'ecriture'
})

describe('ClasseurDashboard — corps pendant le chargement', () => {
  it('reprend les sections et le nombre de lignes de l’accueil, sans actions réelles', () => {
    const { container } = monter()
    const busy = container.querySelector('[aria-busy="true"]')
    expect(busy).not.toBeNull()

    const sections = [...container.querySelectorAll('[data-section-actions]')]
    expect(sections.map((s) => s.querySelector('h2')?.textContent)).toEqual([
      'Contenu',
      'Imprimer',
      'Fichiers',
      'Historique et sécurité',
    ])
    // Contenu : Nouveau chapitre + Images. Imprimer : PDF, Sommaire,
    // Documents modifiés. Fichiers : Échange, Markdown. Historique :
    // Points de restauration + Corbeille (droit d'écriture).
    expect(sections.map(lignesDe)).toEqual([2, 3, 2, 2])

    expect(
      screen.queryByRole('button', { name: /Classeur complet/ }),
    ).toBeNull()
    expect(screen.queryByText('Nouveau chapitre')).toBeNull()
  })

  it('page en lecture : aucune ligne d’écriture réservée (Nouveau chapitre, Corbeille)', () => {
    etat.canWrite = false
    etat.page = 'lecture'
    const { container } = monter()
    const sections = [...container.querySelectorAll('[data-section-actions]')]
    // Contenu : Images seule. Historique : Points de restauration seul.
    expect(sections[0]?.querySelector('h2')?.textContent).toBe('Contenu')
    expect(lignesDe(sections[0]!)).toBe(1)
    expect(lignesDe(sections[3]!)).toBe(1)
  })

  it('une erreur de lecture ne laisse pas de squelette : le corps réel reprend', () => {
    etat.pending = false
    etat.erreur = true
    const { container } = monter()
    expect(container.querySelector('[aria-busy="true"]')).toBeNull()
    expect(screen.getByText('Nouveau chapitre')).toBeTruthy()
  })

  it('une fois chargé, le corps réel remplace la silhouette', () => {
    etat.pending = false
    const { container } = monter()
    expect(container.querySelector('[aria-busy="true"]')).toBeNull()
    expect(
      screen.getByRole('button', { name: /Classeur complet/ }),
    ).toBeTruthy()
  })
})
