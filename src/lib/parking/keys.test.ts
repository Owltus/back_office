import { describe, expect, it } from 'vitest'

import { parkingKeys } from '#/lib/parking/keys.ts'

// Valeurs figées : elles reproduisent EXACTEMENT les littéraux d'avant la factory.
describe('parkingKeys', () => {
  it('fige les valeurs de chaque clé', () => {
    expect(parkingKeys.all).toEqual(['parking'])
    expect(parkingKeys.years()).toEqual(['parking', 'years'])
    expect(parkingKeys.arrivals(2026)).toEqual(['parking', 'arrivals', 2026])
    expect(parkingKeys.arrivalsRange('2026-11-01', '2026-11-30')).toEqual([
      'parking',
      'arrivals',
      '2026-11-01',
      '2026-11-30',
    ])
    expect(parkingKeys.dailyOcc(2026, 11)).toEqual([
      'parking',
      'daily-occ',
      2026,
      11,
    ])
    expect(parkingKeys.reservations('2026-11-01', '2026-12-31')).toEqual([
      'parking',
      'reservations',
      '2026-11-01',
      '2026-12-31',
    ])
  })

  it('une fenêtre annuelle et une fenêtre mensuelle ne se confondent pas', () => {
    expect(parkingKeys.arrivals(2026)).not.toEqual(
      parkingKeys.arrivalsRange('2026-01-01', '2026-12-31'),
    )
  })
})
