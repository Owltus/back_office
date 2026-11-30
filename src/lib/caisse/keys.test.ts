import { describe, expect, it } from 'vitest'

import { partialMatchKey } from '@tanstack/react-query'

import { caisseKeys, clesApresDecision } from '#/lib/caisse/keys.ts'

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

describe('caisseKeys : vue mensuelle et invalidation après décision', () => {
  it('la clé du mois a ses valeurs figées et reste sous le préfixe de l’année', () => {
    expect(caisseKeys.analyticsMonth(2026, 11)).toEqual([
      'caisse',
      'analytics',
      2026,
      'mois',
      11,
    ])
    expect(
      partialMatchKey(
        caisseKeys.analyticsMonth(2026, 11),
        caisseKeys.analytics(2026),
      ),
    ).toBe(true)
  })

  it('la clé d’un mois ne suit PAS les autres années', () => {
    expect(
      partialMatchKey(
        caisseKeys.analyticsMonth(2025, 11),
        caisseKeys.analytics(2026),
      ),
    ).toBe(false)
  })

  it('après une décision : liste des validés + analytique de la seule année', () => {
    const cles = clesApresDecision('2026-11-29')
    expect(cles).toEqual([
      caisseKeys.validatedRecent(),
      caisseKeys.analytics(2026),
    ])
    // Le mois et l'année de la feuille sont périmés ; les autres années non.
    expect(
      cles.some((c) => partialMatchKey(caisseKeys.analyticsMonth(2026, 11), c)),
    ).toBe(true)
    expect(
      cles.some((c) => partialMatchKey(caisseKeys.analyticsMonth(2025, 11), c)),
    ).toBe(false)
  })

  it('après une décision, les bornes et le report de fond ne sont pas périmés', () => {
    const cles = clesApresDecision('2026-11-29')
    expect(cles.some((c) => partialMatchKey(caisseKeys.oldest(), c))).toBe(
      false,
    )
    expect(
      cles.some((c) =>
        partialMatchKey(caisseKeys.prev('2026-11-29', 'soir'), c),
      ),
    ).toBe(false)
  })
})
