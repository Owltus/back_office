import { describe, expect, it } from 'vitest'

import { facturationKeys } from '#/lib/facturation/keys.ts'

// Valeurs figées : elles reproduisent EXACTEMENT les littéraux d'avant la factory.
describe('facturationKeys', () => {
  it('fige les valeurs de chaque clé', () => {
    expect(facturationKeys.all).toEqual(['facturation'])
    expect(facturationKeys.clouds()).toEqual(['facturation', 'clouds'])
    expect(facturationKeys.savoirGlobal()).toEqual([
      'facturation',
      'savoirGlobal',
    ])
    expect(facturationKeys.issuers()).toEqual(['facturation', 'issuers'])
    expect(facturationKeys.issuerCodes()).toEqual([
      'facturation',
      'issuerCodes',
    ])
    expect(facturationKeys.issuerDenylist()).toEqual([
      'facturation',
      'issuerDenylist',
    ])
    expect(facturationKeys.issuerMemory()).toEqual([
      'facturation',
      'issuerMemory',
    ])
    expect(facturationKeys.journal()).toEqual(['facturation', 'journal'])
    expect(facturationKeys.budgetLines()).toEqual([
      'facturation',
      'budgetLines',
    ])
    expect(facturationKeys.comptes()).toEqual(['facturation', 'comptes'])
    expect(facturationKeys.savoirEmetteur('abcd')).toEqual([
      'facturation',
      'clouds',
      'emetteur',
      'abcd',
    ])
    expect(facturationKeys.emplacementsTous()).toEqual([
      'facturation',
      'tampon',
    ])
    expect(facturationKeys.emplacements(['a', 'b'])).toEqual([
      'facturation',
      'tampon',
      'a',
      'b',
    ])
    expect(facturationKeys.sirensHotel()).toEqual([
      'facturation',
      'sirensHotel',
    ])
    expect(facturationKeys.depenses(null, null)).toEqual([
      'facturation',
      'depenses',
      null,
      null,
    ])
    expect(facturationKeys.depenses('2026-12-01', '2026-12-31')).toEqual([
      'facturation',
      'depenses',
      '2026-12-01',
      '2026-12-31',
    ])
  })
})
