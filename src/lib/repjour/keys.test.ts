import { describe, expect, it } from 'vitest'

import { repjourKeys } from '#/lib/repjour/keys.ts'

// Valeurs figées : elles reproduisent EXACTEMENT les littéraux d'avant la factory.
describe('repjourKeys', () => {
  it('fige les valeurs de chaque clé', () => {
    expect(repjourKeys.all).toEqual(['repjour'])
    expect(repjourKeys.dashboard('2026-11-29')).toEqual([
      'repjour',
      'dashboard',
      '2026-11-29',
    ])
    expect(repjourKeys.analytiqueAnnuelle(2026)).toEqual([
      'repjour',
      'analytique-annuelle',
      2026,
    ])
    expect(repjourKeys.yearAnalytics()).toEqual(['repjour', 'year-analytics'])
    expect(repjourKeys.analytiqueMensuelle(2026, 11)).toEqual([
      'repjour',
      'analytique-mensuelle',
      2026,
      11,
    ])
  })
})
