import { describe, expect, it } from 'vitest'

import { caisseKeys } from '#/lib/caisse/keys.ts'

// Valeurs figées : elles reproduisent EXACTEMENT les littéraux d'avant la factory.
describe('caisseKeys', () => {
  it('fige les valeurs de chaque clé', () => {
    expect(caisseKeys.all).toEqual(['caisse'])
    expect(caisseKeys.analytics()).toEqual(['caisse', 'analytics'])
    expect(caisseKeys.cautions()).toEqual(['caisse', 'cautions'])
    expect(caisseKeys.oldest()).toEqual(['caisse', 'oldest'])
    expect(caisseKeys.validatedRecent()).toEqual(['caisse', 'validated-recent'])
    expect(caisseKeys.sheet('2026-11-29', 'matin')).toEqual([
      'caisse',
      'sheet',
      '2026-11-29',
      'matin',
    ])
    expect(caisseKeys.prev('2026-11-29', 'soir')).toEqual([
      'caisse',
      'prev',
      '2026-11-29',
      'soir',
    ])
  })
})
