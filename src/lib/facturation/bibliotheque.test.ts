import { describe, expect, it } from 'vitest'

import {
  construireBibliotheque,
  filtrerBibliotheque,
} from '#/lib/facturation/bibliotheque.ts'
import type { BudgetLine } from '#/lib/facturation/types.ts'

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

describe('construireBibliotheque', () => {
  const sections = construireBibliotheque(lignes, [
    { compte: '60632000', libelle: 'Produits d’entretien' },
  ])

  it('range par section dans l’ordre du plan, un code une fois avec tous ses comptes', () => {
    expect(sections.map((s) => s.nom)).toEqual(['Exploitation', 'Autres'])
    const c = sections[0].codes[0]
    expect(c.comptes.map((x) => x.compte)).toEqual(['60632000', '60621000'])
    expect(c.comptes[0].libelle).toBe('Produits d’entretien')
    expect(c.comptes[1].libelle).toBe('')
    expect(sections[1].codes[0].comptes).toEqual([])
  })

  it('cherche sans accents, sur tous les mots', () => {
    expect(filtrerBibliotheque(sections, 'deplacements')[0].codes[0].code).toBe(
      'FEDEPLACET',
    )
    expect(filtrerBibliotheque(sections, 'entretien linge')).toHaveLength(1)
    expect(filtrerBibliotheque(sections, 'linge voyage')).toHaveLength(0)
    expect(filtrerBibliotheque(sections, '  ')).toBe(sections)
  })
})
