// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '#/components/ui/tooltip.tsx'
import type * as ModPlanning from '#/components/planning/hooks/usePlanning.ts'
import { AidePlanningContenu } from '#/components/planning/AidePlanningContenu.tsx'
import { hotelDemo } from '#/lib/planning/test/hotelDemo.ts'
import { lireRegles } from '#/lib/planning/reglesEtablissement.ts'
import type { RegleEtablissement } from '#/lib/planning/reglesEtablissement.ts'

/*
 * Garde-fou du texte de l'aide (étape 3.4 de organisation-base-2026-11-29) :
 * le rendu HTML complet de l'aide est figé dans un snapshot. Il échoue dès
 * qu'un mot, une classe ou une structure change. Si le changement est voulu,
 * relire le diff du snapshot puis `pnpm exec vitest run -u` sur ce fichier.
 * Le snapshot a été contrôlé identique au rendu de l'ancien composant
 * (`AidePlanningContenu.tsx` avant l'extraction du texte dans `aide/`).
 */

vi.mock('#/lib/supabase.ts', () => ({ supabase: {} }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...p }: { children: React.ReactNode }) => (
    <a {...p}>{children}</a>
  ),
  useNavigate: () => vi.fn(),
}))
vi.mock(
  '#/components/planning/hooks/usePlanning.ts',
  async (importOriginal) => ({
    ...(await importOriginal<typeof ModPlanning>()),
    useDroitsPlanning: () => ({
      pret: true,
      lire: true,
      ecrire: false,
      gerer: false,
    }),
    useAujourdhui: () => '2026-11-02',
    useReferentiel: () => ({ data: hotelDemo('2026-11-02').referentiel }),
  }),
)

const demo = hotelDemo('2026-11-02').referentiel
const defaut = lireRegles(null)

function rendre(p: Record<string, unknown>) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <AidePlanningContenu {...p} />
    </TooltipProvider>,
  )
}

const texte = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

describe('AidePlanningContenu : rendu figé', () => {
  it('rendu complet, réglages par défaut, avec les postes de l’hôtel', () => {
    const html = rendre({
      gestes: ['Clic : modifier le jour', 'Ctrl+Z : annuler'],
      regles: defaut,
      postes: demo.postes,
      horaires: demo.horaires,
    })
    expect(html).toMatchSnapshot()
  })

  it('rendu sans aucun paramètre (repli sur les règles par défaut)', () => {
    expect(texte(rendre({}))).toMatchSnapshot()
  })

  // Les branches conditionnelles du texte : chacune doit rester lisible.
  const variantes: Record<string, RegleEtablissement> = {
    rythme_souple: {
      ...defaut,
      repos: {
        ...defaut.repos,
        deuxReposDeSuite: 'souhaite',
        rythmeStrict: false,
        jourIsole: 'a_eviter',
      },
    },
    sans_regles_strictes: {
      ...defaut,
      repos: {
        ...defaut.repos,
        deuxReposDeSuite: 'aucune',
        jourIsole: 'aucune',
        rythmeStrict: false,
      },
      contrats: {
        ...defaut.contrats,
        journees: [{ minutesHebdo: 32 * 60, durees: [8 * 60], courtesMax: 0 }],
      },
    },
  }
  for (const [nom, R] of Object.entries(variantes)) {
    it(`variante ${nom} : texte figé`, () => {
      expect(
        texte(rendre({ regles: R, postes: demo.postes })),
      ).toMatchSnapshot()
    })
  }

  it('le sommaire garde les treize parties, dans l’ordre', () => {
    const html = rendre({ regles: defaut })
    const titres = [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map(
      (m) => m[1],
    )
    expect(titres).toHaveLength(13)
    expect(titres[0]).toBe('Vue d’ensemble')
    expect(titres.at(-1)).toBe('Qui peut faire quoi')
  })
})
