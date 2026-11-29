import { describe, expect, it } from 'vitest'

import { toIsoDate } from '#/lib/shared/dates.ts'

describe('toIsoDate', () => {
  it('formate minuit en heure locale, sans décalage', () => {
    expect(toIsoDate(new Date(2026, 0, 1, 0, 0, 0))).toBe('2026-01-01')
  })

  it('garde le 31 décembre, dernier jour de l année', () => {
    expect(toIsoDate(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31')
  })

  it('accepte le 29 février d une année bissextile', () => {
    expect(toIsoDate(new Date(2028, 1, 29, 12, 0, 0))).toBe('2028-02-29')
  })

  it('complète le mois et le jour à un chiffre par un zéro', () => {
    expect(toIsoDate(new Date(2026, 0, 5, 12, 0, 0))).toBe('2026-01-05')
    expect(toIsoDate(new Date(2026, 8, 9, 12, 0, 0))).toBe('2026-09-09')
  })

  it('ne complète pas un mois ou un jour à deux chiffres', () => {
    expect(toIsoDate(new Date(2026, 9, 31, 12, 0, 0))).toBe('2026-10-31')
  })
})
