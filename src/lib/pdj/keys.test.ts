import { describe, expect, it } from 'vitest'

import { pdjKeys } from '#/lib/pdj/keys.ts'

// Valeurs figées : elles reproduisent EXACTEMENT les littéraux d'avant la factory.
describe('pdjKeys', () => {
  it('fige les valeurs de chaque clé', () => {
    expect(pdjKeys.all).toEqual(['pdj'])
    expect(pdjKeys.dates()).toEqual(['pdj', 'dates'])
    expect(pdjKeys.dayAll()).toEqual(['pdj', 'day'])
    expect(pdjKeys.day('2026-11-29')).toEqual(['pdj', 'day', '2026-11-29'])
    expect(pdjKeys.externals('2026-11-29')).toEqual([
      'pdj',
      'externals',
      '2026-11-29',
    ])
    expect(pdjKeys.externals(2026)).toEqual(['pdj', 'externals', 2026])
    expect(pdjKeys.addonAll()).toEqual(['pdj', 'addon-all'])
    expect(pdjKeys.addonDay('2026-11-29')).toEqual([
      'pdj',
      'addon-day',
      '2026-11-29',
    ])
    expect(pdjKeys.analytics(2026)).toEqual(['pdj', 'analytics', 2026])
    expect(pdjKeys.analyticsMonth(2026, 11)).toEqual([
      'pdj',
      'analytics',
      'month',
      2026,
      11,
    ])
    expect(pdjKeys.aggRange('2026-01-01', '2026-11-29')).toEqual([
      'pdj',
      'agg-range',
      '2026-01-01',
      '2026-11-29',
    ])
    expect(pdjKeys.oldestServiceDate()).toEqual(['pdj', 'oldest-service-date'])
  })
})
