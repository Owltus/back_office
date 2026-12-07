import { describe, expect, it } from 'vitest'

import {
  construireBibliotheque,
  filtrerBibliotheque,
} from '#/lib/facturation/bibliotheque.ts'
import type { BudgetLine, JournalEntry } from '#/lib/facturation/types.ts'

const lignes: BudgetLine[] = [
  {
    code: 'FEMATERIEL',
    compte: '60632000',
    label: 'Consommable d’exploitation',
    category: 'Exploitation',
    hint: 'Produits d’entretien',
    tags: ['entretien'],
  },
  {
    code: 'FEMATERIEL',
    compte: '60621000',
    label: 'Consommable d’exploitation',
    category: 'Exploitation',
    hint: 'Linge',
    tags: ['entretien'],
  },
  {
    code: 'FEDEPLACET',
    compte: '',
    label: 'Voyages et déplacements',
    category: '',
    tags: [],
  },
]

const entree = (
  codes: string[],
  comptes: Record<string, string> = {},
): JournalEntry =>
  ({
    hash: Math.random().toString(),
    issuerKey: null,
    codes,
    comptes,
    deltas: {},
    learnedAt: '2026-12-07T08:00:00Z',
  }) as unknown as JournalEntry

describe('construireBibliotheque', () => {
  const sections = construireBibliotheque(
    lignes,
    [{ compte: '60632000', libelle: 'Produits d’entretien' }],
    { perIssuer: { bruneau: { FEMATERIEL: 6 }, seb: { FEMATERIEL: 1 } } },
    [{ name: 'bruneau', display: 'Bruneau', count: 6 }],
    [
      entree(['FEMATERIEL'], { FEMATERIEL: '60632000' }),
      entree(['FEMATERIEL', 'FEMATERIEL']),
    ],
  )

  it('range par section dans l’ordre du plan, un code une fois avec tous ses comptes', () => {
    expect(sections.map((s) => s.nom)).toEqual(['Exploitation', 'Autres'])
    const c = sections[0].codes[0]
    expect(c.comptes.map((x) => x.compte)).toEqual(['60632000', '60621000'])
    expect(c.comptes[0].libelle).toBe('Produits d’entretien')
    expect(c.comptes[1].libelle).toBe('')
  })

  it('compte les factures par code (une fois par facture) et par couple', () => {
    const c = sections[0].codes[0]
    expect(c.factures).toBe(2)
    expect(c.comptes[0].factures).toBe(1)
  })

  it('liste les fournisseurs, le plus fréquent d’abord, avec leur nom lisible', () => {
    expect(sections[0].codes[0].fournisseurs).toEqual([
      { nom: 'Bruneau', fois: 6 },
      { nom: 'seb', fois: 1 },
    ])
  })

  it('cherche sans accents, sur tous les mots, fournisseurs compris', () => {
    expect(filtrerBibliotheque(sections, 'deplacements')[0].codes[0].code).toBe(
      'FEDEPLACET',
    )
    expect(filtrerBibliotheque(sections, 'bruneau linge')).toHaveLength(1)
    expect(filtrerBibliotheque(sections, 'bruneau voyage')).toHaveLength(0)
    expect(filtrerBibliotheque(sections, '  ')).toBe(sections)
  })
})
