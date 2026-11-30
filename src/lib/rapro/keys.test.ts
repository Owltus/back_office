import { describe, expect, it } from 'vitest'

import { raproKeys } from '#/lib/rapro/keys.ts'

// Valeurs figées : elles reproduisent EXACTEMENT les littéraux d'avant la factory.
describe('raproKeys', () => {
  it('fige les valeurs de chaque clé', () => {
    expect(raproKeys.all).toEqual(['rapro'])
    expect(raproKeys.oldest()).toEqual(['rapro', 'oldest'])
    expect(raproKeys.dailyAggAll()).toEqual(['rapro', 'daily-agg'])
    expect(raproKeys.dailyAgg(2026)).toEqual(['rapro', 'daily-agg', 2026])
    expect(raproKeys.dailyAggRangeAll()).toEqual(['rapro', 'daily-agg-range'])
    expect(raproKeys.dailyAggMonth(2026, 11)).toEqual([
      'rapro',
      'daily-agg',
      2026,
      'mois',
      11,
    ])
    expect(raproKeys.dailyAggRange('2026-01-01', '2026-11-29')).toEqual([
      'rapro',
      'daily-agg-range',
      '2026-01-01',
      '2026-11-29',
    ])
    expect(raproKeys.day('2026-11-29')).toEqual(['rapro', 'day', '2026-11-29'])
    expect(raproKeys.sheet('2026-11-29')).toEqual([
      'rapro',
      'sheet',
      '2026-11-29',
    ])
    expect(raproKeys.occControl('2026-11-28')).toEqual([
      'rapro',
      'occ-control',
      '2026-11-28',
    ])
    expect(raproKeys.occupancy('2026-11-29')).toEqual([
      'rapro',
      'occupancy',
      '2026-11-29',
    ])
    expect(raproKeys.daysRange('2026-11-01', '2026-11-29')).toEqual([
      'rapro',
      'days-range',
      '2026-11-01',
      '2026-11-29',
    ])
  })
})
